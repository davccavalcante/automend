/**
 * Recovery orchestrator.
 *
 * Turns a detected {@link Issue} into a deterministic {@link RecoveryDecision} by evaluating an
 * ordered policy (first matching rule wins), then optionally carries that decision out through
 * caller-provided executors. AutoMend decides; you supply the actions (retry, rollback, escalate, ask
 * a human). Safe mode keeps high-severity issues from auto-acting, and a retry budget converts an
 * exhausted retry into an escalation.
 *
 * @packageDocumentation
 */

import { AutoMendError } from '../errors.js';
import type {
  Issue,
  RecoveryDecision,
  RecoveryExecutors,
  RecoveryOutcome,
  RecoveryPolicy,
  RecoveryState,
  RecoveryStrategy,
  Severity,
} from '../types.js';

export type {
  Issue,
  IssueKind,
  RecoveryDecision,
  RecoveryExecutors,
  RecoveryOutcome,
  RecoveryPolicy,
  RecoveryRule,
  RecoveryState,
  RecoveryStrategy,
  Severity,
} from '../types.js';

/** Numeric rank of each severity tier, for ordered comparison. */
export const SEVERITY_ORDER: Readonly<Record<Severity, number>> = {
  low: 0,
  medium: 1,
  high: 2,
  critical: 3,
};

/** Compare two severities. Negative when `a` is lower, positive when higher, 0 when equal. */
export function compareSeverity(a: Severity, b: Severity): number {
  return SEVERITY_ORDER[a] - SEVERITY_ORDER[b];
}

/** Strategies that take an automatic action without a human in the loop. */
const AUTOMATIC: ReadonlySet<RecoveryStrategy> = new Set(['proceed', 'retry', 'rollback']);

/**
 * A sensible default policy: contradictions roll back, ungrounded and low-confidence outputs retry,
 * high-severity drift escalates, tool errors retry, loops roll back, everything else escalates. Safe
 * mode is on, so high and critical issues escalate instead of auto-acting.
 */
export const DEFAULT_RECOVERY_POLICY: RecoveryPolicy = {
  maxRetries: 2,
  safeMode: true,
  rules: [
    { kind: 'contradicted', strategy: 'rollback' },
    { kind: 'ungrounded', strategy: 'retry' },
    { kind: 'low-confidence', strategy: 'retry' },
    { kind: 'drift', minSeverity: 'high', strategy: 'escalate' },
    { kind: 'drift', strategy: 'retry' },
    { kind: 'tool-error', strategy: 'retry' },
    { kind: 'loop', strategy: 'rollback' },
  ],
  fallback: 'escalate',
};

function assertPolicy(policy: RecoveryPolicy): void {
  if (!Number.isFinite(policy.maxRetries) || policy.maxRetries < 0) {
    throw new AutoMendError('ERR_INVALID_POLICY', 'policy.maxRetries must be a finite number >= 0');
  }
  if (!Array.isArray(policy.rules)) {
    throw new AutoMendError('ERR_INVALID_POLICY', 'policy.rules must be an array');
  }
}

/**
 * Decide the recovery strategy for an issue under a policy and the current retry state.
 *
 * @throws {@link AutoMendError} with code `ERR_INVALID_POLICY` when the policy is malformed.
 */
export function decideRecovery(
  issue: Issue,
  policy: RecoveryPolicy = DEFAULT_RECOVERY_POLICY,
  state: RecoveryState = { attempt: 0 },
): RecoveryDecision {
  assertPolicy(policy);

  const matched = policy.rules.find((rule) => {
    if (rule.kind !== undefined && rule.kind !== issue.kind) {
      return false;
    }
    if (rule.minSeverity !== undefined && compareSeverity(issue.severity, rule.minSeverity) < 0) {
      return false;
    }
    return true;
  });

  let strategy: RecoveryStrategy = matched?.strategy ?? policy.fallback;
  let reason = matched
    ? `matched rule for ${issue.kind} (${issue.severity})`
    : `no rule matched ${issue.kind} (${issue.severity}), using fallback`;

  // Retry budget: an exhausted retry becomes an escalation rather than looping forever.
  if (strategy === 'retry' && state.attempt >= policy.maxRetries) {
    strategy = 'escalate';
    reason = `retry budget exhausted (${state.attempt}/${policy.maxRetries}), escalating`;
  }

  // Safe mode: high and critical issues never auto-act.
  if (policy.safeMode && AUTOMATIC.has(strategy) && compareSeverity(issue.severity, 'high') >= 0) {
    strategy = 'escalate';
    reason = `safe mode: ${issue.severity} severity escalated instead of automatic ${matched?.strategy ?? policy.fallback}`;
  }

  const attempt = strategy === 'retry' ? state.attempt + 1 : state.attempt;
  return { strategy, reason, attempt, issue };
}

/**
 * Carry out a decision through the matching executor.
 *
 * Returns `executed: false` when no executor is provided for the chosen strategy, so a caller that
 * handles escalation or ask-human out of band can read the decision and act on it. Pass
 * `requireExecutor: true` to make a missing executor a hard error instead.
 *
 * @throws {@link AutoMendError} with code `ERR_NO_EXECUTOR` only when `requireExecutor` is true and
 * no executor matches the chosen strategy.
 */
export async function runRecovery<T = unknown>(
  decision: RecoveryDecision,
  executors: RecoveryExecutors<T>,
  options: { readonly requireExecutor?: boolean } = {},
): Promise<RecoveryOutcome<T>> {
  const executor = selectExecutor(decision.strategy, executors);
  if (executor === undefined) {
    if (options.requireExecutor === true) {
      throw new AutoMendError(
        'ERR_NO_EXECUTOR',
        `no executor provided for strategy "${decision.strategy}"`,
      );
    }
    return { decision, executed: false };
  }
  const result = await executor(decision);
  return { decision, executed: true, result };
}

function selectExecutor<T>(
  strategy: RecoveryStrategy,
  executors: RecoveryExecutors<T>,
): ((decision: RecoveryDecision) => T | Promise<T>) | undefined {
  switch (strategy) {
    case 'proceed':
      return executors.proceed;
    case 'retry':
      return executors.retry;
    case 'rollback':
      return executors.rollback;
    case 'escalate':
      return executors.escalate;
    case 'ask-human':
      return executors.askHuman;
  }
}

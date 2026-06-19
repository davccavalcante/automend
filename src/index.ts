/**
 * @takk/automend, the auto-pilot recovery layer for Massive Intelligence (IM) agents.
 *
 * AutoMend is a deterministic policy and scoring engine. It does not call a model. It scores the
 * confidence signals and grounding classifications you feed it, monitors behavioral drift against a
 * learned baseline, decides a recovery action (rollback, retry, escalate, ask a human), and records
 * every step in a tamper-evident audit trail. This module is the unified facade; each component is
 * also importable from its own subpath (./confidence, ./grounding, ./drift, ./recovery,
 * ./escalation, ./audit, ./interceptors, ./mcp, ./edge).
 *
 * @packageDocumentation
 */

import { type AuditLogger, createAuditLog } from './audit/index.js';
import { DEFAULT_CONFIDENCE_THRESHOLDS, scoreConfidence } from './confidence/index.js';
import { checkDrift, createBaseline, observe } from './drift/index.js';
import {
  type AssessGroundingOptions,
  assessGrounding,
  DEFAULT_GROUNDING_THRESHOLDS,
} from './grounding/index.js';
import {
  compareSeverity,
  DEFAULT_RECOVERY_POLICY,
  decideRecovery,
  runRecovery,
} from './recovery/index.js';
import type {
  Baseline,
  Claim,
  Clock,
  ConfidenceResult,
  ConfidenceSignal,
  ConfidenceThresholds,
  DriftReport,
  DriftThresholds,
  GroundingResult,
  Issue,
  RecoveryDecision,
  RecoveryExecutors,
  RecoveryOutcome,
  RecoveryPolicy,
  RecoveryState,
  Sample,
} from './types.js';

export {
  type AuditLogger,
  type CreateAuditLogOptions,
  createAuditLog,
  sealAuditLog,
  verifyAuditLog,
} from './audit/index.js';
// Re-export every component's runtime API from the root for one-import ergonomics.
export {
  clamp01,
  DEFAULT_CONFIDENCE_THRESHOLDS,
  scoreConfidence,
  verdictFor,
} from './confidence/index.js';
export {
  type ClaimInput,
  type CorruptionOptions,
  type CorruptionReport,
  classifyClaims,
  containment,
  corruptionIssue,
  detectCorruption,
  detectLoop,
  type LexicalGroundingOptions,
  type LoopOptions,
  type LoopReport,
  lexicalClaimType,
  loopIssue,
  tokenize,
} from './detectors/index.js';
export {
  checkDrift,
  createBaseline,
  DEFAULT_DRIFT_THRESHOLDS,
  getMetric,
  observe,
  observeMany,
} from './drift/index.js';
export { AutoMendError, type AutoMendErrorCode, isAutoMendError } from './errors.js';
export { type BuildEscalationOptions, buildEscalation } from './escalation/index.js';
export {
  type AssessGroundingOptions,
  assessGrounding,
  DEFAULT_GROUNDING_THRESHOLDS,
  DEFAULT_GROUNDING_WEIGHTS,
  tierFor,
} from './grounding/index.js';
export {
  createDeterministicClock,
  guardStep,
  type StepGuard,
  type StepResult,
  toToolErrorIssue,
} from './interceptors/index.js';
export {
  interceptMcpClient,
  isMcpError,
  type McpClientLike,
  type McpGuardOptions,
  type McpToolCall,
} from './mcp/index.js';
export {
  compareSeverity,
  DEFAULT_RECOVERY_POLICY,
  decideRecovery,
  runRecovery,
  SEVERITY_ORDER,
} from './recovery/index.js';
// Re-export the whole public type surface and the error type from the root.
export * from './types.js';

/** Options for {@link createAutoMend}. */
export interface AutoMendOptions {
  /** Confidence verdict thresholds. */
  readonly confidence?: ConfidenceThresholds;
  /** Grounding weights and thresholds. */
  readonly grounding?: AssessGroundingOptions;
  /** Drift detection thresholds. */
  readonly drift?: DriftThresholds;
  /** Recovery policy. */
  readonly policy?: RecoveryPolicy;
  /** Initial drift baseline. Defaults to empty. */
  readonly baseline?: Baseline;
  /** Enable the audit trail. Defaults to true. */
  readonly audit?: boolean;
  /** Audit log id. */
  readonly auditId?: string;
  /** Clock for audit timestamps. Defaults to `Date.now`. */
  readonly clock?: Clock;
}

/** Input to a single {@link AutoMend.guard} pass. */
export interface GuardInput {
  /** Confidence signals to score. */
  readonly confidence?: ReadonlyArray<ConfidenceSignal>;
  /** Classified claims to assess for grounding. */
  readonly claims?: ReadonlyArray<Claim>;
  /** A behavioral sample to check for drift against the baseline. */
  readonly sample?: Sample;
  /**
   * Externally detected issues to fold into this pass, for example a loop from `detectLoop`, an
   * output-corruption flag from `detectCorruption`, or a tool error from the MCP bridge. They join
   * the issues derived from confidence, grounding, and drift before the most severe one is chosen.
   */
  readonly issues?: ReadonlyArray<Issue>;
  /** Executors that carry out the recovery decision, if any issue is found. */
  readonly executors?: RecoveryExecutors<unknown>;
  /** Retry state for the recovery decision. */
  readonly state?: RecoveryState;
  /** Fold the sample into the baseline after checking. Defaults to false. */
  readonly observe?: boolean;
}

/** The result of a {@link AutoMend.guard} pass. */
export interface GuardReport {
  /** True when no detector raised an issue. */
  readonly healthy: boolean;
  readonly issues: ReadonlyArray<Issue>;
  readonly confidence?: ConfidenceResult;
  readonly grounding?: GroundingResult;
  readonly drift?: DriftReport;
  /** The decision taken for the most severe issue, when there is one. */
  readonly decision?: RecoveryDecision;
  /** The recovery outcome, when executors were provided. */
  readonly recovery?: RecoveryOutcome<unknown>;
}

/** A configured AutoMend instance. */
export interface AutoMend {
  /** Run confidence, grounding, and drift detection, then decide and optionally run recovery. */
  guard(input: GuardInput): Promise<GuardReport>;
  /** Fold a behavioral sample into the drift baseline. */
  observe(sample: Sample): void;
  /** The current drift baseline. */
  baseline(): Baseline;
  /** The audit logger, or undefined when auditing is disabled. */
  readonly audit?: AuditLogger;
}

/** Create a configured AutoMend instance that wires the components into one deterministic loop. */
export function createAutoMend(options: AutoMendOptions = {}): AutoMend {
  const confidenceThresholds = options.confidence ?? DEFAULT_CONFIDENCE_THRESHOLDS;
  const groundingOptions = options.grounding ?? { thresholds: DEFAULT_GROUNDING_THRESHOLDS };
  const policy = options.policy ?? DEFAULT_RECOVERY_POLICY;
  const auditEnabled = options.audit !== false;
  const logger = auditEnabled
    ? createAuditLog({
        ...(options.auditId !== undefined ? { id: options.auditId } : {}),
        ...(options.clock !== undefined ? { clock: options.clock } : {}),
      })
    : undefined;

  let baseline = options.baseline ?? createBaseline();

  function record(
    type: Parameters<AuditLogger['append']>[0],
    summary: string,
    data: unknown,
  ): void {
    logger?.append(type, summary, data);
  }

  async function guard(input: GuardInput): Promise<GuardReport> {
    const issues: Issue[] = [];
    let confidence: ConfidenceResult | undefined;
    let grounding: GroundingResult | undefined;
    let drift: DriftReport | undefined;

    if (input.confidence && input.confidence.length > 0) {
      confidence = scoreConfidence(input.confidence, confidenceThresholds);
      record(
        'detection',
        `confidence ${confidence.verdict} (${confidence.score.toFixed(3)})`,
        confidence,
      );
      if (confidence.verdict === 'low') {
        issues.push({
          kind: 'low-confidence',
          severity: confidence.score < 0.2 ? 'high' : 'medium',
          detail: `confidence ${confidence.score.toFixed(3)}`,
        });
      }
    }

    if (input.claims && input.claims.length > 0) {
      grounding = assessGrounding(input.claims, groundingOptions);
      record('detection', `grounding ${grounding.tier} (${grounding.score.toFixed(3)})`, grounding);
      if (grounding.tier !== 'proceed') {
        issues.push({
          kind: grounding.counts.contradicted > 0 ? 'contradicted' : 'ungrounded',
          severity: grounding.tier === 'replan' ? 'high' : 'medium',
          detail: `grounding ${grounding.tier}`,
        });
      }
    }

    if (input.sample) {
      drift = checkDrift(baseline, input.sample, options.drift);
      record('detection', `drift ${drift.drifted ? 'detected' : 'clear'}`, drift);
      if (drift.drifted) {
        const driftedCount = drift.metrics.filter((metric) => metric.drifted).length;
        issues.push({
          kind: 'drift',
          severity: driftedCount >= 2 ? 'high' : 'medium',
          detail: `${driftedCount} metric(s) drifted`,
        });
      }
      if (input.observe === true) {
        baseline = observe(baseline, input.sample);
      }
    }

    if (input.issues) {
      for (const issue of input.issues) {
        record('detection', `external issue: ${issue.kind} (${issue.severity})`, issue);
        issues.push(issue);
      }
    }

    if (issues.length === 0) {
      return {
        healthy: true,
        issues,
        ...(confidence ? { confidence } : {}),
        ...(grounding ? { grounding } : {}),
        ...(drift ? { drift } : {}),
      };
    }

    const top = issues.reduce((worst, candidate) =>
      compareSeverity(candidate.severity, worst.severity) > 0 ? candidate : worst,
    );
    const decision = decideRecovery(top, policy, input.state);
    record('decision', `${decision.strategy}: ${decision.reason}`, decision);

    let recovery: RecoveryOutcome<unknown> | undefined;
    if (input.executors) {
      recovery = await runRecovery(decision, input.executors);
      record('outcome', `strategy=${decision.strategy} executed=${recovery.executed}`, {
        executed: recovery.executed,
      });
    }

    return {
      healthy: false,
      issues,
      decision,
      ...(recovery ? { recovery } : {}),
      ...(confidence ? { confidence } : {}),
      ...(grounding ? { grounding } : {}),
      ...(drift ? { drift } : {}),
    };
  }

  return {
    guard,
    observe(sample: Sample): void {
      baseline = observe(baseline, sample);
    },
    baseline: () => baseline,
    ...(logger ? { audit: logger } : {}),
  };
}

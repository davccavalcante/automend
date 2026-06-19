/**
 * Framework-agnostic interceptors.
 *
 * Wrap any agent step (a model call, a tool invocation, a sub-task) so AutoMend can inspect its
 * result or catch its error, turn that into an {@link Issue}, decide a recovery, and run it through
 * your executors. No framework is assumed: you bring the function, AutoMend brings the detect, decide,
 * act loop. Also exports a deterministic clock for reproducible audit timestamps in tests.
 *
 * @packageDocumentation
 */

import { decideRecovery, runRecovery } from '../recovery/index.js';
import type {
  Clock,
  Issue,
  RecoveryExecutors,
  RecoveryOutcome,
  RecoveryPolicy,
  RecoveryState,
} from '../types.js';

export type { Clock, Issue, RecoveryExecutors, RecoveryOutcome } from '../types.js';

/**
 * A monotonic clock that starts at `start` and advances by `step` on every call. Use it to make
 * audit timestamps deterministic in tests and reproducible demos.
 */
export function createDeterministicClock(start = 0, step = 1): Clock {
  let current = start;
  return () => {
    const value = current;
    current += step;
    return value;
  };
}

/** Turn a thrown value into a tool-error issue. */
export function toToolErrorIssue(error: unknown, severity: Issue['severity'] = 'medium'): Issue {
  const detail = error instanceof Error ? error.message : String(error);
  return { kind: 'tool-error', severity, detail, data: error };
}

/** Configuration for {@link guardStep}. */
export interface StepGuard<T> {
  readonly policy?: RecoveryPolicy;
  readonly executors?: RecoveryExecutors<T>;
  readonly state?: RecoveryState;
  /** Inspect a successful result and return an {@link Issue} to recover from, or null to accept it. */
  readonly inspect?: (result: T) => Issue | null;
  /** Map a thrown error to an {@link Issue}. Defaults to a medium-severity tool error. */
  readonly onError?: (error: unknown) => Issue;
}

/** Outcome of a guarded step. */
export interface StepResult<T> {
  /** True when the step succeeded and `inspect` raised no issue. */
  readonly ok: boolean;
  readonly result?: T;
  readonly issue?: Issue;
  readonly recovery?: RecoveryOutcome<T>;
}

/**
 * Run `fn`, then either accept its result or route a detected issue (or a thrown error) through the
 * recovery orchestrator and the provided executors.
 */
export async function guardStep<T>(
  fn: () => T | Promise<T>,
  guard: StepGuard<T> = {},
): Promise<StepResult<T>> {
  let result: T;
  try {
    result = await fn();
  } catch (error) {
    const issue = guard.onError ? guard.onError(error) : toToolErrorIssue(error);
    const recovery = await routeRecovery(issue, guard);
    return { ok: false, issue, recovery };
  }

  const issue = guard.inspect ? guard.inspect(result) : null;
  if (issue === null || issue === undefined) {
    return { ok: true, result };
  }
  const recovery = await routeRecovery(issue, guard);
  return { ok: false, result, issue, recovery };
}

async function routeRecovery<T>(issue: Issue, guard: StepGuard<T>): Promise<RecoveryOutcome<T>> {
  const decision = decideRecovery(issue, guard.policy, guard.state);
  return runRecovery<T>(decision, guard.executors ?? {});
}

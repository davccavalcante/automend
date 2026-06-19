/**
 * Human escalation.
 *
 * Builds an immutable escalation record, the pause-and-ask seam AutoMend reaches for when automatic
 * recovery is not safe or the recovery decision is `escalate` or `ask-human`. The record carries
 * everything a human needs to act: the issue, the decision that led here, a summary, and any extra
 * context. The id is content-addressed, so the same context and timestamp always yield the same id.
 *
 * @packageDocumentation
 */

import { canonicalize } from '../canonical.js';
import { cyrb53 } from '../hash.js';
import type { Clock, EscalationContext, EscalationRecord } from '../types.js';

export type { EscalationContext, EscalationRecord } from '../types.js';

/** Options for {@link buildEscalation}. */
export interface BuildEscalationOptions {
  /** Clock for the record timestamp. Defaults to `Date.now`. Inject one for deterministic ids. */
  readonly clock?: Clock;
}

/** Build an immutable escalation record from a context. */
export function buildEscalation(
  context: EscalationContext,
  options: BuildEscalationOptions = {},
): EscalationRecord {
  const at = (options.clock ?? Date.now)();
  const reason =
    context.summary ?? context.decision?.reason ?? `escalation for ${context.issue.kind}`;
  const fingerprint = canonicalize({
    issue: context.issue,
    decision: context.decision,
    summary: context.summary,
    at,
  });
  const id = `esc_${cyrb53(fingerprint)}`;
  return { id, at, severity: context.issue.severity, reason, context };
}

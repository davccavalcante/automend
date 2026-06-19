/**
 * Confidence scorer.
 *
 * Aggregates a set of caller-provided signals into a single confidence in [0, 1] and a coarse
 * verdict. AutoMend does not invent confidence, it combines the signals you measure (self-reported
 * uncertainty, evidence coverage, schema validity, retry count, and so on) into one deterministic,
 * weighted number you can threshold on.
 *
 * @packageDocumentation
 */

import { AutoMendError } from '../errors.js';
import type {
  ConfidenceResult,
  ConfidenceSignal,
  ConfidenceThresholds,
  ConfidenceVerdict,
} from '../types.js';

export type {
  ConfidenceResult,
  ConfidenceSignal,
  ConfidenceThresholds,
  ConfidenceVerdict,
} from '../types.js';

/** Default verdict thresholds: `high` at 0.75, `low` below 0.4, `medium` in between. */
export const DEFAULT_CONFIDENCE_THRESHOLDS: ConfidenceThresholds = { high: 0.75, low: 0.4 };

/** Clamp a number to the closed interval [0, 1]. */
export function clamp01(value: number): number {
  if (value < 0) {
    return 0;
  }
  if (value > 1) {
    return 1;
  }
  return value;
}

/** Map an aggregate score to a coarse {@link ConfidenceVerdict}. */
export function verdictFor(
  score: number,
  thresholds: ConfidenceThresholds = DEFAULT_CONFIDENCE_THRESHOLDS,
): ConfidenceVerdict {
  if (score >= thresholds.high) {
    return 'high';
  }
  if (score < thresholds.low) {
    return 'low';
  }
  return 'medium';
}

/**
 * Aggregate `signals` into a weighted confidence score and verdict.
 *
 * @throws {@link AutoMendError} with code `ERR_INVALID_INPUT` when the signal list is empty, a value
 * or weight is not finite, a weight is negative, or all weights are zero.
 */
export function scoreConfidence(
  signals: ReadonlyArray<ConfidenceSignal>,
  thresholds: ConfidenceThresholds = DEFAULT_CONFIDENCE_THRESHOLDS,
): ConfidenceResult {
  if (signals.length === 0) {
    throw new AutoMendError('ERR_INVALID_INPUT', 'scoreConfidence requires at least one signal');
  }

  let totalWeight = 0;
  const prepared = signals.map((signal) => {
    if (!Number.isFinite(signal.value)) {
      throw new AutoMendError(
        'ERR_INVALID_INPUT',
        `signal "${signal.name}" has a non-finite value`,
      );
    }
    const weight = signal.weight ?? 1;
    if (!Number.isFinite(weight) || weight < 0) {
      throw new AutoMendError(
        'ERR_INVALID_INPUT',
        `signal "${signal.name}" has an invalid weight (must be a finite number >= 0)`,
      );
    }
    totalWeight += weight;
    return { name: signal.name, value: clamp01(signal.value), weight };
  });

  if (totalWeight === 0) {
    throw new AutoMendError('ERR_INVALID_INPUT', 'total signal weight must be greater than zero');
  }

  let score = 0;
  const breakdown = prepared.map((signal) => {
    const contribution = (signal.value * signal.weight) / totalWeight;
    score += contribution;
    return {
      name: signal.name,
      value: signal.value,
      weight: signal.weight,
      contribution,
    };
  });

  const clamped = clamp01(score);
  return { score: clamped, verdict: verdictFor(clamped, thresholds), breakdown };
}

/**
 * Online statistics helpers for the drift monitor.
 *
 * Welford's algorithm maintains a numerically stable running mean and variance in a single pass, so a
 * baseline can be updated one observation at a time without storing history. Pure, dependency-free,
 * deterministic.
 *
 * @packageDocumentation
 */

import type { MetricBaseline } from './types.js';

/** An empty baseline for a single metric. */
export const EMPTY_METRIC: MetricBaseline = { count: 0, mean: 0, m2: 0 };

/** Fold one observation into a metric baseline using Welford's online update. */
export function updateMetric(baseline: MetricBaseline, value: number): MetricBaseline {
  const count = baseline.count + 1;
  const delta = value - baseline.mean;
  const mean = baseline.mean + delta / count;
  const delta2 = value - mean;
  const m2 = baseline.m2 + delta * delta2;
  return { count, mean, m2 };
}

/** Sample standard deviation of a metric baseline. Zero when fewer than two observations exist. */
export function stddev(baseline: MetricBaseline): number {
  if (baseline.count < 2) {
    return 0;
  }
  return Math.sqrt(baseline.m2 / (baseline.count - 1));
}

/**
 * Standard score of `value` against a baseline.
 *
 * Returns 0 when the standard deviation is 0 and `value` equals the mean (no deviation), and a large
 * sentinel z-score when `value` differs from a zero-variance mean, so an unprecedented value against
 * a perfectly stable baseline still registers as drift.
 */
export function zScore(baseline: MetricBaseline, value: number): number {
  const sd = stddev(baseline);
  if (sd === 0) {
    return value === baseline.mean ? 0 : Number.POSITIVE_INFINITY;
  }
  return (value - baseline.mean) / sd;
}

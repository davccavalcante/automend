/**
 * Drift monitor.
 *
 * Learns a per-metric baseline from a stream of behavioral observations (latency, tool-call count,
 * output length, refusal rate, whatever you measure) and flags when a new observation deviates from
 * that baseline beyond a z-score threshold. Baselines are maintained with Welford's online algorithm,
 * so they update one sample at a time without storing history. Pure, deterministic, dependency-free.
 *
 * @packageDocumentation
 */

import { stddev as metricStddev, updateMetric, zScore } from '../stats.js';
import type {
  Baseline,
  DriftReport,
  DriftThresholds,
  MetricBaseline,
  MetricDrift,
  Sample,
} from '../types.js';

export type {
  Baseline,
  DriftReport,
  DriftThresholds,
  MetricBaseline,
  MetricDrift,
  Sample,
} from '../types.js';

/** Default thresholds: flag a metric at an absolute z-score of 3, after at least 5 baseline samples. */
export const DEFAULT_DRIFT_THRESHOLDS: DriftThresholds = { z: 3, minSamples: 5 };

/** An empty baseline. */
export function createBaseline(): Baseline {
  return {};
}

/** Read one metric's running statistics, or undefined when the metric is unseen. */
export function getMetric(baseline: Baseline, name: string): MetricBaseline | undefined {
  return baseline[name];
}

/** Fold one observation into the baseline, returning a new baseline (the input is not mutated). */
export function observe(baseline: Baseline, sample: Sample): Baseline {
  const next: Record<string, MetricBaseline> = { ...baseline };
  for (const [name, value] of Object.entries(sample)) {
    if (!Number.isFinite(value)) {
      continue;
    }
    next[name] = updateMetric(next[name] ?? { count: 0, mean: 0, m2: 0 }, value);
  }
  return next;
}

/** Fold many observations into the baseline in order. */
export function observeMany(baseline: Baseline, samples: ReadonlyArray<Sample>): Baseline {
  let current = baseline;
  for (const sample of samples) {
    current = observe(current, sample);
  }
  return current;
}

/**
 * Compare a new observation against the baseline and report per-metric drift.
 *
 * A metric with fewer than `minSamples` baseline observations is reported with
 * `insufficientData: true` and `drifted: false`, because there is not enough history to judge it.
 */
export function checkDrift(
  baseline: Baseline,
  sample: Sample,
  thresholds: DriftThresholds = DEFAULT_DRIFT_THRESHOLDS,
): DriftReport {
  const metrics: MetricDrift[] = [];
  let drifted = false;

  for (const [name, value] of Object.entries(sample)) {
    const stats = baseline[name] ?? { count: 0, mean: 0, m2: 0 };
    const insufficientData = stats.count < thresholds.minSamples;
    const z = zScore(stats, value);
    const metricDrifted = !insufficientData && Math.abs(z) >= thresholds.z;
    if (metricDrifted) {
      drifted = true;
    }
    metrics.push({
      name,
      value,
      mean: stats.mean,
      stddev: metricStddev(stats),
      z,
      drifted: metricDrifted,
      insufficientData,
    });
  }

  return { drifted, metrics };
}

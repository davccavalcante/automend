import { describe, expect, it } from 'vitest';
import { checkDrift, createBaseline, getMetric, observe, observeMany } from '../src/drift/index.js';

describe('drift baseline', () => {
  it('starts empty and folds observations with Welford statistics', () => {
    let baseline = createBaseline();
    expect(getMetric(baseline, 'latency')).toBeUndefined();
    baseline = observe(baseline, { latency: 10 });
    baseline = observe(baseline, { latency: 20 });
    const metric = getMetric(baseline, 'latency');
    expect(metric?.count).toBe(2);
    expect(metric?.mean).toBeCloseTo(15, 10);
  });

  it('does not mutate the input baseline', () => {
    const baseline = createBaseline();
    const next = observe(baseline, { latency: 1 });
    expect(baseline).not.toBe(next);
    expect(getMetric(baseline, 'latency')).toBeUndefined();
  });

  it('ignores non-finite sample values', () => {
    const baseline = observe(createBaseline(), { latency: Number.NaN });
    expect(getMetric(baseline, 'latency')).toBeUndefined();
  });

  it('folds many samples in order', () => {
    const baseline = observeMany(createBaseline(), [{ x: 1 }, { x: 2 }, { x: 3 }]);
    expect(getMetric(baseline, 'x')?.count).toBe(3);
    expect(getMetric(baseline, 'x')?.mean).toBeCloseTo(2, 10);
  });
});

describe('checkDrift', () => {
  it('reports insufficient data below the minimum sample count', () => {
    const baseline = observeMany(createBaseline(), [{ latency: 10 }, { latency: 11 }]);
    const report = checkDrift(baseline, { latency: 9000 });
    expect(report.drifted).toBe(false);
    expect(report.metrics[0]?.insufficientData).toBe(true);
  });

  it('flags a value beyond the z-score threshold', () => {
    const baseline = observeMany(createBaseline(), [
      { latency: 10 },
      { latency: 11 },
      { latency: 9 },
      { latency: 10 },
      { latency: 10 },
      { latency: 11 },
    ]);
    const report = checkDrift(baseline, { latency: 1000 });
    expect(report.drifted).toBe(true);
    expect(report.metrics[0]?.drifted).toBe(true);
    expect(report.metrics[0]?.z).toBeGreaterThan(3);
  });

  it('does not flag a value within the baseline distribution', () => {
    const baseline = observeMany(createBaseline(), [
      { latency: 10 },
      { latency: 12 },
      { latency: 8 },
      { latency: 11 },
      { latency: 9 },
      { latency: 10 },
    ]);
    const report = checkDrift(baseline, { latency: 10 });
    expect(report.drifted).toBe(false);
  });

  it('treats a novel value against a zero-variance baseline as drift', () => {
    const baseline = observeMany(createBaseline(), [
      { rate: 1 },
      { rate: 1 },
      { rate: 1 },
      { rate: 1 },
      { rate: 1 },
    ]);
    const report = checkDrift(baseline, { rate: 5 });
    expect(report.drifted).toBe(true);
    expect(report.metrics[0]?.z).toBe(Number.POSITIVE_INFINITY);
  });
});

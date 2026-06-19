import { describe, expect, it } from 'vitest';
import {
  clamp01,
  DEFAULT_CONFIDENCE_THRESHOLDS,
  scoreConfidence,
  verdictFor,
} from '../src/confidence/index.js';
import { AutoMendError } from '../src/errors.js';

describe('clamp01', () => {
  it('clamps to the closed interval [0, 1]', () => {
    expect(clamp01(-1)).toBe(0);
    expect(clamp01(0)).toBe(0);
    expect(clamp01(0.5)).toBe(0.5);
    expect(clamp01(1)).toBe(1);
    expect(clamp01(2)).toBe(1);
  });
});

describe('verdictFor', () => {
  it('maps scores to verdicts against the default thresholds', () => {
    expect(verdictFor(0.9)).toBe('high');
    expect(verdictFor(DEFAULT_CONFIDENCE_THRESHOLDS.high)).toBe('high');
    expect(verdictFor(0.5)).toBe('medium');
    expect(verdictFor(0.39)).toBe('low');
  });

  it('honors custom thresholds', () => {
    expect(verdictFor(0.6, { high: 0.6, low: 0.3 })).toBe('high');
    expect(verdictFor(0.2, { high: 0.6, low: 0.3 })).toBe('low');
  });
});

describe('scoreConfidence', () => {
  it('computes a weighted average and a breakdown that sums to the score', () => {
    const result = scoreConfidence([
      { name: 'a', value: 1, weight: 3 },
      { name: 'b', value: 0, weight: 1 },
    ]);
    expect(result.score).toBeCloseTo(0.75, 10);
    expect(result.verdict).toBe('high');
    const summed = result.breakdown.reduce((total, item) => total + item.contribution, 0);
    expect(summed).toBeCloseTo(result.score, 10);
  });

  it('defaults the weight to 1', () => {
    const result = scoreConfidence([
      { name: 'a', value: 1 },
      { name: 'b', value: 0 },
    ]);
    expect(result.score).toBeCloseTo(0.5, 10);
    expect(result.verdict).toBe('medium');
  });

  it('clamps out-of-range signal values before aggregating', () => {
    const result = scoreConfidence([{ name: 'a', value: 5 }]);
    expect(result.score).toBe(1);
    expect(result.breakdown[0]?.value).toBe(1);
  });

  it('rejects an empty signal list', () => {
    expect(() => scoreConfidence([])).toThrowError(AutoMendError);
    try {
      scoreConfidence([]);
    } catch (error) {
      expect((error as AutoMendError).code).toBe('ERR_INVALID_INPUT');
    }
  });

  it('rejects non-finite values and negative weights', () => {
    expect(() => scoreConfidence([{ name: 'a', value: Number.NaN }])).toThrowError(AutoMendError);
    expect(() => scoreConfidence([{ name: 'a', value: 1, weight: -1 }])).toThrowError(
      AutoMendError,
    );
  });

  it('rejects a total weight of zero', () => {
    expect(() => scoreConfidence([{ name: 'a', value: 1, weight: 0 }])).toThrowError(AutoMendError);
  });
});

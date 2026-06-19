import { describe, expect, it } from 'vitest';
import { AutoMendError } from '../src/errors.js';
import { assessGrounding, DEFAULT_GROUNDING_WEIGHTS, tierFor } from '../src/grounding/index.js';
import type { Claim } from '../src/types.js';

describe('tierFor', () => {
  it('maps a groundedness score to a tier', () => {
    expect(tierFor(0.9)).toBe('proceed');
    expect(tierFor(0.5)).toBe('regenerate');
    expect(tierFor(0.1)).toBe('replan');
  });
});

describe('assessGrounding', () => {
  it('scores all-grounded claims at the top of the range and proceeds', () => {
    const claims: Claim[] = [
      { id: '1', type: 'grounded', evidenceType: 'observed' },
      { id: '2', type: 'grounded', evidenceType: 'observed' },
    ];
    const result = assessGrounding(claims);
    expect(result.score).toBe(1);
    expect(result.tier).toBe('proceed');
    expect(result.counts.grounded).toBe(2);
    expect(result.total).toBe(2);
  });

  it('applies an asymmetric contradiction penalty that can drive the raw score negative', () => {
    const claims: Claim[] = [
      { id: '1', type: 'grounded', evidenceType: 'observed' },
      { id: '2', type: 'contradicted', evidenceType: 'observed' },
    ];
    const result = assessGrounding(claims);
    // numerator = 1 - 2 = -1, denominator = 2, raw = -0.5, clamped to 0.
    expect(result.raw).toBeCloseTo(-0.5, 10);
    expect(result.score).toBe(0);
    expect(result.tier).toBe('replan');
    expect(result.counts.contradicted).toBe(1);
  });

  it('gives complementary claims partial credit', () => {
    const claims: Claim[] = [{ id: '1', type: 'complementary', evidenceType: 'observed' }];
    const result = assessGrounding(claims);
    expect(result.score).toBeCloseTo(DEFAULT_GROUNDING_WEIGHTS.complementary, 10);
  });

  it('weights claims by evidence type, defaulting unknown types', () => {
    const strong = assessGrounding([{ id: '1', type: 'grounded', evidenceType: 'observed' }]);
    const weak = assessGrounding([{ id: '1', type: 'grounded', evidenceType: 'asserted' }]);
    // A single grounded claim always normalizes to 1 regardless of weight, so compare a mix.
    const mixed = assessGrounding([
      { id: '1', type: 'grounded', evidenceType: 'observed' },
      { id: '2', type: 'ungrounded', evidenceType: 'asserted' },
    ]);
    expect(strong.score).toBe(1);
    expect(weak.score).toBe(1);
    // observed weight 1 over (1 + 0.4) denominator.
    expect(mixed.score).toBeCloseTo(1 / 1.4, 10);
  });

  it('treats an unknown evidence type with the default weight', () => {
    const result = assessGrounding([
      { id: '1', type: 'grounded', evidenceType: 'mystery' },
      { id: '2', type: 'ungrounded', evidenceType: 'mystery' },
    ]);
    expect(result.score).toBeCloseTo(0.5, 10);
  });

  it('rejects an empty claim list', () => {
    expect(() => assessGrounding([])).toThrowError(AutoMendError);
  });

  it('rejects a zero summed evidence weight', () => {
    const result = () =>
      assessGrounding([{ id: '1', type: 'grounded', evidenceType: 'zero' }], {
        weights: { ...DEFAULT_GROUNDING_WEIGHTS, evidence: { zero: 0 }, defaultEvidence: 0 },
      });
    expect(result).toThrowError(AutoMendError);
  });
});

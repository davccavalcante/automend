/**
 * Typed grounding, a GSAR-style hallucination detector.
 *
 * Implements the scoring core of GSAR (Typed Grounding for Hallucination Detection and Recovery in
 * Multi-Agent LLMs, arXiv:2604.23366): the caller classifies each claim into the four-way typology
 * (grounded, ungrounded, contradicted, complementary) and tags its evidence strength; AutoMend
 * computes an asymmetric contradiction-penalized weighted groundedness score and couples it to the
 * three-tier decision (proceed, regenerate, replan).
 *
 * AutoMend does not perform the natural-language inference itself. It is the deterministic, auditable
 * scoring and decision layer over the classification you supply (by a model, a matcher, or a human).
 *
 * @packageDocumentation
 */

import { AutoMendError } from '../errors.js';
import type {
  Claim,
  ClaimType,
  GroundingResult,
  GroundingThresholds,
  GroundingTier,
  GroundingWeights,
} from '../types.js';

export type {
  Claim,
  ClaimType,
  EvidenceType,
  GroundingResult,
  GroundingThresholds,
  GroundingTier,
  GroundingWeights,
} from '../types.js';

/**
 * Default weights. Evidence tiers reflect epistemic strength (observed beats retrieved beats
 * asserted); a contradiction hurts twice as much as a grounded claim helps; a complementary claim
 * earns half credit.
 */
export const DEFAULT_GROUNDING_WEIGHTS: GroundingWeights = {
  evidence: { observed: 1, derived: 0.8, retrieved: 0.7, asserted: 0.4 },
  defaultEvidence: 0.5,
  contradictionPenalty: 2,
  complementary: 0.5,
};

/** Default tier thresholds: `proceed` at 0.75, `regenerate` at 0.4, below that `replan`. */
export const DEFAULT_GROUNDING_THRESHOLDS: GroundingThresholds = { proceed: 0.75, regenerate: 0.4 };

/** Map a groundedness score to a {@link GroundingTier}. */
export function tierFor(
  score: number,
  thresholds: GroundingThresholds = DEFAULT_GROUNDING_THRESHOLDS,
): GroundingTier {
  if (score >= thresholds.proceed) {
    return 'proceed';
  }
  if (score >= thresholds.regenerate) {
    return 'regenerate';
  }
  return 'replan';
}

function weightFor(claim: Claim, weights: GroundingWeights): number {
  if (claim.evidenceType === undefined) {
    return weights.defaultEvidence;
  }
  return weights.evidence[claim.evidenceType] ?? weights.defaultEvidence;
}

/** Options for {@link assessGrounding}. */
export interface AssessGroundingOptions {
  readonly weights?: GroundingWeights;
  readonly thresholds?: GroundingThresholds;
}

/**
 * Score a set of classified claims and decide a recovery tier.
 *
 * @throws {@link AutoMendError} with code `ERR_INVALID_INPUT` when the claim list is empty or the
 * summed evidence weight is zero (so the score would be undefined).
 */
export function assessGrounding(
  claims: ReadonlyArray<Claim>,
  options: AssessGroundingOptions = {},
): GroundingResult {
  if (claims.length === 0) {
    throw new AutoMendError('ERR_INVALID_INPUT', 'assessGrounding requires at least one claim');
  }
  const weights = options.weights ?? DEFAULT_GROUNDING_WEIGHTS;
  const thresholds = options.thresholds ?? DEFAULT_GROUNDING_THRESHOLDS;

  const counts: Record<ClaimType, number> = {
    grounded: 0,
    ungrounded: 0,
    contradicted: 0,
    complementary: 0,
  };

  let numerator = 0;
  let denominator = 0;
  for (const claim of claims) {
    const weight = weightFor(claim, weights);
    if (!Number.isFinite(weight) || weight < 0) {
      throw new AutoMendError(
        'ERR_INVALID_INPUT',
        `claim "${claim.id}" resolved to an invalid evidence weight`,
      );
    }
    denominator += weight;
    counts[claim.type] += 1;
    switch (claim.type) {
      case 'grounded':
        numerator += weight;
        break;
      case 'complementary':
        numerator += weight * weights.complementary;
        break;
      case 'contradicted':
        numerator -= weight * weights.contradictionPenalty;
        break;
      case 'ungrounded':
        break;
    }
  }

  if (denominator === 0) {
    throw new AutoMendError(
      'ERR_INVALID_INPUT',
      'summed evidence weight is zero, cannot compute a groundedness score',
    );
  }

  const raw = numerator / denominator;
  const score = raw < 0 ? 0 : raw > 1 ? 1 : raw;
  return { score, raw, tier: tierFor(score, thresholds), counts, total: claims.length };
}

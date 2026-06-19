/**
 * Built-in heuristic detectors.
 *
 * AutoMend's scoring core is deliberately model-free: it scores classifications you supply. These
 * detectors are the honest, dependency-free starting point that turns raw signals into those
 * classifications without a model, so the detect, decide, act loop works out of the box. They are
 * heuristics, not an LLM, and they are pluggable: swap any of them for a real natural-language
 * inference model, an embedding matcher, or a richer loop analyzer when you need higher fidelity.
 *
 * - classifyClaims: lexical containment turns claim text plus evidence into grounded, complementary,
 *   or ungrounded claims for the GSAR scorer. Contradiction needs semantics, so it is never inferred
 *   here; pass a contradicted claim explicitly when a real matcher finds one.
 * - detectLoop: flags a recursive or repeating run from a sequence of step fingerprints.
 * - detectCorruption: flags empty, control-character-laden, or validator-failing output.
 *
 * @packageDocumentation
 */

import type { Claim, ClaimType, EvidenceType, Issue, Severity } from '../types.js';

export type { Claim, ClaimType, EvidenceType, Issue } from '../types.js';

// ---------------------------------------------------------------------------
// Lexical grounding matcher
// ---------------------------------------------------------------------------

/** A raw claim to classify against evidence. */
export interface ClaimInput {
  readonly id: string;
  readonly text: string;
  readonly evidenceType?: EvidenceType;
}

/** Thresholds for the lexical grounding matcher, expressed as evidence-containment fractions. */
export interface LexicalGroundingOptions {
  /** Containment at or above this is `grounded`. Default 0.8. */
  readonly grounded?: number;
  /** Containment at or above this (but below `grounded`) is `complementary`. Default 0.4. */
  readonly complementary?: number;
}

const DEFAULT_LEXICAL: Required<LexicalGroundingOptions> = { grounded: 0.8, complementary: 0.4 };

/** Split text into a set of lowercase alphanumeric tokens of length 2 or more. */
export function tokenize(text: string): Set<string> {
  const tokens = new Set<string>();
  for (const raw of text.toLowerCase().split(/[^a-z0-9]+/)) {
    if (raw.length >= 2) {
      tokens.add(raw);
    }
  }
  return tokens;
}

/** Fraction of the claim's tokens that appear in the evidence token set, in [0, 1]. */
export function containment(
  claimTokens: ReadonlySet<string>,
  evidenceTokens: ReadonlySet<string>,
): number {
  if (claimTokens.size === 0) {
    return 0;
  }
  let hits = 0;
  for (const token of claimTokens) {
    if (evidenceTokens.has(token)) {
      hits += 1;
    }
  }
  return hits / claimTokens.size;
}

/** Classify a claim's type from its lexical containment in the evidence. */
export function lexicalClaimType(
  claimText: string,
  evidenceTokens: ReadonlySet<string>,
  options: LexicalGroundingOptions = {},
): Extract<ClaimType, 'grounded' | 'complementary' | 'ungrounded'> {
  const grounded = options.grounded ?? DEFAULT_LEXICAL.grounded;
  const complementary = options.complementary ?? DEFAULT_LEXICAL.complementary;
  const score = containment(tokenize(claimText), evidenceTokens);
  if (score >= grounded) {
    return 'grounded';
  }
  if (score >= complementary) {
    return 'complementary';
  }
  return 'ungrounded';
}

/**
 * Turn raw claims plus evidence strings into classified {@link Claim}s for the GSAR scorer.
 *
 * This is a heuristic: it never returns `contradicted`, because contradiction cannot be inferred from
 * lexical overlap alone. When a real matcher or a human finds a contradiction, build that claim
 * directly. Pass a better matcher to lift fidelity; this one needs no model and runs anywhere.
 */
export function classifyClaims(
  claims: ReadonlyArray<ClaimInput>,
  evidence: ReadonlyArray<string>,
  options: LexicalGroundingOptions = {},
): Claim[] {
  const evidenceTokens = new Set<string>();
  for (const item of evidence) {
    for (const token of tokenize(item)) {
      evidenceTokens.add(token);
    }
  }
  return claims.map((claim) => {
    const type = lexicalClaimType(claim.text, evidenceTokens, options);
    return claim.evidenceType === undefined
      ? { id: claim.id, text: claim.text, type }
      : { id: claim.id, text: claim.text, type, evidenceType: claim.evidenceType };
  });
}

// ---------------------------------------------------------------------------
// Loop / recursion detector
// ---------------------------------------------------------------------------

/** Options for {@link detectLoop}. */
export interface LoopOptions {
  /** Total occurrences of one step fingerprint at or above which the run is looping. Default 3. */
  readonly maxRepeats?: number;
  /** Consecutive identical steps at or above which the run is looping. Default 2. */
  readonly maxConsecutive?: number;
}

/** Result of {@link detectLoop}. */
export interface LoopReport {
  readonly looping: boolean;
  /** The most frequent step fingerprint, when there is one. */
  readonly repeated?: string;
  /** The highest occurrence count of any single fingerprint. */
  readonly count: number;
  /** The longest run of consecutive identical fingerprints. */
  readonly maxConsecutive: number;
}

/**
 * Detect a recursive or repeating run from a sequence of step fingerprints (a tool name, an output
 * hash, a normalized action). Flags both high total repetition and long consecutive repetition.
 * A heuristic over identity; a semantic loop (paraphrased repetition) needs a richer fingerprint.
 */
export function detectLoop(steps: ReadonlyArray<string>, options: LoopOptions = {}): LoopReport {
  const maxRepeats = options.maxRepeats ?? 3;
  const maxConsecutiveThreshold = options.maxConsecutive ?? 2;

  const counts = new Map<string, number>();
  let topStep: string | undefined;
  let topCount = 0;
  let consecutive = 0;
  let longestConsecutive = 0;
  let previous: string | undefined;

  for (const step of steps) {
    const next = (counts.get(step) ?? 0) + 1;
    counts.set(step, next);
    if (next > topCount) {
      topCount = next;
      topStep = step;
    }
    consecutive = step === previous ? consecutive + 1 : 1;
    if (consecutive > longestConsecutive) {
      longestConsecutive = consecutive;
    }
    previous = step;
  }

  const looping = topCount >= maxRepeats || longestConsecutive >= maxConsecutiveThreshold;
  return topStep === undefined
    ? { looping, count: topCount, maxConsecutive: longestConsecutive }
    : { looping, repeated: topStep, count: topCount, maxConsecutive: longestConsecutive };
}

// ---------------------------------------------------------------------------
// Output corruption detector
// ---------------------------------------------------------------------------

/** Options for {@link detectCorruption}. */
export interface CorruptionOptions {
  /** Maximum allowed ratio of control characters before output is flagged. Default 0.1. */
  readonly maxControlRatio?: number;
  /** Optional structural validator, for example a JSON parse. Returning false flags corruption. */
  readonly validate?: (text: string) => boolean;
}

/** Result of {@link detectCorruption}. */
export interface CorruptionReport {
  readonly corrupted: boolean;
  readonly reason?: 'empty' | 'control-characters' | 'failed-validation';
  /** The measured control-character ratio. */
  readonly controlRatio: number;
}

/**
 * Count C0 control characters (code points below 0x20) plus DEL (0x7f). Tab, line feed, and carriage
 * return are treated as control characters here because corrupted model output rarely contains them
 * in high proportion; tune via `maxControlRatio` if your payloads are whitespace-heavy.
 */
function countControlChars(text: string): number {
  let count = 0;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) {
      count += 1;
    }
  }
  return count;
}

/** Flag empty, control-character-laden, or validator-failing output. */
export function detectCorruption(text: string, options: CorruptionOptions = {}): CorruptionReport {
  const maxControlRatio = options.maxControlRatio ?? 0.1;
  if (text.trim().length === 0) {
    return { corrupted: true, reason: 'empty', controlRatio: 0 };
  }
  const controlRatio = countControlChars(text) / text.length;
  if (controlRatio > maxControlRatio) {
    return { corrupted: true, reason: 'control-characters', controlRatio };
  }
  if (options.validate && !options.validate(text)) {
    return { corrupted: true, reason: 'failed-validation', controlRatio };
  }
  return { corrupted: false, controlRatio };
}

// ---------------------------------------------------------------------------
// Issue adapters
// ---------------------------------------------------------------------------

/** Convert a loop report into a `loop` issue, or null when the run is not looping. */
export function loopIssue(report: LoopReport, severity: Severity = 'high'): Issue | null {
  if (!report.looping) {
    return null;
  }
  return {
    kind: 'loop',
    severity,
    detail: `repeated step "${report.repeated ?? ''}" x${report.count} (max consecutive ${report.maxConsecutive})`,
    data: report,
  };
}

/** Convert a corruption report into a `custom` issue, or null when the output is clean. */
export function corruptionIssue(
  report: CorruptionReport,
  severity: Severity = 'high',
): Issue | null {
  if (!report.corrupted) {
    return null;
  }
  return {
    kind: 'custom',
    severity,
    detail: `output corruption: ${report.reason}`,
    data: report,
  };
}

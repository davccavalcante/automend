/**
 * Shared types for @takk/automend.
 *
 * AutoMend is a deterministic policy and scoring engine, not a model. It never calls an LLM. It
 * scores the grounding signals and evidence you feed it, monitors behavioral drift against a learned
 * baseline, and decides a recovery action, turning detect, decide, act into a repeatable, auditable
 * loop. Every type here describes data you provide or AutoMend returns, never a model output it
 * invents.
 *
 * @packageDocumentation
 */

/** A confidence value expected in the closed interval [0, 1]. Out-of-range inputs are clamped. */
export type Confidence = number;

/** A monotonic clock returning epoch milliseconds. Inject one to keep audit timestamps testable. */
export type Clock = () => number;

// ---------------------------------------------------------------------------
// Confidence scoring
// ---------------------------------------------------------------------------

/** One scored signal contributing to an aggregate confidence. */
export interface ConfidenceSignal {
  /** Stable, human-readable signal name, for example `self-reported` or `evidence-coverage`. */
  readonly name: string;
  /** Signal strength expected in [0, 1]. Values outside the range are clamped. */
  readonly value: number;
  /** Relative weight, default 1. Negative weights are rejected as invalid input. */
  readonly weight?: number;
}

/** Coarse confidence label derived from the aggregate score and the configured thresholds. */
export type ConfidenceVerdict = 'high' | 'medium' | 'low';

/** Threshold boundaries that map an aggregate score to a {@link ConfidenceVerdict}. */
export interface ConfidenceThresholds {
  /** Score greater than or equal to this is `high`. */
  readonly high: number;
  /** Score below this is `low`. Anything between `low` and `high` is `medium`. */
  readonly low: number;
}

/** Per-signal contribution detail returned alongside an aggregate confidence score. */
export interface ConfidenceContribution {
  readonly name: string;
  readonly value: number;
  readonly weight: number;
  /** This signal's share of the final score, `value * weight / totalWeight`. */
  readonly contribution: number;
}

/** Result of {@link scoreConfidence}. */
export interface ConfidenceResult {
  readonly score: Confidence;
  readonly verdict: ConfidenceVerdict;
  readonly breakdown: ReadonlyArray<ConfidenceContribution>;
}

// ---------------------------------------------------------------------------
// Typed grounding (GSAR-style hallucination detection)
// ---------------------------------------------------------------------------

/**
 * The four-way claim typology from GSAR (Typed Grounding for Hallucination Detection and Recovery in
 * Multi-Agent LLMs). The caller classifies each claim; AutoMend scores the distribution.
 */
export type ClaimType = 'grounded' | 'ungrounded' | 'contradicted' | 'complementary';

/** Epistemic strength tier of the evidence behind a claim. Custom tiers are allowed. */
export type EvidenceType = 'observed' | 'derived' | 'retrieved' | 'asserted' | (string & {});

/** One classified claim extracted from an agent output. */
export interface Claim {
  /** Stable identifier, unique within a single assessment. */
  readonly id: string;
  /** Optional claim text, kept for audit and human review. */
  readonly text?: string;
  /** Caller-assigned claim type. */
  readonly type: ClaimType;
  /** Optional evidence tier, used to weight the claim by epistemic strength. */
  readonly evidenceType?: EvidenceType;
}

/** The three-tier recovery decision GSAR couples to the groundedness score. */
export type GroundingTier = 'proceed' | 'regenerate' | 'replan';

/** Weights controlling how the typed groundedness score is computed. */
export interface GroundingWeights {
  /** Evidence-type-specific weights reflecting epistemic strength. */
  readonly evidence: Readonly<Record<string, number>>;
  /** Weight applied when a claim has no recognized evidence type. */
  readonly defaultEvidence: number;
  /** Multiplier (greater than 1) making a contradicted claim hurt more than a grounded one helps. */
  readonly contradictionPenalty: number;
  /** Fraction in [0, 1] of credit a complementary (partially supporting) claim earns. */
  readonly complementary: number;
}

/** Thresholds mapping a groundedness score to a {@link GroundingTier}. */
export interface GroundingThresholds {
  /** Score greater than or equal to this is `proceed`. */
  readonly proceed: number;
  /** Score greater than or equal to this is `regenerate`. Below it is `replan`. */
  readonly regenerate: number;
}

/** Result of {@link assessGrounding}. */
export interface GroundingResult {
  /** Asymmetric contradiction-penalized weighted groundedness, clamped to [0, 1]. */
  readonly score: number;
  /** Raw (unclamped) groundedness, which can be negative when contradictions dominate. */
  readonly raw: number;
  readonly tier: GroundingTier;
  readonly counts: Readonly<Record<ClaimType, number>>;
  readonly total: number;
}

// ---------------------------------------------------------------------------
// Drift monitoring
// ---------------------------------------------------------------------------

/** Running statistics for one named metric, maintained with Welford's online algorithm. */
export interface MetricBaseline {
  readonly count: number;
  readonly mean: number;
  /** Sum of squares of differences from the running mean. */
  readonly m2: number;
}

/** A learned baseline: running statistics keyed by metric name. */
export type Baseline = Readonly<Record<string, MetricBaseline>>;

/** A single behavioral observation: numeric values keyed by metric name. */
export type Sample = Readonly<Record<string, number>>;

/** Thresholds controlling when an observation counts as drift. */
export interface DriftThresholds {
  /** Absolute z-score at or above which a metric is flagged as drifted. */
  readonly z: number;
  /** Minimum baseline sample count before a metric can be judged. */
  readonly minSamples: number;
}

/** Per-metric drift detail. */
export interface MetricDrift {
  readonly name: string;
  readonly value: number;
  readonly mean: number;
  readonly stddev: number;
  readonly z: number;
  readonly drifted: boolean;
  /** True when the baseline had fewer than `minSamples` observations to judge against. */
  readonly insufficientData: boolean;
}

/** Result of {@link checkDrift}. */
export interface DriftReport {
  readonly drifted: boolean;
  readonly metrics: ReadonlyArray<MetricDrift>;
}

// ---------------------------------------------------------------------------
// Recovery orchestration
// ---------------------------------------------------------------------------

/** What AutoMend decides to do about a detected issue. */
export type RecoveryStrategy = 'proceed' | 'retry' | 'rollback' | 'escalate' | 'ask-human';

/** The category of problem that triggered a recovery decision. */
export type IssueKind =
  | 'low-confidence'
  | 'ungrounded'
  | 'contradicted'
  | 'drift'
  | 'tool-error'
  | 'loop'
  | 'custom';

/** Ordered severity tiers. Higher tiers compare greater. */
export type Severity = 'low' | 'medium' | 'high' | 'critical';

/** A detected problem handed to the recovery orchestrator. */
export interface Issue {
  readonly kind: IssueKind;
  readonly severity: Severity;
  readonly detail?: string;
  readonly data?: unknown;
}

/** One matching rule in a {@link RecoveryPolicy}. The first matching rule wins. */
export interface RecoveryRule {
  /** Match by issue kind. Omit to match any kind. */
  readonly kind?: IssueKind;
  /** Match only when the issue severity is at least this tier. Omit to match any severity. */
  readonly minSeverity?: Severity;
  /** Strategy to apply when this rule matches. */
  readonly strategy: RecoveryStrategy;
}

/** A deterministic recovery policy. Rules are evaluated in order, first match wins. */
export interface RecoveryPolicy {
  /** Maximum automatic retries before a `retry` decision is escalated instead. */
  readonly maxRetries: number;
  /** When true, high and critical severity issues never auto-act, they escalate or ask a human. */
  readonly safeMode: boolean;
  readonly rules: ReadonlyArray<RecoveryRule>;
  /** Strategy used when no rule matches. */
  readonly fallback: RecoveryStrategy;
}

/** Mutable retry bookkeeping passed into {@link decideRecovery}. */
export interface RecoveryState {
  /** Number of retries already attempted for the current issue. */
  readonly attempt: number;
}

/** A deterministic recovery decision. */
export interface RecoveryDecision {
  readonly strategy: RecoveryStrategy;
  readonly reason: string;
  readonly attempt: number;
  readonly issue: Issue;
}

/** Caller-provided executors that actually carry out a recovery decision. */
export interface RecoveryExecutors<T = unknown> {
  readonly proceed?: (decision: RecoveryDecision) => T | Promise<T>;
  readonly retry?: (decision: RecoveryDecision) => T | Promise<T>;
  readonly rollback?: (decision: RecoveryDecision) => T | Promise<T>;
  readonly escalate?: (decision: RecoveryDecision) => T | Promise<T>;
  readonly askHuman?: (decision: RecoveryDecision) => T | Promise<T>;
}

/** Result of {@link runRecovery}. */
export interface RecoveryOutcome<T = unknown> {
  readonly decision: RecoveryDecision;
  /** True when an executor for the chosen strategy was provided and ran. */
  readonly executed: boolean;
  readonly result?: T;
}

// ---------------------------------------------------------------------------
// Human escalation
// ---------------------------------------------------------------------------

/** Everything a human needs to act on an escalation. */
export interface EscalationContext {
  readonly issue: Issue;
  readonly decision?: RecoveryDecision;
  readonly summary?: string;
  readonly data?: unknown;
}

/** An immutable escalation record produced when automatic recovery is not safe. */
export interface EscalationRecord {
  readonly id: string;
  readonly at: number;
  readonly severity: Severity;
  readonly reason: string;
  readonly context: EscalationContext;
}

// ---------------------------------------------------------------------------
// Audit trail
// ---------------------------------------------------------------------------

/** The category of an audit entry. */
export type AuditEventType = 'detection' | 'decision' | 'outcome' | 'escalation' | 'note';

/** One append-only audit record. The hash chain is computed by sealing, not stored per entry. */
export interface AuditEntry {
  readonly seq: number;
  readonly at: number;
  readonly type: AuditEventType;
  readonly summary: string;
  readonly data?: unknown;
}

/** An append-only audit log. */
export interface AuditLog {
  readonly id: string;
  readonly entries: ReadonlyArray<AuditEntry>;
}

/** A tamper-evident seal over an {@link AuditLog}, a SHA-256 hash chain root. */
export interface AuditSeal {
  readonly algorithm: 'sha-256';
  /** Hex SHA-256 root of the entry hash chain. */
  readonly root: string;
  /** Number of entries the seal covers. */
  readonly count: number;
}

/** Result of {@link verifyAuditLog}. */
export interface VerifyResult {
  readonly valid: boolean;
  /** Sequence index of the first entry that failed verification, when invalid. */
  readonly brokenAt?: number;
}

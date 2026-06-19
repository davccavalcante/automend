# @takk/automend, Technical Specification

**Version:** 1.0.0
**Status:** Stable
**License:** Apache-2.0

This document is the binding contract between `@takk/automend` and its consumers. Behavior described here is covered by SemVer: breaking changes require a major version bump and a deprecation cycle (see [Stability promise](#5-stability-promise)).

---

## 1. Purpose

AutoMend is a universal, zero-runtime-dependency library and CLI that makes an agent run self-healing. It is the auto-pilot recovery layer: when an agent leaves the expected path (low-confidence output, ungrounded claims, behavioral drift, a recursive loop, output corruption, a tool error), AutoMend detects it, decides a recovery action, and acts.

Determinism is by policy. AutoMend does not call a model and makes no network calls. It scores the confidence signals and grounding classifications you feed it, monitors drift against a learned baseline, decides a recovery strategy with an ordered policy, and records every step in a tamper-evident audit trail. The intelligence of detection lives in the signals you supply; AutoMend makes the detect, decide, act loop deterministic, repeatable, and auditable.

It is library-shaped, not service-shaped. There is no central server, no SaaS dependency, no SDK lock-in.

---

## 2. Public surface

### 2.1 Entry points

The package ships eleven subpath exports, each with separate `import` (ESM) and `require` (CJS) conditions and matching `.d.ts` / `.d.cts` files:

| Subpath | Use |
|---|---|
| `.` | Core: `createAutoMend`, the full re-exported surface, errors, types |
| `./confidence` | Confidence scorer |
| `./grounding` | GSAR-style typed grounding |
| `./detectors` | Heuristic detectors: grounding matcher, loop, corruption |
| `./drift` | Drift monitor (Welford baseline, z-score) |
| `./recovery` | Recovery orchestrator (policy, decide, run) |
| `./escalation` | Human escalation record builder |
| `./audit` | Tamper-evident audit trail (SHA-256 seal) |
| `./interceptors` | `guardStep`, deterministic clock, issue adapters |
| `./mcp` | MCP tool-error to recovery bridge |
| `./edge` | The full node-free core for edge runtimes |
| `./package.json` | Manifest access for tooling |

An `automend` binary is exposed via `package.json#bin -> ./dist/cli/index.js`.

### 2.2 Core API

#### `createAutoMend(options?: AutoMendOptions): AutoMend`

Wires confidence scoring, typed grounding, drift detection, recovery decision, and the audit trail into one instance. Returns `{ guard, observe, baseline, audit }`.

`guard(input: GuardInput): Promise<GuardReport>` runs the configured detectors over the input, folds in any externally supplied issues, selects the most severe issue, decides a recovery strategy, and (when executors are provided) runs it, recording each step in the audit log.

```ts
interface AutoMendOptions {
  confidence?: ConfidenceThresholds;
  grounding?: AssessGroundingOptions;
  drift?: DriftThresholds;
  policy?: RecoveryPolicy;
  baseline?: Baseline;
  audit?: boolean;      // default true
  auditId?: string;
  clock?: Clock;        // default Date.now
}

interface GuardInput {
  confidence?: ReadonlyArray<ConfidenceSignal>;
  claims?: ReadonlyArray<Claim>;
  sample?: Sample;
  issues?: ReadonlyArray<Issue>;
  executors?: RecoveryExecutors<unknown>;
  state?: RecoveryState;
  observe?: boolean;    // fold the sample into the baseline, default false
}

interface GuardReport {
  healthy: boolean;
  issues: ReadonlyArray<Issue>;
  confidence?: ConfidenceResult;
  grounding?: GroundingResult;
  drift?: DriftReport;
  decision?: RecoveryDecision;
  recovery?: RecoveryOutcome<unknown>;
}
```

### 2.3 Component API (also importable from the root)

- Confidence: `scoreConfidence`, `verdictFor`, `clamp01`, `DEFAULT_CONFIDENCE_THRESHOLDS`.
- Grounding (GSAR): `assessGrounding`, `tierFor`, `DEFAULT_GROUNDING_WEIGHTS`, `DEFAULT_GROUNDING_THRESHOLDS`.
- Detectors: `classifyClaims`, `lexicalClaimType`, `tokenize`, `containment`, `detectLoop`, `detectCorruption`, `loopIssue`, `corruptionIssue`.
- Drift: `createBaseline`, `observe`, `observeMany`, `checkDrift`, `getMetric`, `DEFAULT_DRIFT_THRESHOLDS`.
- Recovery: `decideRecovery`, `runRecovery`, `compareSeverity`, `SEVERITY_ORDER`, `DEFAULT_RECOVERY_POLICY`.
- Escalation: `buildEscalation`.
- Audit: `createAuditLog`, `sealAuditLog`, `verifyAuditLog`.
- Interceptors: `guardStep`, `createDeterministicClock`, `toToolErrorIssue`.
- MCP: `interceptMcpClient`, `isMcpError`.

### 2.4 Error type

A single error type carries a stable, machine-readable code. Branch on `error.code`, never on message text.

```
Error
 └─ AutoMendError  { code: AutoMendErrorCode, details?: Record<string, unknown> }
```

`AutoMendErrorCode` is one of: `ERR_INVALID_INPUT`, `ERR_INVALID_POLICY`, `ERR_NO_EXECUTOR`, `ERR_INVALID_AUDIT`, `ERR_NOT_FOUND`. `isAutoMendError(value)` is the type guard.

---

## 3. Architecture

```
+-----------------------------------------+
| Caller code                             |
| const am = createAutoMend({...})        |
| const report = await am.guard({...})    |
+-------------------+---------------------+
                    | detect
                    v
+-----------------------------------------+
| Detection                               |
| - Confidence scorer (weighted signals)  |
| - Typed grounding (GSAR scoring)         |
| - Drift monitor (Welford + z-score)     |
| - External issues (loop, corruption,    |
|   tool-error from the MCP bridge)        |
+-------------------+---------------------+
                    | most-severe issue
                    v
+-----------------------------------------+
| Recovery orchestrator                   |
| - Ordered policy (first match wins)      |
| - Safe mode, retry budget                |
| - Strategy: proceed | retry | rollback   |
|   | escalate | ask-human                 |
+-------------------+---------------------+
                    | execute via caller callbacks
                    v
+-----------------------------------------+
| Audit trail                             |
| - Append-only entries                    |
| - SHA-256 hash chain seal (Web Crypto)   |
+-----------------------------------------+
```

### 3.1 Confidence scoring

`scoreConfidence(signals, thresholds?)` computes a weighted average in [0, 1] of the caller-provided signals (each value clamped to [0, 1], default weight 1), returns a per-signal breakdown and a coarse verdict (`high` >= 0.75, `low` < 0.4, otherwise `medium`). Empty signal lists, non-finite values, negative weights, and a zero total weight raise `ERR_INVALID_INPUT`.

### 3.2 Typed grounding (GSAR)

`assessGrounding(claims, options?)` implements the scoring core of GSAR (arXiv:2604.23366). Each claim is classified by the caller into `grounded`, `ungrounded`, `contradicted`, or `complementary`, with an optional evidence type weighting epistemic strength. The score is an asymmetric contradiction-penalized weighted groundedness: `grounded` adds its evidence weight, `complementary` adds a fraction of it, `contradicted` subtracts a multiple of it, `ungrounded` adds nothing, normalized by the summed evidence weight and clamped to [0, 1]. The score maps to a three-tier decision: `proceed` (>= 0.75), `regenerate` (>= 0.4), or `replan`.

### 3.3 Detectors

Model-free heuristics that turn raw signals into the classifications the scorers consume:

- `classifyClaims(claims, evidence, options?)`: lexical containment classifies each claim as `grounded`, `complementary`, or `ungrounded`. It never returns `contradicted`, which requires semantics.
- `detectLoop(steps, options?)`: flags a recursive or repeating run from step fingerprints by total and consecutive repetition.
- `detectCorruption(text, options?)`: flags empty, control-character-laden, or validator-failing output.

They are starting points, swap any for a real natural-language inference model or richer analyzer.

### 3.4 Drift monitor

`observe(baseline, sample)` folds a numeric sample into a per-metric baseline with Welford's online algorithm. `checkDrift(baseline, sample, thresholds?)` reports per-metric z-scores and flags a metric when its absolute z-score is at or above the threshold (default 3), after at least `minSamples` baseline observations (default 5). Below that count a metric is reported `insufficientData: true` and never flagged.

### 3.5 Recovery orchestrator

`decideRecovery(issue, policy?, state?)` evaluates an ordered policy (first matching rule wins by issue kind and minimum severity), falling back to `policy.fallback`. Two overrides apply in order: a `retry` whose attempt count has reached `maxRetries` becomes `escalate`; and in `safeMode` (default on) any automatic strategy (`proceed`, `retry`, `rollback`) on a `high` or `critical` issue becomes `escalate`. `runRecovery(decision, executors, options?)` runs the executor matching the chosen strategy, returning `executed: false` when none is provided unless `requireExecutor` is set (then `ERR_NO_EXECUTOR`).

### 3.6 Audit trail

`createAuditLog(options?)` returns an append-only logger. `sealAuditLog(log)` folds the log id and every entry into a SHA-256 hash chain via the Web Crypto API and returns the hex root. `verifyAuditLog(log, seal)` recomputes the chain and reports whether the log is byte-for-byte the one that was sealed. It is an integrity seal, not a digital signature.

---

## 4. Operational targets

| Target | Budget |
|---|---|
| Runtime dependencies (required) | 0 |
| ESM core bundle (`dist/index.js`) | <= 12 KB brotli |
| Each secondary entry | <= 6 KB brotli |
| Per-`guard` overhead (no recovery path) | sub-millisecond on M-series Mac |
| Tarball size (full package) | <= 200 KB |
| Engines | Node >= 20.0.0 |

`size-limit` enforces the bundle budgets in CI.

---

## 5. Stability promise

### 5.1 What counts as the public API

For 1.0.0 onward:

- Every name exported from `./dist/index.{js,cjs,d.ts}` and from each subpath export.
- Every type, interface, function signature, and discriminated-union variant reachable from those exports.
- The shape of `AutoMendOptions`, `GuardInput`, `GuardReport`, `Issue`, `RecoveryDecision`, `RecoveryPolicy`, `AuditEntry`, `AuditLog`, and `AuditSeal`.
- The CLI flags and subcommands of `automend`.
- The on-disk JSON shape of an audit log and its seal.

Not part of the public API: anything inside `src/` not re-exported from `src/index.ts` or a subpath entry, the format of debug log lines, and internal intermediate state.

### 5.2 SemVer policy

| Change | Bump |
|---|---|
| Bug fix, internal refactor, doc-only | patch (`1.0.0 -> 1.0.1`) |
| New export, new optional field, new issue kind | minor (`1.0.0 -> 1.1.0`) |
| Renaming or removing an export, signature change, on-disk schema change, CLI flag removal | major (`1.0.0 -> 2.0.0`) |

### 5.3 Deprecation policy

Breaking a public API requires: announce with `@deprecated` JSDoc in a minor of the current major; ship the deprecated path for at least one further minor; remove only in the next major with a migration recipe. Security-driven exceptions ship in the next patch with a `### Security` CHANGELOG entry.

### 5.4 License and provenance invariants

- License stays Apache-2.0 within a major.
- `NOTICE` is preserved verbatim in the tarball.
- Every release is published with `--provenance` (SLSA attestation by GitHub Actions). Verify via `npm view @takk/automend@<version> --json | jq .dist.attestations`.

---

## 6. Runtime expectations

- AutoMend is a library; it does not call out to any service at import time or ever. It makes zero network calls.
- It does not call a model. Detection quality is a function of the signals and classifications you supply.
- The audit seal requires a Web Crypto `SubtleCrypto` implementation, available in Node 20+, edge runtimes, and the browser. If absent, sealing raises `ERR_INVALID_AUDIT`.
- Timestamps are taken from the injected `clock` (default `Date.now`); inject one for fully deterministic audit logs.

---

## 7. Test surface

- Unit tests for every component: confidence, grounding, detectors, drift, recovery, escalation, audit, interceptors, MCP bridge, the core facade, the CLI (in-process), the canonical serializer, and the error type.
- A distribution smoke test spawns the built CLI as a single Node process and exercises the built ESM and CJS artifacts.

Coverage thresholds enforced via `vitest.config.ts`: `lines >= 80`, `functions >= 80`, `branches >= 60`, `statements >= 80`. Current run (1.0.0): 112 tests across 14 suites; `statements 93.7%, lines 93.8%, functions 98.7%, branches 88.0%`.

---

## 8. Non-goals (in 1.0)

- Streaming capture of token streams (planned for 1.1).
- A built-in natural-language inference model for grounding; the detectors are heuristic by design.
- Concurrency-safe input-matched recovery for fan-out (planned for 1.1).
- Ed25519 signing on top of the audit seal (planned for 1.1).
- Observability exporters (OpenTelemetry, Langfuse, Braintrust) and native sibling bridges (planned for 1.1).
- A hosted recovery-analytics dashboard (a separate product, not the library).

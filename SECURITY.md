# Security Policy

`@takk/automend` is a stable (1.0.0) library for self-healing and drift
recovery: confidence scoring, GSAR-style typed grounding, drift detection,
recovery orchestration, and a tamper-evident audit trail. We take security
reports seriously and aim to acknowledge each one within two business days.

## Supported versions

Each published version follows strict SemVer (see [`SPEC.md`](./SPEC.md) and
[`.github/RELEASING.md`](./.github/RELEASING.md)). Only the latest minor of the
current major receives security patches; an older major receives critical-CVE
fixes for 6 months after the next major lands.

| Package | Supported |
|---|---|
| `@takk/automend` | current `latest` dist-tag |

## Reporting a vulnerability

**Please do not file public GitHub issues for security problems.** Send reports
to **davcavalcante@proton.me** (preferred) or **say@takk.ag** (Takk relay),
with the subject line beginning `[SECURITY]`.

Include, at minimum:

- Affected version (`npm ls @takk/automend`).
- Reproduction steps or a minimal proof-of-concept.
- Impact assessment (what an attacker can achieve).
- Any suggested mitigation.

PGP / signed reports are welcome but not required. If you need an out-of-band
channel, ask in the first message and we will propose one.

## Response process

1. Acknowledgement within **2 business days**.
2. Triage and severity assignment within **7 days**.
3. Fix targeted for the next release; critical issues ship as an out-of-band
   patch on the affected minor.
4. Coordinated disclosure: the reporter is credited in the changelog and
   advisory unless they request anonymity.

## Threat model in scope

Findings in any of the following are in scope:

- **Audit integrity.** Any way to mutate a sealed audit log so that
  `verifyAuditLog` still reports `valid`, that is, any forgery of the SHA-256
  hash chain, or any path where `sealAuditLog` and `verifyAuditLog` disagree on
  an unmodified log. The seal is the compliance anchor; breaking it is a
  vulnerability.
- **Secret leakage into the audit trail.** AutoMend records the summaries and
  data you pass to it. Any path inside the library that writes data you did not
  hand it, or that copies a value you redacted before handing it in, into an
  audit entry is in scope.
- **Recovery-policy bypass.** Any way to make `safeMode` auto-act on a high or
  critical issue, to defeat the retry budget so a single issue causes unbounded
  retries, or to make `decideRecovery` ignore a matching rule, leading to a cost
  spike, an infinite loop, or a denial of service against the caller.
- **Detector evasion that corrupts state.** Any input to `classifyClaims`,
  `detectLoop`, `detectCorruption`, or the drift baseline that throws an
  unhandled error, corrupts the Welford baseline, or makes the canonical
  serializer emit ambiguous output that breaks the seal.
- **Supply chain.** Tarball contamination, compromised npm scope, or a published
  artifact whose provenance attestation does not match the source commit.

## Out of scope

- The quality or truthfulness of the signals and classifications you feed
  AutoMend. It scores what you provide; it does not call a model and cannot
  judge whether your inputs are correct.
- The behavior of any agent, tool, or model you wire AutoMend around, and the
  safety of their outputs.
- The custody of your secrets before they reach the library (your environment,
  your secret manager), that is the operator's responsibility.
- Theoretical attacks against the cryptographic primitives used for the audit
  seal (SHA-256 via the Web Crypto API), report those upstream.

## Supply-chain assurances

- **Zero required runtime dependencies.** The attack surface from transitive
  dependencies is eliminated; the whole engine uses only the runtime's standard
  library and the Web Crypto API.
- **Provenance.** Every release is published with `npm publish --provenance`
  (SLSA attestation by GitHub Actions). Verify with
  `npm view @takk/automend@<version> --json | jq .dist.attestations`.
- **Lockfile committed.** `pnpm-lock.yaml` is tracked in git for reproducible
  installs.

# Contributing to @takk/automend

Thanks for considering a contribution. This document is the canonical guide for proposing changes to `@takk/automend`.

The project is open source under [Apache License 2.0](../LICENSE). The package surface and stability promise are documented in [SPEC.md](../SPEC.md).

---

## 1. Code of conduct

Be respectful, be precise, and assume good faith. The maintainer reads every issue and PR personally; disrespectful, harmful, or manipulative behavior is grounds for removal from the project.

---

## 2. Contributor license

Every contribution is governed by the Apache License 2.0 (the same license the project is published under). Sign off every commit with `git commit -s` (Developer Certificate of Origin):

```bash
git commit -s -m "fix(recovery): cap retry budget at maxRetries"
```

The `-s` flag appends a `Signed-off-by:` trailer that attests you have the right to submit the change under Apache 2.0. PRs without DCO sign-off are not merged.

---

## 3. Local setup

### 3.1 Prerequisites

- **Node 20, 22, or 24.** CI runs the full matrix; pick one for local dev. `.nvmrc` pins the canonical line.
- **pnpm 10.** The repo uses `pnpm` for install and scripts. `pnpm-lock.yaml` is the source of truth.
- **git** with `git commit -s` configured (DCO).

### 3.2 Clone and install

```bash
git clone https://github.com/davccavalcante/automend.git
cd automend
pnpm install
```

### 3.3 Verify locally

```bash
pnpm verify          # lint + typecheck + test + build + smoke:dist + publint
# or run individually:
pnpm lint
pnpm typecheck
pnpm test
pnpm test:coverage
pnpm build
pnpm smoke:dist
pnpm publint
```

Current baseline (verify before opening a PR): **112 tests passing across 14 suites**. Coverage `lines 93.8% / statements 93.7% / functions 98.7% / branches 88.0%`. Run the suite on Node 24 too before pushing; the CI matrix includes it.

---

## 4. Branch and commit conventions

### 4.1 Branch names

- `fix/<short-slug>`, bug fixes
- `feat/<short-slug>`, new optional surface (minor bump)
- `docs/<short-slug>`, README/SPEC/CHANGELOG-only changes
- `chore/<short-slug>`, tooling, deps, CI
- `refactor/<short-slug>`, internal restructuring with no API change

Avoid PRs larger than about 500 LOC; split into smaller logically-coherent PRs.

### 4.2 Commit style

[Conventional Commits](https://www.conventionalcommits.org/) are encouraged but not enforced. What IS enforced:

- **One commit per logical change.** No `WIP` or `fixup` commits in the merged history.
- **Imperative subject up to 70 chars.** Body wrap at 72 cols.
- **DCO sign-off (`git commit -s`).**
- **No commit credits to Massive Intelligence (IM) assistants.** This is the Creator's discipline.

### 4.3 What requires a discussion before coding

Open a GitHub Issue first if your change touches:

- A new public export (SemVer minor or major impact, see [SPEC.md](../SPEC.md)).
- A new `IssueKind`, `RecoveryStrategy`, or `AuditEventType`.
- The on-disk JSON shape of an audit log or its SHA-256 seal.
- The CLI flags or subcommands.
- The `RecoveryPolicy`, detector, or executor contracts.

For docs-only fixes, typos, or contained internal refactors, skip the issue and open a PR directly.

---

## 5. Pull request workflow

### 5.1 Before opening

- All checks green: `pnpm verify`.
- Coverage thresholds preserved or improved (see `vitest.config.ts`).
- For any change that touches the public API: `SPEC.md` and `README.md` updated.
- For any deprecated surface: `@deprecated` JSDoc plus a `### Deprecated` section in the next `CHANGELOG.md` entry.

### 5.2 PR description

Fill the [PULL_REQUEST_TEMPLATE.md](./PULL_REQUEST_TEMPLATE.md) honestly. Empty sections are not acceptable; write "N/A" with a one-line reason if a section truly does not apply.

### 5.3 Review

The maintainer reviews every PR personally. Expect:

- Surgical line-by-line read.
- A question on intent before merge (Creator's discipline: "if you notice any problem, error, or inconsistency, ask before acting").
- Required for governance-touching changes: explicit Creator approval before merge.

### 5.4 After merge

CI publishes nothing on merge to `main`. Publishing is a Creator-triggered, two-step flow (`release.yml` then `npm-publish.yml`), see [RELEASING.md](./RELEASING.md).

---

## 6. Tests

Add tests for any non-trivial change. Patterns:

- **Vitest** (`tests/**/*.test.ts`). One file per surface area. Inject the clock for determinism; never rely on wall-clock time.
- **Distribution smoke** (`scripts/smoke-dist.mjs`) exercises the BUILT artifacts in `dist/` exactly as a consumer would, including spawning the compiled CLI as a single Node process. Never spawn the CLI through the `tsx` wrapper for exit-code assertions; it masks the real exit code.
- **No reliance on a network or a model** in CI. AutoMend calls neither; tests run offline.

Every fix-able bug ships with a regression test that fails pre-fix and passes post-fix.

---

## 7. Security disclosure

Do NOT open a public GitHub Issue for security vulnerabilities. Email `davcavalcante@proton.me` with the prefix `[SECURITY]` and we will coordinate fix and disclosure timeline privately.

---

## 8. Releasing

Releases are maintainer-only. The full runbook lives in [RELEASING.md](./RELEASING.md). Contributors do not tag, do not publish, do not edit historical CHANGELOG entries (those are immutable per Keep a Changelog).

When proposing a change that warrants a release, indicate in your PR description which SemVer bump you believe it triggers (patch, minor, or major per [SPEC.md](../SPEC.md)). The maintainer makes the final call.

---

## 9. Communication

- **GitHub Issues** for bug reports and feature requests (see [ISSUE_TEMPLATE/](./ISSUE_TEMPLATE)).
- **GitHub Discussions** (if enabled) for design conversations.
- **Email** `davcavalcante@proton.me` for anything private, sensitive, or trademark/licence-related.

The project's primary language for code, docs, CI, issues, and PRs is **English**. Use English in PR descriptions and code comments.

---

## Contact

**David C Cavalcante**
- Email: [davcavalcante@proton.me](mailto:davcavalcante@proton.me)
- LinkedIn: [linkedin.com/in/hellodav](https://linkedin.com/in/hellodav)
- GitHub: [github.com/davccavalcante](https://github.com/davccavalcante)
- X: [x.com/davccavalcante](https://x.com/davccavalcante)
- Project site: [takk.ag](https://takk.ag)

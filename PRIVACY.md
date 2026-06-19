# Privacy Notice, AutoMend

This notice describes what data `@takk/automend` processes when you install
and run it. AutoMend is an npm library and CLI that runs entirely inside your
own process and infrastructure. The author (David C Cavalcante) hosts no
service, sees no traffic, and collects no telemetry.

Last updated: **2026-06-19**.

---

## 1. What AutoMend is, and isn't

AutoMend is a library you install and run in your own environment. There is
**no AutoMend cloud**, no account, no sign-up. The author does not host any
endpoint that your installation talks to. AutoMend makes **zero outbound
network calls of any kind**: it does not call a model, a provider, or the
author. It is a deterministic, in-process scoring and policy engine.

---

## 2. Data AutoMend processes (in your process)

### 2.1 Signals, claims, and samples (in memory)

You pass confidence signals, classified claims, and behavioral samples to
AutoMend's functions. They are held in process memory only for the duration of
the call and the lifetime of the objects you keep. They are never sent anywhere.

### 2.2 The drift baseline (in memory)

The drift monitor keeps per-metric running statistics (count, mean, and the
Welford sum of squares). This is numeric summary data, not raw history, and it
lives only where you keep the baseline object.

### 2.3 The audit trail (in memory by default)

The audit logger records an append-only list of entries, each with a sequence
number, a timestamp, a type, a summary, and the optional `data` you pass. **It
records only what you hand it.** If you put a prompt, a tool payload, or
personal data into an issue detail or an audit entry's `data`, it will be in the
audit log. Redact or omit sensitive values before you pass them in.

The audit log lives in memory. AutoMend does not write it to disk on its own.
If you serialize a log or its SHA-256 seal to a file (or feed one to the
`automend inspect` / `automend verify` CLI commands), that persistence and its
protection are under your control.

### 2.4 No provider traffic

AutoMend never dispatches a request to any model, tool, or provider. It has no
adapters that call out. The agents and tools you wrap around it make their own
calls, governed by their own policies, not by AutoMend.

---

## 3. Data AutoMend does NOT collect

- **No telemetry to the author.** AutoMend makes zero outbound network calls.
  Nothing leaves your process.
- **No analytics.** No usage statistics, no error reporting, no fingerprinting.
- **No third-party SDK that phones home.** AutoMend has zero required runtime
  dependencies; the audit seal uses the platform Web Crypto API, not a package.

---

## 4. GDPR + LGPD posture

AutoMend itself processes the signals and summaries you supply, not end-user
personal data by default. The prompts, payloads, and any personal data you
choose to place into an issue detail or an audit entry are **your** data under
**your** control.

For operators in scope of **GDPR** or **LGPD**:

- **Minimisation**: pass only the metadata you need into audit entries; keep raw
  payloads out of the `data` field.
- **Right to erasure**: discard the in-memory audit log, and delete any file you
  chose to serialize it to.
- **Portability**: the audit log and seal are plain JSON and portable by
  construction.

---

## 5. Security disclosure

See [`SECURITY.md`](./SECURITY.md) for vulnerability reports and the threat
model. The author can be reached at **davcavalcante@proton.me** (preferred) or
**say@takk.ag** (Takk relay) with the `[SECURITY]` prefix.

---

## 6. Children

AutoMend is developer infrastructure with no user-facing surface and no
features directed at children. It is not intended for direct use by children
under 13.

---

## 7. Changes to this notice

This file is versioned in git alongside the code. Material changes are announced
in [`CHANGELOG.md`](./CHANGELOG.md) and in the next release notes on GitHub.

---

## 8. Contact

- General (author): **davcavalcante@proton.me**
- Takk relay: **say@takk.ag**
- LinkedIn: <https://linkedin.com/in/hellodav>
- Security: **davcavalcante@proton.me** (or **say@takk.ag**) with the
  `[SECURITY]` prefix (see [`SECURITY.md`](./SECURITY.md)).

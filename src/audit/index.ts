/**
 * Audit logger.
 *
 * An append-only record of every detection, decision, outcome, and escalation, with a tamper-evident
 * SHA-256 hash chain you can seal and later verify. The chain uses the Web Crypto API (not
 * node:crypto), so the audit surface stays node-free and runs in Node, edge runtimes, and the
 * browser. This supports the immutable execution-record requirement that regulations such as EU AI
 * Act Article 12 ask of high-risk systems. It is an integrity seal, not a digital signature: it
 * proves a log was not altered after sealing, not who produced it.
 *
 * @packageDocumentation
 */

import { canonicalize } from '../canonical.js';
import { AutoMendError } from '../errors.js';
import { cyrb53 } from '../hash.js';
import type {
  AuditEntry,
  AuditEventType,
  AuditLog,
  AuditSeal,
  Clock,
  VerifyResult,
} from '../types.js';

export type { AuditEntry, AuditEventType, AuditLog, AuditSeal, VerifyResult } from '../types.js';

const CHAIN_PREFIX = 'automend-audit-v1';

/** A live, append-only audit logger. */
export interface AuditLogger {
  /** Append an entry and return it. */
  append(type: AuditEventType, summary: string, data?: unknown): AuditEntry;
  /** A snapshot of the entries appended so far. */
  entries(): ReadonlyArray<AuditEntry>;
  /** A snapshot of the whole log. */
  log(): AuditLog;
  /** Seal the current log into a tamper-evident SHA-256 root. */
  seal(): Promise<AuditSeal>;
  /** Verify the current log against a previously produced seal. */
  verify(seal: AuditSeal): Promise<VerifyResult>;
}

/** Options for {@link createAuditLog}. */
export interface CreateAuditLogOptions {
  /** Stable log id. Defaults to a content-addressed id derived from the creation timestamp. */
  readonly id?: string;
  /** Clock for entry timestamps. Defaults to `Date.now`. Inject one for deterministic logs. */
  readonly clock?: Clock;
}

/** Create a live, append-only audit logger. */
export function createAuditLog(options: CreateAuditLogOptions = {}): AuditLogger {
  const clock = options.clock ?? Date.now;
  const id = options.id ?? `audit_${cyrb53(`${CHAIN_PREFIX}:${clock()}`)}`;
  const entries: AuditEntry[] = [];
  let seq = 0;

  function append(type: AuditEventType, summary: string, data?: unknown): AuditEntry {
    const at = clock();
    const entry: AuditEntry =
      data === undefined ? { seq, at, type, summary } : { seq, at, type, summary, data };
    entries.push(entry);
    seq += 1;
    return entry;
  }

  function log(): AuditLog {
    return { id, entries: [...entries] };
  }

  return {
    append,
    entries: () => [...entries],
    log,
    seal: () => sealAuditLog(log()),
    verify: (seal) => verifyAuditLog(log(), seal),
  };
}

function getSubtle(): SubtleCrypto {
  const provider = (globalThis as { crypto?: Crypto }).crypto;
  if (!provider?.subtle) {
    throw new AutoMendError(
      'ERR_INVALID_AUDIT',
      'Web Crypto SubtleCrypto is unavailable in this runtime',
    );
  }
  return provider.subtle;
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await getSubtle().digest('SHA-256', bytes);
  let hex = '';
  for (const byte of new Uint8Array(digest)) {
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}

async function chainRoot(log: AuditLog): Promise<string> {
  let prev = await sha256Hex(`${CHAIN_PREFIX}:${log.id}`);
  for (const entry of log.entries) {
    prev = await sha256Hex(`${prev}\n${canonicalize(entry)}`);
  }
  return prev;
}

/** Seal a log into a tamper-evident SHA-256 hash-chain root. */
export async function sealAuditLog(log: AuditLog): Promise<AuditSeal> {
  if (typeof log.id !== 'string' || !Array.isArray(log.entries)) {
    throw new AutoMendError('ERR_INVALID_AUDIT', 'log must have a string id and an entries array');
  }
  const root = await chainRoot(log);
  return { algorithm: 'sha-256', root, count: log.entries.length };
}

/**
 * Verify a log against a seal. Reports `valid: false` and, on a length mismatch, the index at which
 * the logs diverge in size. Recompute is full-chain; pinpointing a single altered field is by design
 * out of scope for the compact root-only seal.
 */
export async function verifyAuditLog(log: AuditLog, seal: AuditSeal): Promise<VerifyResult> {
  if (seal.algorithm !== 'sha-256') {
    throw new AutoMendError('ERR_INVALID_AUDIT', `unsupported seal algorithm "${seal.algorithm}"`);
  }
  if (log.entries.length !== seal.count) {
    return { valid: false, brokenAt: Math.min(log.entries.length, seal.count) };
  }
  const root = await chainRoot(log);
  return root === seal.root ? { valid: true } : { valid: false };
}

/**
 * Command logic for the automend CLI.
 *
 * `runCli` is pure with respect to the environment: it takes the argv tail and an IO object (write,
 * error, readFile) and returns a sysexits-style exit code. The bin (index.ts) wires the real process
 * streams and node:fs. Testing calls runCli in-process with a fake IO, never by spawning, so exit
 * codes are the CLI's own.
 *
 * @packageDocumentation
 */

import { verifyAuditLog } from '../audit/index.js';
import { scoreConfidence } from '../confidence/index.js';
import { AutoMendError } from '../errors.js';
import { assessGrounding } from '../grounding/index.js';
import type { AuditLog, AuditSeal, Claim, ConfidenceSignal } from '../types.js';
import { parseArgs } from './args.js';

/** Side-effect surface the CLI needs, abstracted for in-process testing. */
export interface CliIO {
  write(text: string): void;
  error(text: string): void;
  readFile(path: string): string;
}

/** sysexits-style exit codes plus a verify-failed code. */
export const EXIT = {
  OK: 0,
  FAIL: 1,
  USAGE: 64,
  DATA: 65,
  NOINPUT: 66,
} as const;

const VERSION = '1.0.0';

const HELP = `automend ${VERSION}, self-healing and drift recovery for agents.

Usage:
  automend <command> [arguments]

Commands:
  score <file>            Score confidence signals (JSON array or { "signals": [...] }).
  assess <file>           Assess typed grounding for claims (JSON array or { "claims": [...] }).
  inspect <file>          Summarize an audit log JSON ({ "id", "entries" }).
  verify <log> <seal>     Verify an audit log against a seal JSON ({ "algorithm", "root", "count" }).
  help                    Print this help.
  version                 Print the version.

Exit codes: 0 ok, 1 verify failed, 64 usage error, 65 bad data, 66 unreadable input.
`;

/** Run the CLI and return an exit code. */
export async function runCli(argv: ReadonlyArray<string>, io: CliIO): Promise<number> {
  const { command, positionals } = parseArgs(argv);

  if (command === undefined || command === 'help' || command === '--help') {
    io.write(HELP);
    return EXIT.OK;
  }
  if (command === 'version' || command === '--version') {
    io.write(`${VERSION}\n`);
    return EXIT.OK;
  }

  switch (command) {
    case 'score':
      return runScore(positionals, io);
    case 'assess':
      return runAssess(positionals, io);
    case 'inspect':
      return runInspect(positionals, io);
    case 'verify':
      return runVerify(positionals, io);
    default:
      io.error(`unknown command "${command}". Run "automend help".\n`);
      return EXIT.USAGE;
  }
}

function readJson(
  path: string,
  io: CliIO,
): { ok: true; value: unknown } | { ok: false; code: number } {
  let raw: string;
  try {
    raw = io.readFile(path);
  } catch (error) {
    io.error(`cannot read "${path}": ${describe(error)}\n`);
    return { ok: false, code: EXIT.NOINPUT };
  }
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch (error) {
    io.error(`invalid JSON in "${path}": ${describe(error)}\n`);
    return { ok: false, code: EXIT.DATA };
  }
}

function runScore(positionals: ReadonlyArray<string>, io: CliIO): number {
  const file = positionals[0];
  if (file === undefined) {
    io.error('usage: automend score <file>\n');
    return EXIT.USAGE;
  }
  const parsed = readJson(file, io);
  if (!parsed.ok) {
    return parsed.code;
  }
  const signals = extractArray<ConfidenceSignal>(parsed.value, 'signals');
  if (signals === null) {
    io.error('expected a JSON array of signals or an object with a "signals" array\n');
    return EXIT.DATA;
  }
  try {
    const result = scoreConfidence(signals);
    io.write(`score=${result.score.toFixed(4)} verdict=${result.verdict}\n`);
    io.write(`${JSON.stringify(result, null, 2)}\n`);
    return EXIT.OK;
  } catch (error) {
    return reportDomainError(error, io);
  }
}

function runAssess(positionals: ReadonlyArray<string>, io: CliIO): number {
  const file = positionals[0];
  if (file === undefined) {
    io.error('usage: automend assess <file>\n');
    return EXIT.USAGE;
  }
  const parsed = readJson(file, io);
  if (!parsed.ok) {
    return parsed.code;
  }
  const claims = extractArray<Claim>(parsed.value, 'claims');
  if (claims === null) {
    io.error('expected a JSON array of claims or an object with a "claims" array\n');
    return EXIT.DATA;
  }
  try {
    const result = assessGrounding(claims);
    io.write(`score=${result.score.toFixed(4)} tier=${result.tier} total=${result.total}\n`);
    io.write(`${JSON.stringify(result, null, 2)}\n`);
    return EXIT.OK;
  } catch (error) {
    return reportDomainError(error, io);
  }
}

function runInspect(positionals: ReadonlyArray<string>, io: CliIO): number {
  const file = positionals[0];
  if (file === undefined) {
    io.error('usage: automend inspect <file>\n');
    return EXIT.USAGE;
  }
  const parsed = readJson(file, io);
  if (!parsed.ok) {
    return parsed.code;
  }
  const log = parsed.value as AuditLog;
  if (typeof log.id !== 'string' || !Array.isArray(log.entries)) {
    io.error('expected an audit log with a string "id" and an "entries" array\n');
    return EXIT.DATA;
  }
  const byType: Record<string, number> = {};
  for (const entry of log.entries) {
    byType[entry.type] = (byType[entry.type] ?? 0) + 1;
  }
  io.write(`id=${log.id} entries=${log.entries.length}\n`);
  io.write(`${JSON.stringify({ id: log.id, entries: log.entries.length, byType }, null, 2)}\n`);
  return EXIT.OK;
}

async function runVerify(positionals: ReadonlyArray<string>, io: CliIO): Promise<number> {
  const logFile = positionals[0];
  const sealFile = positionals[1];
  if (logFile === undefined || sealFile === undefined) {
    io.error('usage: automend verify <log> <seal>\n');
    return EXIT.USAGE;
  }
  const logParsed = readJson(logFile, io);
  if (!logParsed.ok) {
    return logParsed.code;
  }
  const sealParsed = readJson(sealFile, io);
  if (!sealParsed.ok) {
    return sealParsed.code;
  }
  try {
    const result = await verifyAuditLog(logParsed.value as AuditLog, sealParsed.value as AuditSeal);
    if (result.valid) {
      io.write('valid: the audit log matches the seal\n');
      return EXIT.OK;
    }
    io.write(
      `INVALID: the audit log does not match the seal${
        result.brokenAt !== undefined ? ` (diverges at entry ${result.brokenAt})` : ''
      }\n`,
    );
    return EXIT.FAIL;
  } catch (error) {
    return reportDomainError(error, io);
  }
}

function extractArray<T>(value: unknown, key: string): ReadonlyArray<T> | null {
  if (Array.isArray(value)) {
    return value as ReadonlyArray<T>;
  }
  if (typeof value === 'object' && value !== null) {
    const nested = (value as Record<string, unknown>)[key];
    if (Array.isArray(nested)) {
      return nested as ReadonlyArray<T>;
    }
  }
  return null;
}

function reportDomainError(error: unknown, io: CliIO): number {
  if (error instanceof AutoMendError) {
    io.error(`${error.code}: ${error.message}\n`);
    return EXIT.DATA;
  }
  io.error(`error: ${describe(error)}\n`);
  return EXIT.DATA;
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

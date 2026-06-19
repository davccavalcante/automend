import { describe, expect, it } from 'vitest';
import { createAuditLog } from '../src/audit/index.js';
import { type CliIO, EXIT, runCli } from '../src/cli/commands.js';
import { createDeterministicClock } from '../src/interceptors/index.js';

function makeIO(files: Record<string, string> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const io: CliIO = {
    write: (text) => out.push(text),
    error: (text) => err.push(text),
    readFile: (path) => {
      const file = files[path];
      if (file === undefined) {
        throw new Error(`ENOENT: ${path}`);
      }
      return file;
    },
  };
  return { io, out: () => out.join(''), err: () => err.join('') };
}

describe('runCli', () => {
  it('prints the version', async () => {
    const io = makeIO();
    expect(await runCli(['version'], io.io)).toBe(EXIT.OK);
    expect(io.out().trim()).toBe('1.0.0');
  });

  it('prints help on no command and mentions automend', async () => {
    const io = makeIO();
    expect(await runCli([], io.io)).toBe(EXIT.OK);
    expect(io.out()).toContain('automend');
  });

  it('exits 64 on an unknown command', async () => {
    const io = makeIO();
    expect(await runCli(['frobnicate'], io.io)).toBe(EXIT.USAGE);
  });

  it('scores a confidence signal file', async () => {
    const io = makeIO({ 'signals.json': JSON.stringify({ signals: [{ name: 'a', value: 0.9 }] }) });
    expect(await runCli(['score', 'signals.json'], io.io)).toBe(EXIT.OK);
    expect(io.out()).toContain('verdict=high');
  });

  it('accepts a bare array for score', async () => {
    const io = makeIO({ 's.json': JSON.stringify([{ name: 'a', value: 0.1 }]) });
    expect(await runCli(['score', 's.json'], io.io)).toBe(EXIT.OK);
    expect(io.out()).toContain('verdict=low');
  });

  it('exits 64 when the score file argument is missing', async () => {
    const io = makeIO();
    expect(await runCli(['score'], io.io)).toBe(EXIT.USAGE);
  });

  it('exits 66 when the file cannot be read', async () => {
    const io = makeIO();
    expect(await runCli(['score', 'missing.json'], io.io)).toBe(EXIT.NOINPUT);
  });

  it('exits 65 on invalid JSON', async () => {
    const io = makeIO({ 'bad.json': '{not json' });
    expect(await runCli(['score', 'bad.json'], io.io)).toBe(EXIT.DATA);
  });

  it('exits 65 on a bad shape', async () => {
    const io = makeIO({ 'x.json': JSON.stringify({ nope: true }) });
    expect(await runCli(['score', 'x.json'], io.io)).toBe(EXIT.DATA);
  });

  it('exits 65 when scoring rejects the input', async () => {
    const io = makeIO({ 'x.json': JSON.stringify({ signals: [] }) });
    expect(await runCli(['score', 'x.json'], io.io)).toBe(EXIT.DATA);
  });

  it('assesses a claims file', async () => {
    const io = makeIO({
      'claims.json': JSON.stringify({
        claims: [{ id: '1', type: 'grounded', evidenceType: 'observed' }],
      }),
    });
    expect(await runCli(['assess', 'claims.json'], io.io)).toBe(EXIT.OK);
    expect(io.out()).toContain('tier=proceed');
  });

  it('inspects an audit log file', async () => {
    const log = JSON.stringify({
      id: 'demo',
      entries: [{ seq: 0, at: 0, type: 'detection', summary: 'x' }],
    });
    const io = makeIO({ 'log.json': log });
    expect(await runCli(['inspect', 'log.json'], io.io)).toBe(EXIT.OK);
    expect(io.out()).toContain('id=demo');
  });

  it('verifies an audit log against a valid seal', async () => {
    const logger = createAuditLog({ id: 'v', clock: createDeterministicClock() });
    logger.append('detection', 'a');
    const seal = await logger.seal();
    const io = makeIO({
      'log.json': JSON.stringify(logger.log()),
      'seal.json': JSON.stringify(seal),
    });
    expect(await runCli(['verify', 'log.json', 'seal.json'], io.io)).toBe(EXIT.OK);
    expect(io.out()).toContain('valid');
  });

  it('fails verification with exit 1 on a tampered log', async () => {
    const logger = createAuditLog({ id: 'v', clock: createDeterministicClock() });
    logger.append('detection', 'a');
    const seal = await logger.seal();
    const tampered = { id: 'v', entries: [{ seq: 0, at: 0, type: 'detection', summary: 'b' }] };
    const io = makeIO({
      'log.json': JSON.stringify(tampered),
      'seal.json': JSON.stringify(seal),
    });
    expect(await runCli(['verify', 'log.json', 'seal.json'], io.io)).toBe(EXIT.FAIL);
    expect(io.out()).toContain('INVALID');
  });

  it('exits 64 when verify is missing the seal argument', async () => {
    const io = makeIO({ 'log.json': '{}' });
    expect(await runCli(['verify', 'log.json'], io.io)).toBe(EXIT.USAGE);
  });
});

import { describe, expect, it } from 'vitest';
import { createAuditLog, sealAuditLog, verifyAuditLog } from '../src/audit/index.js';
import { AutoMendError } from '../src/errors.js';
import { createDeterministicClock } from '../src/interceptors/index.js';
import type { AuditLog } from '../src/types.js';

describe('createAuditLog', () => {
  it('appends sequential, timestamped entries', () => {
    const log = createAuditLog({ id: 'fixed', clock: createDeterministicClock(100, 10) });
    log.append('detection', 'low confidence', { score: 0.1 });
    log.append('decision', 'retry');
    const entries = log.entries();
    expect(entries).toHaveLength(2);
    expect(entries[0]?.seq).toBe(0);
    expect(entries[0]?.at).toBe(100);
    expect(entries[1]?.seq).toBe(1);
    expect(entries[1]?.at).toBe(110);
    expect(entries[1]?.data).toBeUndefined();
  });

  it('derives a default id when none is given', () => {
    const log = createAuditLog({ clock: () => 0 });
    expect(log.log().id.startsWith('audit_')).toBe(true);
  });
});

describe('audit seal', () => {
  it('produces a hex SHA-256 root that verifies for an unmodified log', async () => {
    const logger = createAuditLog({ id: 'seal', clock: createDeterministicClock() });
    logger.append('detection', 'a');
    logger.append('decision', 'b');
    const seal = await logger.seal();
    expect(seal.algorithm).toBe('sha-256');
    expect(/^[0-9a-f]{64}$/.test(seal.root)).toBe(true);
    expect(seal.count).toBe(2);
    expect((await logger.verify(seal)).valid).toBe(true);
  });

  it('detects tampering with an entry', async () => {
    const logger = createAuditLog({ id: 'seal', clock: createDeterministicClock() });
    logger.append('detection', 'original');
    const seal = await logger.seal();
    const tampered: AuditLog = {
      id: 'seal',
      entries: [{ seq: 0, at: 0, type: 'detection', summary: 'tampered' }],
    };
    expect((await verifyAuditLog(tampered, seal)).valid).toBe(false);
  });

  it('detects an added or removed entry via the count', async () => {
    const logger = createAuditLog({ id: 'seal', clock: createDeterministicClock() });
    logger.append('detection', 'a');
    const seal = await logger.seal();
    logger.append('note', 'sneaky addition');
    const result = await verifyAuditLog(logger.log(), seal);
    expect(result.valid).toBe(false);
    expect(result.brokenAt).toBe(1);
  });

  it('rejects an unsupported seal algorithm', async () => {
    const log: AuditLog = { id: 'x', entries: [] };
    await expect(
      verifyAuditLog(log, { algorithm: 'md5' as 'sha-256', root: '', count: 0 }),
    ).rejects.toThrowError(AutoMendError);
  });

  it('rejects a malformed log on seal', async () => {
    await expect(sealAuditLog({ id: 1 as unknown as string, entries: [] })).rejects.toThrowError(
      AutoMendError,
    );
  });
});

import { describe, expect, it } from 'vitest';
import { createAutoMend } from '../src/index.js';
import { createDeterministicClock } from '../src/interceptors/index.js';
import type { Claim, ConfidenceSignal } from '../src/types.js';

const grounded: Claim[] = [
  { id: '1', type: 'grounded', evidenceType: 'observed' },
  { id: '2', type: 'grounded', evidenceType: 'observed' },
];
const ungrounded: Claim[] = [
  { id: '1', type: 'contradicted', evidenceType: 'observed' },
  { id: '2', type: 'ungrounded', evidenceType: 'observed' },
];
const strong: ConfidenceSignal[] = [{ name: 'self', value: 0.95 }];
const weak: ConfidenceSignal[] = [{ name: 'self', value: 0.05 }];

describe('createAutoMend', () => {
  it('reports healthy when every detector is clean', async () => {
    const am = createAutoMend({ clock: createDeterministicClock() });
    const report = await am.guard({ confidence: strong, claims: grounded });
    expect(report.healthy).toBe(true);
    expect(report.issues).toHaveLength(0);
    expect(report.confidence?.verdict).toBe('high');
    expect(report.grounding?.tier).toBe('proceed');
  });

  it('detects low confidence and decides a recovery', async () => {
    const am = createAutoMend({ clock: createDeterministicClock() });
    const report = await am.guard({
      confidence: weak,
      executors: { escalate: () => 'escalated' },
    });
    expect(report.healthy).toBe(false);
    expect(report.issues[0]?.kind).toBe('low-confidence');
    expect(report.decision).toBeDefined();
  });

  it('escalates a contradicted, replan-tier output and runs the executor', async () => {
    const am = createAutoMend({ clock: createDeterministicClock() });
    const report = await am.guard({
      claims: ungrounded,
      executors: { escalate: () => 'human' },
    });
    expect(report.grounding?.tier).toBe('replan');
    expect(report.issues[0]?.kind).toBe('contradicted');
    // contradicted maps to rollback, but high severity in safe mode escalates.
    expect(report.decision?.strategy).toBe('escalate');
    expect(report.recovery?.executed).toBe(true);
    expect(report.recovery?.result).toBe('human');
  });

  it('detects drift against a learned baseline and folds the sample when asked', async () => {
    const am = createAutoMend({ clock: createDeterministicClock() });
    for (let i = 0; i < 6; i += 1) {
      am.observe({ latency: 100 + (i % 2) });
    }
    const report = await am.guard({ sample: { latency: 9000 }, observe: true });
    expect(report.drift?.drifted).toBe(true);
    expect(report.issues[0]?.kind).toBe('drift');
    // The folded sample is now part of the baseline.
    expect(am.baseline().latency?.count).toBe(7);
  });

  it('records an audit trail of detections, decisions, and outcomes', async () => {
    const am = createAutoMend({ clock: createDeterministicClock(), auditId: 'core' });
    await am.guard({ confidence: weak, executors: { escalate: () => 'ok' } });
    const entries = am.audit?.entries() ?? [];
    const types = entries.map((entry) => entry.type);
    expect(types).toContain('detection');
    expect(types).toContain('decision');
    expect(types).toContain('outcome');
    const seal = await am.audit?.seal();
    expect(seal && /^[0-9a-f]{64}$/.test(seal.root)).toBe(true);
  });

  it('can run with auditing disabled', async () => {
    const am = createAutoMend({ audit: false });
    const report = await am.guard({ confidence: strong });
    expect(report.healthy).toBe(true);
    expect(am.audit).toBeUndefined();
  });

  it('folds externally supplied issues into the pass', async () => {
    const am = createAutoMend({ clock: createDeterministicClock() });
    const report = await am.guard({
      confidence: strong,
      issues: [{ kind: 'loop', severity: 'high', detail: 'repeated tool call' }],
      executors: { escalate: () => 'stopped' },
    });
    expect(report.healthy).toBe(false);
    expect(report.issues.some((issue) => issue.kind === 'loop')).toBe(true);
    expect(report.recovery?.result).toBe('stopped');
    const types = (am.audit?.entries() ?? []).map((entry) => entry.summary);
    expect(types.some((summary) => summary.includes('external issue'))).toBe(true);
  });
});

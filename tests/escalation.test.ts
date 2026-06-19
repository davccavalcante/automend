import { describe, expect, it } from 'vitest';
import { buildEscalation } from '../src/escalation/index.js';
import type { EscalationContext } from '../src/types.js';

const context: EscalationContext = {
  issue: { kind: 'contradicted', severity: 'high', detail: 'fabricated id' },
  summary: 'agent invented a product id',
};

describe('buildEscalation', () => {
  it('builds a record carrying severity, reason, and context', () => {
    const record = buildEscalation(context, { clock: () => 42 });
    expect(record.at).toBe(42);
    expect(record.severity).toBe('high');
    expect(record.reason).toBe('agent invented a product id');
    expect(record.context).toBe(context);
    expect(record.id.startsWith('esc_')).toBe(true);
  });

  it('produces a content-addressed, deterministic id for the same context and time', () => {
    const a = buildEscalation(context, { clock: () => 7 });
    const b = buildEscalation(context, { clock: () => 7 });
    expect(a.id).toBe(b.id);
  });

  it('changes the id when the timestamp changes', () => {
    const a = buildEscalation(context, { clock: () => 1 });
    const b = buildEscalation(context, { clock: () => 2 });
    expect(a.id).not.toBe(b.id);
  });

  it('falls back to the decision reason, then a default reason', () => {
    const fromDecision = buildEscalation(
      {
        issue: { kind: 'drift', severity: 'low' },
        decision: {
          strategy: 'escalate',
          reason: 'safe mode',
          attempt: 0,
          issue: { kind: 'drift', severity: 'low' },
        },
      },
      { clock: () => 0 },
    );
    expect(fromDecision.reason).toBe('safe mode');

    const fromDefault = buildEscalation(
      { issue: { kind: 'loop', severity: 'low' } },
      { clock: () => 0 },
    );
    expect(fromDefault.reason).toBe('escalation for loop');
  });
});

import { describe, expect, it } from 'vitest';
import { AutoMendError } from '../src/errors.js';
import {
  compareSeverity,
  DEFAULT_RECOVERY_POLICY,
  decideRecovery,
  runRecovery,
  SEVERITY_ORDER,
} from '../src/recovery/index.js';
import type { Issue, RecoveryPolicy } from '../src/types.js';

describe('compareSeverity', () => {
  it('orders severity tiers', () => {
    expect(compareSeverity('low', 'critical')).toBeLessThan(0);
    expect(compareSeverity('critical', 'low')).toBeGreaterThan(0);
    expect(compareSeverity('high', 'high')).toBe(0);
    expect(SEVERITY_ORDER.critical).toBeGreaterThan(SEVERITY_ORDER.low);
  });
});

describe('decideRecovery', () => {
  it('matches the first applicable rule', () => {
    const issue: Issue = { kind: 'contradicted', severity: 'low' };
    const decision = decideRecovery(issue);
    expect(decision.strategy).toBe('rollback');
    expect(decision.attempt).toBe(0);
  });

  it('escalates an exhausted retry budget', () => {
    const issue: Issue = { kind: 'ungrounded', severity: 'low' };
    const decision = decideRecovery(issue, DEFAULT_RECOVERY_POLICY, { attempt: 2 });
    expect(decision.strategy).toBe('escalate');
    expect(decision.reason).toContain('retry budget exhausted');
  });

  it('increments the attempt count on a retry', () => {
    const issue: Issue = { kind: 'ungrounded', severity: 'low' };
    const decision = decideRecovery(issue, DEFAULT_RECOVERY_POLICY, { attempt: 0 });
    expect(decision.strategy).toBe('retry');
    expect(decision.attempt).toBe(1);
  });

  it('escalates high severity in safe mode instead of auto-acting', () => {
    const issue: Issue = { kind: 'tool-error', severity: 'critical' };
    const decision = decideRecovery(issue);
    expect(decision.strategy).toBe('escalate');
    expect(decision.reason).toContain('safe mode');
  });

  it('auto-acts on high severity when safe mode is off', () => {
    const policy: RecoveryPolicy = { ...DEFAULT_RECOVERY_POLICY, safeMode: false };
    const decision = decideRecovery({ kind: 'tool-error', severity: 'high' }, policy);
    expect(decision.strategy).toBe('retry');
  });

  it('uses the fallback when no rule matches', () => {
    const policy: RecoveryPolicy = {
      maxRetries: 1,
      safeMode: false,
      rules: [],
      fallback: 'ask-human',
    };
    const decision = decideRecovery({ kind: 'custom', severity: 'low' }, policy);
    expect(decision.strategy).toBe('ask-human');
    expect(decision.reason).toContain('no rule matched');
  });

  it('respects a rule minSeverity gate', () => {
    const lowDrift = decideRecovery({ kind: 'drift', severity: 'low' });
    expect(lowDrift.strategy).toBe('retry');
    const highDrift = decideRecovery({ kind: 'drift', severity: 'high' });
    expect(highDrift.strategy).toBe('escalate');
  });

  it('rejects a malformed policy', () => {
    const bad: RecoveryPolicy = { ...DEFAULT_RECOVERY_POLICY, maxRetries: -1 };
    expect(() => decideRecovery({ kind: 'custom', severity: 'low' }, bad)).toThrowError(
      AutoMendError,
    );
  });
});

describe('runRecovery', () => {
  it('runs the executor matching the chosen strategy', async () => {
    const decision = decideRecovery({ kind: 'contradicted', severity: 'low' });
    const outcome = await runRecovery(decision, {
      rollback: () => 'rolled-back',
    });
    expect(outcome.executed).toBe(true);
    expect(outcome.result).toBe('rolled-back');
  });

  it('returns executed false when no executor matches', async () => {
    const decision = decideRecovery({ kind: 'tool-error', severity: 'critical' });
    const outcome = await runRecovery(decision, {});
    expect(outcome.executed).toBe(false);
    expect(outcome.result).toBeUndefined();
  });

  it('throws when requireExecutor is set and none matches', async () => {
    const decision = decideRecovery({ kind: 'tool-error', severity: 'critical' });
    await expect(runRecovery(decision, {}, { requireExecutor: true })).rejects.toThrowError(
      AutoMendError,
    );
  });
});

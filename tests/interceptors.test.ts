import { describe, expect, it } from 'vitest';
import {
  createDeterministicClock,
  guardStep,
  toToolErrorIssue,
} from '../src/interceptors/index.js';
import type { Issue } from '../src/types.js';

describe('createDeterministicClock', () => {
  it('advances by a fixed step on each call', () => {
    const clock = createDeterministicClock(10, 5);
    expect(clock()).toBe(10);
    expect(clock()).toBe(15);
    expect(clock()).toBe(20);
  });
});

describe('toToolErrorIssue', () => {
  it('wraps an Error with its message', () => {
    const issue = toToolErrorIssue(new Error('boom'));
    expect(issue.kind).toBe('tool-error');
    expect(issue.severity).toBe('medium');
    expect(issue.detail).toBe('boom');
  });

  it('stringifies a non-error value', () => {
    const issue = toToolErrorIssue('nope', 'high');
    expect(issue.detail).toBe('nope');
    expect(issue.severity).toBe('high');
  });
});

describe('guardStep', () => {
  it('accepts a clean result', async () => {
    const result = await guardStep(() => 'ok');
    expect(result.ok).toBe(true);
    expect(result.result).toBe('ok');
    expect(result.issue).toBeUndefined();
  });

  it('routes a detected issue through recovery', async () => {
    const inspect = (value: string): Issue | null =>
      value === 'bad' ? { kind: 'ungrounded', severity: 'low' } : null;
    const result = await guardStep(() => 'bad', {
      inspect,
      executors: { retry: () => 'retried' },
    });
    expect(result.ok).toBe(false);
    expect(result.issue?.kind).toBe('ungrounded');
    expect(result.recovery?.executed).toBe(true);
    expect(result.recovery?.result).toBe('retried');
  });

  it('routes a thrown error through recovery', async () => {
    const result = await guardStep(
      () => {
        throw new Error('tool failed');
      },
      { executors: { retry: () => 'recovered' } },
    );
    expect(result.ok).toBe(false);
    expect(result.issue?.kind).toBe('tool-error');
    expect(result.recovery?.result).toBe('recovered');
  });

  it('uses a custom onError classifier', async () => {
    const result = await guardStep(
      () => {
        throw new Error('x');
      },
      { onError: () => ({ kind: 'loop', severity: 'high' }) },
    );
    expect(result.issue?.kind).toBe('loop');
  });
});

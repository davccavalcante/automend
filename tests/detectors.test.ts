import { describe, expect, it } from 'vitest';
import {
  classifyClaims,
  containment,
  corruptionIssue,
  detectCorruption,
  detectLoop,
  lexicalClaimType,
  loopIssue,
  tokenize,
} from '../src/detectors/index.js';

describe('tokenize and containment', () => {
  it('lowercases and drops tokens shorter than two characters', () => {
    const tokens = tokenize('The SKY is Blue, a 9');
    expect(tokens.has('the')).toBe(true);
    expect(tokens.has('sky')).toBe(true);
    expect(tokens.has('a')).toBe(false);
    expect(tokens.has('9')).toBe(false);
  });

  it('computes the fraction of claim tokens present in the evidence', () => {
    const claim = tokenize('blue sky');
    const evidence = tokenize('the sky is blue today');
    expect(containment(claim, evidence)).toBe(1);
    expect(containment(tokenize('green grass'), evidence)).toBe(0);
    expect(containment(new Set<string>(), evidence)).toBe(0);
  });
});

describe('lexicalClaimType and classifyClaims', () => {
  it('grounds a fully covered claim, marks a partial one complementary, and an unrelated one ungrounded', () => {
    const evidence = tokenize('the customer order shipped on monday from the warehouse');
    expect(lexicalClaimType('order shipped monday', evidence)).toBe('grounded');
    expect(lexicalClaimType('order shipped tuesday afternoon', evidence)).toBe('complementary');
    expect(lexicalClaimType('refund issued yesterday', evidence)).toBe('ungrounded');
  });

  it('classifies a batch of claims into Claim objects', () => {
    const claims = classifyClaims(
      [
        { id: '1', text: 'the sky is blue', evidenceType: 'observed' },
        { id: '2', text: 'mars is purple' },
      ],
      ['the sky is blue today'],
    );
    expect(claims[0]?.type).toBe('grounded');
    expect(claims[0]?.evidenceType).toBe('observed');
    expect(claims[1]?.type).toBe('ungrounded');
    expect(claims[1]?.evidenceType).toBeUndefined();
  });

  it('never infers contradiction from lexical overlap', () => {
    const claims = classifyClaims([{ id: '1', text: 'anything at all' }], ['anything at all']);
    expect(claims[0]?.type).not.toBe('contradicted');
  });
});

describe('detectLoop', () => {
  it('flags high total repetition', () => {
    const report = detectLoop(['a', 'b', 'a', 'a']);
    expect(report.looping).toBe(true);
    expect(report.repeated).toBe('a');
    expect(report.count).toBe(3);
  });

  it('flags consecutive repetition below the total threshold', () => {
    const report = detectLoop(['x', 'y', 'y']);
    expect(report.looping).toBe(true);
    expect(report.maxConsecutive).toBe(2);
  });

  it('does not flag a varied run', () => {
    const report = detectLoop(['a', 'b', 'c'], { maxConsecutive: 2, maxRepeats: 3 });
    expect(report.looping).toBe(false);
  });

  it('handles an empty run', () => {
    const report = detectLoop([]);
    expect(report.looping).toBe(false);
    expect(report.repeated).toBeUndefined();
    expect(report.count).toBe(0);
  });
});

describe('detectCorruption', () => {
  it('flags empty or whitespace-only output', () => {
    expect(detectCorruption('   ').corrupted).toBe(true);
    expect(detectCorruption('   ').reason).toBe('empty');
  });

  it('flags output with too many control characters', () => {
    const controlRun = Array.from({ length: 10 }, () => String.fromCharCode(1)).join('');
    const report = detectCorruption(`ok${controlRun}`);
    expect(report.corrupted).toBe(true);
    expect(report.reason).toBe('control-characters');
    expect(report.controlRatio).toBeGreaterThan(0.1);
  });

  it('flags output that fails a structural validator', () => {
    const report = detectCorruption('{not json', {
      validate: (text) => {
        try {
          JSON.parse(text);
          return true;
        } catch {
          return false;
        }
      },
    });
    expect(report.corrupted).toBe(true);
    expect(report.reason).toBe('failed-validation');
  });

  it('passes clean output', () => {
    expect(detectCorruption('a normal sentence').corrupted).toBe(false);
  });
});

describe('issue adapters', () => {
  it('builds a loop issue only when looping', () => {
    expect(loopIssue({ looping: false, count: 1, maxConsecutive: 1 })).toBeNull();
    const issue = loopIssue({ looping: true, repeated: 'a', count: 3, maxConsecutive: 3 });
    expect(issue?.kind).toBe('loop');
    expect(issue?.severity).toBe('high');
  });

  it('builds a corruption issue only when corrupted', () => {
    expect(corruptionIssue({ corrupted: false, controlRatio: 0 })).toBeNull();
    const issue = corruptionIssue({ corrupted: true, reason: 'empty', controlRatio: 0 });
    expect(issue?.kind).toBe('custom');
    expect(issue?.detail).toContain('empty');
  });
});

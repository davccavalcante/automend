import { describe, expect, it } from 'vitest';
import { canonicalize } from '../src/canonical.js';
import { cyrb53 } from '../src/hash.js';

describe('canonicalize', () => {
  it('orders object keys deterministically', () => {
    expect(canonicalize({ b: 1, a: 2 })).toBe(canonicalize({ a: 2, b: 1 }));
    expect(canonicalize({ a: 1, b: 2 })).toBe('{"a":1,"b":2}');
  });

  it('preserves array order', () => {
    expect(canonicalize([3, 1, 2])).toBe('[3,1,2]');
  });

  it('handles primitives, null, and nested structures', () => {
    expect(canonicalize(null)).toBe('null');
    expect(canonicalize('x')).toBe('"x"');
    expect(canonicalize(true)).toBe('true');
    expect(canonicalize({ n: { z: 1, a: 2 } })).toBe('{"n":{"a":2,"z":1}}');
  });

  it('drops undefined and function members of objects', () => {
    expect(canonicalize({ a: 1, b: undefined, c: () => 1 })).toBe('{"a":1}');
  });

  it('encodes non-finite numbers as null', () => {
    expect(canonicalize(Number.POSITIVE_INFINITY)).toBe('null');
    expect(canonicalize(Number.NaN)).toBe('null');
  });

  it('encodes bigint as its string form', () => {
    expect(canonicalize(10n)).toBe('"10"');
  });
});

describe('cyrb53', () => {
  it('is deterministic and 14 lowercase hex characters', () => {
    const a = cyrb53('hello');
    expect(a).toBe(cyrb53('hello'));
    expect(/^[0-9a-f]{14}$/.test(a)).toBe(true);
  });

  it('differs for different inputs and seeds', () => {
    expect(cyrb53('a')).not.toBe(cyrb53('b'));
    expect(cyrb53('a', 1)).not.toBe(cyrb53('a', 2));
  });
});

import { describe, expect, it } from 'vitest';
import { AutoMendError, isAutoMendError } from '../src/errors.js';

describe('AutoMendError', () => {
  it('carries a code and optional details', () => {
    const error = new AutoMendError('ERR_INVALID_INPUT', 'bad', { field: 'value' });
    expect(error.name).toBe('AutoMendError');
    expect(error.code).toBe('ERR_INVALID_INPUT');
    expect(error.details).toEqual({ field: 'value' });
    expect(error).toBeInstanceOf(Error);
  });

  it('omits details when not provided', () => {
    const error = new AutoMendError('ERR_NOT_FOUND', 'missing');
    expect(error.details).toBeUndefined();
  });

  it('is recognized by the type guard', () => {
    expect(isAutoMendError(new AutoMendError('ERR_INVALID_AUDIT', 'x'))).toBe(true);
    expect(isAutoMendError(new Error('x'))).toBe(false);
    expect(isAutoMendError('x')).toBe(false);
  });
});

/**
 * The single error type for @takk/automend.
 *
 * Every failure raised by the library is an {@link AutoMendError} carrying a stable, machine-readable
 * {@link AutoMendErrorCode}. Callers branch on `error.code`, never on message text.
 *
 * @packageDocumentation
 */

/** Stable, machine-readable error codes. Branch on these, not on message strings. */
export type AutoMendErrorCode =
  | 'ERR_INVALID_INPUT'
  | 'ERR_INVALID_POLICY'
  | 'ERR_NO_EXECUTOR'
  | 'ERR_INVALID_AUDIT'
  | 'ERR_NOT_FOUND';

/** The single error type thrown across the whole library. */
export class AutoMendError extends Error {
  readonly code: AutoMendErrorCode;
  /** Optional structured context for logging and debugging. */
  readonly details?: Readonly<Record<string, unknown>>;

  constructor(
    code: AutoMendErrorCode,
    message: string,
    details?: Readonly<Record<string, unknown>>,
  ) {
    super(message);
    this.name = 'AutoMendError';
    this.code = code;
    if (details !== undefined) {
      this.details = details;
    }
    Object.setPrototypeOf(this, AutoMendError.prototype);
  }
}

/** Type guard for {@link AutoMendError}. */
export function isAutoMendError(value: unknown): value is AutoMendError {
  return value instanceof AutoMendError;
}

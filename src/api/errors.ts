/**
 * Every rejected command fails with an ApiError. `code` is stable and machine-readable
 * (the UI maps it to copy); `message` is plain English for logs and fallbacks.
 */
export type ApiErrorCode =
  | 'invalid_input' // failed schema validation at the boundary
  | 'not_found' // referenced id does not exist
  | 'forbidden' // caller's role may not do this
  | 'invalid_state' // command not valid in the current state (e.g. bidding on a closed sale)
  | 'bid_too_low' // below opening bid or current bid + 1
  | 'insufficient_credits' // spendable credits < amount
  | 'insufficient_units'; // holder has no unreserved unit to redeem

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly details: Readonly<Record<string, unknown>>;

  constructor(code: ApiErrorCode, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.details = Object.freeze({ ...details });
  }
}

export const isApiError = (e: unknown): e is ApiError => e instanceof ApiError;

/** For states the type system can't rule out but the logic should. */
export function bug(message: string): never {
  throw new Error(`bug: ${message}`);
}

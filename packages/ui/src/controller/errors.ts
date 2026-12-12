/**
 * Classification of rejections from the search client (M4 planning review section 5.10).
 * Internal: the controller (step S2) adds the client's state and its own request records to
 * decide between index-scope and query-scope errors and between its own and external
 * cancellations. This module only says what kind of error a value is.
 *
 * Errors are recognized by shape (name, code, and for client errors `retryable`), never by
 * `instanceof`: the UI imports neither error class at run time (its imports of core and the
 * runtime are type-only), and a page may hold more than one copy of either class. The code
 * lists are declared here because the runtime exports its codes as a type only; the
 * compile-time checks below keep them complete.
 */
import type { ErrorCode } from '@yoursearch/core';
import type { ClientErrorCode } from '@yoursearch/runtime-browser';

/** Every code a rejection from the search client can carry, plus `INTERNAL_ERROR` for others. */
export type SearchErrorCode = ErrorCode | ClientErrorCode;

export interface ClassifiedError {
  /**
   * `aborted`: either class with the code `ABORTED` (a cancellation, never shown as an error).
   * `client`: a `SearchClientError`. `core`: a `YourSearchError`. `unexpected`: anything else.
   */
  readonly kind: 'aborted' | 'client' | 'core' | 'unexpected';
  readonly code: SearchErrorCode;
  readonly message: string;
  /** Client errors say so themselves; core errors are not retryable; unexpected ones are. */
  readonly retryable: boolean;
}

const CORE_ERROR_CODES = [
  'QUERY_INVALID',
  'INVALID_SETTINGS',
  'INVALID_DOCUMENTS',
  'CHUNK_TOO_LARGE',
  'INDEX_FORMAT_UNSUPPORTED',
  'ANALYZER_MISMATCH',
  'DOCSTORE_INVALID',
  'ABORTED',
] as const satisfies readonly ErrorCode[];

const CLIENT_ERROR_CODES = [
  'INDEX_FETCH_FAILED',
  'INDEX_TOO_LARGE',
  'INDEX_INTEGRITY_FAILED',
  'WORKER_FAILED',
  'ABORTED',
  'INTERNAL_ERROR',
  'REQUEST_NOT_CLONEABLE',
] as const satisfies readonly ClientErrorCode[];

// Compile-time completeness: a code added to either union without being listed fails here.
type AssertNever<T extends never> = T;
type _CoreCodesComplete = AssertNever<Exclude<ErrorCode, (typeof CORE_ERROR_CODES)[number]>>;
type _ClientCodesComplete = AssertNever<
  Exclude<ClientErrorCode, (typeof CLIENT_ERROR_CODES)[number]>
>;

const CORE_CODES: ReadonlySet<string> = new Set(CORE_ERROR_CODES);
const CLIENT_CODES: ReadonlySet<string> = new Set(CLIENT_ERROR_CODES);

interface ErrorShape {
  readonly name: unknown;
  readonly code: unknown;
  readonly message: unknown;
  readonly retryable?: unknown;
}

/** What kind of error `error` is. Never throws. */
export function classifyError(error: unknown): ClassifiedError {
  if (isObject(error)) {
    const { name, code, message } = error;
    const text = typeof message === 'string' ? message : '';
    if (name === 'SearchClientError' && isCode(code, CLIENT_CODES)) {
      if (typeof error.retryable === 'boolean') {
        if (code === 'ABORTED') return { kind: 'aborted', code, message: text, retryable: false };
        return { kind: 'client', code, message: text, retryable: error.retryable };
      }
    } else if (name === 'YourSearchError' && isCode(code, CORE_CODES)) {
      if (code === 'ABORTED') return { kind: 'aborted', code, message: text, retryable: false };
      return { kind: 'core', code, message: text, retryable: false };
    }
  }
  return {
    kind: 'unexpected',
    code: 'INTERNAL_ERROR',
    message: describe(error),
    retryable: true,
  };
}

function isObject(value: unknown): value is ErrorShape {
  return typeof value === 'object' && value !== null;
}

function isCode(code: unknown, codes: ReadonlySet<string>): code is SearchErrorCode {
  return typeof code === 'string' && codes.has(code);
}

function describe(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return `a non-error value was thrown (${error === null ? 'null' : typeof error})`;
}

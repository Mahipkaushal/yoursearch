/**
 * Error ownership for the browser runtime (TECHNICAL_DECISIONS TD-28, M3-D2 and T1).
 *
 * - `YourSearchError` (from `@yoursearch/core`) means core raised the error: manifest and
 *   partition validation, index opening, query validation, hydration checks.
 * - `SearchClientError` means the browser client raised it: fetching, the origin rule, size
 *   limits, integrity, the Worker lifecycle, scheduling and cancellation, or an unexpected
 *   exception reaching the client boundary.
 *
 * Every rejection from the client is one of the two. Core's `ErrorCode` is not extended:
 * the runtime owns its codes. `SearchClientError` does not extend `YourSearchError`, because
 * that class types `code` as core's `ErrorCode` and a subclass cannot widen it.
 *
 * Errors cross the executor boundary (Worker `postMessage`, or the lazily loaded fallback
 * chunk) as plain `SerializedError` data and are re-created on the main thread, so callers
 * always receive their own `YourSearchError` class and `instanceof` holds.
 */
import { YourSearchError, type ErrorCode } from '@yoursearch/core/errors';

/** Error codes raised by the browser client itself. */
export type ClientErrorCode =
  /** Network failure, HTTP error status, a manifest that is not JSON, or an origin violation. */
  | 'INDEX_FETCH_FAILED'
  /** Declared index size above `maxIndexRawBytes`, or a manifest above its size cap. */
  | 'INDEX_TOO_LARGE'
  /** Size or SHA-256 mismatch, invalid UTF-8, or a malformed document-store chunk. */
  | 'INDEX_INTEGRITY_FAILED'
  /** The Worker crashed or broke the protocol after it became ready. */
  | 'WORKER_FAILED'
  /** The request was superseded, aborted by its caller, or the client was destroyed. */
  | 'ABORTED'
  /** An exception that is neither a core nor a client error reached the client boundary. */
  | 'INTERNAL_ERROR'
  /** The request cannot be structured-cloned for the executor (for example, it holds a function). */
  | 'REQUEST_NOT_CLONEABLE';

/** Every client error code, for validating untrusted serialized errors. */
export const CLIENT_ERROR_CODES = [
  'INDEX_FETCH_FAILED',
  'INDEX_TOO_LARGE',
  'INDEX_INTEGRITY_FAILED',
  'WORKER_FAILED',
  'ABORTED',
  'INTERNAL_ERROR',
  'REQUEST_NOT_CLONEABLE',
] as const satisfies readonly ClientErrorCode[];

/**
 * Every core error code. Declared here, not imported, because core exports `ErrorCode` as a
 * type only; `satisfies` and the completeness check below keep it in step with core.
 */
export const CORE_ERROR_CODES = [
  'QUERY_INVALID',
  'INVALID_SETTINGS',
  'INVALID_DOCUMENTS',
  'CHUNK_TOO_LARGE',
  'INDEX_FORMAT_UNSUPPORTED',
  'ANALYZER_MISMATCH',
  'DOCSTORE_INVALID',
  'ABORTED',
] as const satisfies readonly ErrorCode[];

// Compile-time completeness: adding a code to either union without listing it fails here.
type AssertNever<T extends never> = T;
type _CoreCodesComplete = AssertNever<Exclude<ErrorCode, (typeof CORE_ERROR_CODES)[number]>>;
type _ClientCodesComplete = AssertNever<
  Exclude<ClientErrorCode, (typeof CLIENT_ERROR_CODES)[number]>
>;

const CORE_CODES: ReadonlySet<string> = new Set(CORE_ERROR_CODES);
const CLIENT_CODES: ReadonlySet<string> = new Set(CLIENT_ERROR_CODES);

/** An error raised by the browser client (not by core). */
export class SearchClientError extends Error {
  override readonly name = 'SearchClientError';
  readonly code: ClientErrorCode;
  /** Whether repeating the operation (a new request, or `preload()` in the error state) can help. */
  readonly retryable: boolean;

  constructor(
    code: ClientErrorCode,
    message: string,
    options: { readonly retryable: boolean; readonly cause?: unknown },
  ) {
    super(`${code}: ${message}`, 'cause' in options ? { cause: options.cause } : undefined);
    this.code = code;
    this.retryable = options.retryable;
  }
}

/** The error for a load attempt cancelled through its signal (for example `destroy()`). */
export function aborted(): SearchClientError {
  return new SearchClientError('ABORTED', 'loading was aborted', { retryable: false });
}

/** Plain, structured-cloneable form of an error crossing the executor boundary. */
export type SerializedError =
  | { readonly origin: 'core'; readonly code: ErrorCode; readonly message: string }
  | {
      readonly origin: 'client';
      readonly code: ClientErrorCode;
      readonly message: string;
      readonly retryable: boolean;
    }
  | { readonly origin: 'unexpected'; readonly name: string; readonly message: string };

/**
 * Serialize any thrown value. Messages are stored without the `CODE: ` prefix that both
 * error constructors add, so re-creating an error does not double it.
 *
 * Errors are recognized by shape as well as by class: the Worker bundle and the fallback
 * chunk may carry their own copy of core, whose `YourSearchError` is a different class.
 */
export function serializeError(error: unknown): SerializedError {
  if (isErrorShape(error, 'YourSearchError', CORE_CODES)) {
    return {
      origin: 'core',
      code: error.code as ErrorCode,
      message: stripCodePrefix(error.code, error.message),
    };
  }
  if (
    isErrorShape(error, 'SearchClientError', CLIENT_CODES) &&
    typeof error.retryable === 'boolean'
  ) {
    return {
      origin: 'client',
      code: error.code as ClientErrorCode,
      message: stripCodePrefix(error.code, error.message),
      retryable: error.retryable,
    };
  }
  if (error instanceof Error) {
    return { origin: 'unexpected', name: error.name, message: error.message };
  }
  return { origin: 'unexpected', name: typeof error, message: describe(error) };
}

/**
 * Validate a serialized error received from another context (for example a Worker
 * message). Returns a fresh object, or `undefined` when the value is malformed; the caller
 * treats that as a protocol violation.
 */
export function parseSerializedError(value: unknown): SerializedError | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const v = value as Record<string, unknown>;
  if (typeof v.message !== 'string') return undefined;
  switch (v.origin) {
    case 'core':
      return typeof v.code === 'string' && CORE_CODES.has(v.code)
        ? { origin: 'core', code: v.code as ErrorCode, message: v.message }
        : undefined;
    case 'client':
      return typeof v.code === 'string' &&
        CLIENT_CODES.has(v.code) &&
        typeof v.retryable === 'boolean'
        ? {
            origin: 'client',
            code: v.code as ClientErrorCode,
            message: v.message,
            retryable: v.retryable,
          }
        : undefined;
    case 'unexpected':
      return typeof v.name === 'string'
        ? { origin: 'unexpected', name: v.name, message: v.message }
        : undefined;
    default:
      return undefined;
  }
}

/**
 * Re-create a serialized error on the caller's side: core errors as this module's (the
 * caller's) `YourSearchError`, client errors as `SearchClientError`, and unexpected errors
 * as `SearchClientError('INTERNAL_ERROR')` with the original name in the message.
 *
 * `options.cause` is the original exception. Only the main-thread path has it (a Worker
 * cannot send one); it is attached to `INTERNAL_ERROR` only.
 */
export function deserializeError(
  serialized: SerializedError,
  options?: { readonly cause: unknown },
): YourSearchError | SearchClientError {
  switch (serialized.origin) {
    case 'core':
      return new YourSearchError(serialized.code, serialized.message);
    case 'client':
      return new SearchClientError(serialized.code, serialized.message, {
        retryable: serialized.retryable,
      });
    case 'unexpected':
      return new SearchClientError(
        'INTERNAL_ERROR',
        `${serialized.name}: ${serialized.message}`,
        options === undefined ? { retryable: true } : { retryable: true, cause: options.cause },
      );
  }
}

/**
 * Re-create any thrown value as a caller error on the main-thread path: the same classes,
 * codes, and messages a Worker's serialized error would produce, plus the original
 * exception as `cause` of an `INTERNAL_ERROR`.
 */
export function toCallerError(error: unknown): YourSearchError | SearchClientError {
  const serialized = serializeError(error);
  return deserializeError(
    serialized,
    serialized.origin === 'unexpected' ? { cause: error } : undefined,
  );
}

function isErrorShape(
  value: unknown,
  name: string,
  codes: ReadonlySet<string>,
): value is {
  readonly name: string;
  readonly code: string;
  readonly message: string;
  readonly retryable?: unknown;
} {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as { name?: unknown; code?: unknown; message?: unknown };
  return (
    v.name === name &&
    typeof v.code === 'string' &&
    codes.has(v.code) &&
    typeof v.message === 'string'
  );
}

function stripCodePrefix(code: string, message: string): string {
  const prefix = `${code}: `;
  return message.startsWith(prefix) ? message.slice(prefix.length) : message;
}

/** Describe a thrown non-Error value without ever throwing. */
function describe(value: unknown): string {
  try {
    return String(value);
  } catch {
    return 'unprintable thrown value';
  }
}

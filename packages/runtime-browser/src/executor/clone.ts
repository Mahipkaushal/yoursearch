/**
 * Requests that cannot be structured-cloned (TD-28 clarification, 2026-12-10). A request is
 * cloned when it is dispatched: by `postMessage` on the Worker path, by `structuredClone`
 * on the main-thread path. Both report the same error, with a fixed message (engines word
 * their native clone errors differently), so the two modes behave identically.
 */
import { SearchClientError, toCallerError } from '../errors.ts';
import type { CallerError, RequestOutcome } from './types.ts';

export type RequestKind = 'search' | 'suggest';

/** The outcome for a request whose dispatch threw `error` while cloning it. */
export function cloneFailure(kind: RequestKind, error: unknown): RequestOutcome<never> {
  return { ok: false, generationLost: false, error: cloneError(kind, error) };
}

function cloneError(kind: RequestKind, error: unknown): CallerError {
  if (!isDataCloneError(error)) return toCallerError(error);
  return new SearchClientError(
    'REQUEST_NOT_CLONEABLE',
    `the ${kind} request cannot be structured-cloned (it may hold a function, a symbol, or a DOM node)`,
    { retryable: false },
  );
}

function isDataCloneError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { name?: unknown }).name === 'DataCloneError'
  );
}

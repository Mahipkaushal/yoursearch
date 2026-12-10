/** Small HTTP helpers shared by the manifest and artifact stages. */
import { SearchClientError } from '../errors.ts';

/** The subset of `fetch` the loader uses; injectable for tests (not public API). */
export type FetchLike = (input: URL, init: RequestInit) => Promise<Response>;

/** The error for a load attempt cancelled through its signal (for example `destroy()`). */
export function aborted(): SearchClientError {
  return new SearchClientError('ABORTED', 'loading was aborted', { retryable: false });
}

/**
 * Throw `ABORTED` if the attempt was cancelled. A function call on purpose: TypeScript keeps
 * `signal.aborted` narrowed to `false` across `await`, so inline re-checks after an await
 * look like dead code to the type checker although the signal can flip at any time.
 */
export function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) throw aborted();
}

/** A short, safe description of a thrown value for error messages. */
export function describeCause(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  try {
    return String(error);
  } catch {
    return 'unprintable thrown value';
  }
}

/** Release the connection of a response whose body will not be read. */
export function discardBody(response: Response): void {
  response.body?.cancel().catch(ignore);
}

/** Cancelling a stream that already failed or finished may reject; nothing to do. */
export function ignore(): void {
  // Intentionally empty.
}

/** Small HTTP helpers shared by the manifest and artifact stages. */
import { aborted, SearchClientError } from '../errors.ts';

/** The subset of `fetch` the loader uses; injectable for tests (not public API). */
export type FetchLike = (input: URL, init: RequestInit) => Promise<Response>;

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

/**
 * Stream a response body chunk by chunk into `onChunk`, which may throw a
 * `SearchClientError` (a size limit) to stop reading. On any failure the stream is
 * cancelled; a `SearchClientError` propagates as it is, anything else (a failed stream, or
 * a cancelled attempt) is replaced by `failure(error)`. A response without a body is empty.
 */
export async function readBody(
  response: Response,
  onChunk: (chunk: Uint8Array) => void,
  failure: (error: unknown) => SearchClientError,
): Promise<void> {
  const body = response.body;
  if (body === null) return;
  const reader = body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      onChunk(value);
    }
  } catch (error) {
    reader.cancel().catch(ignore);
    throw error instanceof SearchClientError ? error : failure(error);
  }
}

/** Decode bytes as UTF-8, or `undefined` if they are not valid UTF-8. */
export function decodeUtf8(bytes: Uint8Array): string | undefined {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return undefined;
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

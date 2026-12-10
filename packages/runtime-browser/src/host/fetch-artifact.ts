/**
 * Downloading one artifact (index file or document-store chunk) with exact size and
 * integrity enforcement (planning review section 7.1, stages 5-7; TD-28 M3-D4, M3-D16).
 *
 * - The declared `FileRef.bytes` is checked against a per-file ceiling before the request.
 * - The body is streamed into a buffer of exactly the declared size. The count is of
 *   decoded body bytes, as the Fetch API delivers them; `Content-Length` is never read.
 * - Reading stops at the first chunk that would exceed the declared size.
 * - A body that ends short, or whose stream fails before completion, is rejected.
 * - SHA-256 runs over exactly the downloaded bytes through `crypto.subtle`. Without it
 *   (insecure context) the result is `integrity: 'unavailable'`; the length check still
 *   applies.
 * - A path that failed size, hash, or UTF-8 checks is marked `reloadOnRetry`: the next load
 *   attempt fetches it with `cache: 'reload'`, so a corrupt response cached under an
 *   immutable name cannot fail forever.
 */
import type { FileRef } from '@yoursearch/core';

import { SearchClientError, type ClientErrorCode } from '../errors.ts';
import {
  aborted,
  describeCause,
  discardBody,
  ignore,
  throwIfAborted,
  type FetchLike,
} from './http.ts';
import type { Sha256Hex } from './integrity.ts';
import { finalResponseUrl } from './urls.ts';

/** Why an artifact failed; the generation rules (host.ts, section 7.5) are based on it. */
export type ArtifactFailureReason =
  | 'too-large' // declared size above the per-file ceiling
  | 'network' // the request or the body stream failed
  | 'http-status' // a non-2xx response
  | 'origin' // served from another origin
  | 'size' // more or fewer bytes than declared
  | 'sha256' // hash mismatch
  | 'encoding' // not valid UTF-8
  | 'malformed'; // a document-store chunk that is not a JSON array of documents

/** Reasons meaning the content is not what a build wrote: refetch with `cache: 'reload'`. */
const RELOAD_REASONS: ReadonlySet<ArtifactFailureReason> = new Set([
  'size',
  'sha256',
  'encoding',
  'malformed',
]);

/**
 * A `SearchClientError` with artifact details for the host. Internal: it serializes like
 * any `SearchClientError` (same `name`), so the extra fields never cross the boundary.
 */
export class ArtifactError extends SearchClientError {
  readonly path: string;
  readonly reason: ArtifactFailureReason;
  /** HTTP status for `http-status` failures. */
  readonly status: number | undefined;
  /** The next attempt must fetch this path with `cache: 'reload'` (M3-D16). */
  readonly reloadOnRetry: boolean;

  constructor(
    code: ClientErrorCode,
    message: string,
    details: {
      readonly path: string;
      readonly reason: ArtifactFailureReason;
      readonly retryable: boolean;
      readonly status?: number;
      readonly cause?: unknown;
    },
  ) {
    super(
      code,
      message,
      'cause' in details
        ? { retryable: details.retryable, cause: details.cause }
        : { retryable: details.retryable },
    );
    this.path = details.path;
    this.reason = details.reason;
    this.status = details.status;
    this.reloadOnRetry = RELOAD_REASONS.has(details.reason);
  }
}

/**
 * The artifact path the next load attempt must fetch with `cache: 'reload'` because of this
 * error (M3-D16), or `undefined`. Executors collect these into the next `reloadPaths`.
 */
export function reloadPathOf(error: unknown): string | undefined {
  return error instanceof ArtifactError && error.reloadOnRetry ? error.path : undefined;
}

export interface FetchArtifactOptions {
  readonly ref: FileRef;
  /** The artifact URL, from `LoadedManifest.artifactUrl(ref)`. */
  readonly url: URL;
  /** The configured manifest origin, which the response must keep. */
  readonly origin: string;
  /** Largest declared size accepted for this file; checked before the request. */
  readonly maxBytes: number;
  /** Paths that failed verification in an earlier attempt (M3-D16). */
  readonly reloadPaths: ReadonlySet<string>;
  /** `undefined` where `crypto.subtle` is missing: integrity is then `'unavailable'`. */
  readonly sha256: Sha256Hex | undefined;
  readonly fetch: FetchLike;
  readonly signal: AbortSignal;
  /** Called after each received chunk with the cumulative byte count. */
  readonly onProgress?: (receivedBytes: number) => void;
  /** Called once the whole body is read, before it is hashed (load-phase timing). */
  readonly onBodyRead?: () => void;
}

export interface FetchedArtifact {
  /** Exactly `ref.bytes` bytes, as downloaded. */
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly integrity: 'verified' | 'unavailable';
}

export async function fetchArtifact(options: FetchArtifactOptions): Promise<FetchedArtifact> {
  const { ref, signal } = options;
  const path = ref.path;
  throwIfAborted(signal);
  if (ref.bytes > options.maxBytes) {
    throw new ArtifactError(
      'INDEX_TOO_LARGE',
      `artifact ${path} declares ${ref.bytes} bytes, above the limit of ${options.maxBytes}`,
      { path, reason: 'too-large', retryable: false },
    );
  }

  let response: Response;
  try {
    response = await options.fetch(options.url, {
      cache: options.reloadPaths.has(path) ? 'reload' : 'default',
      credentials: 'same-origin',
      redirect: 'follow',
      signal,
    });
  } catch (error) {
    throw networkFailure(error, signal, path, `the request for artifact ${path} failed`);
  }

  try {
    const finalUrl = finalResponseUrl(response, options.url);
    if (finalUrl.origin !== options.origin) {
      throw new ArtifactError(
        'INDEX_FETCH_FAILED',
        `artifact ${path} was served from ${finalUrl.origin}, not from the manifest origin ${options.origin}`,
        { path, reason: 'origin', retryable: false },
      );
    }
    if (!response.ok) {
      throw new ArtifactError(
        'INDEX_FETCH_FAILED',
        `the request for artifact ${path} returned HTTP ${response.status}`,
        { path, reason: 'http-status', status: response.status, retryable: true },
      );
    }
  } catch (error) {
    discardBody(response);
    throw error;
  }

  const bytes = await readExact(response, ref, signal, options.onProgress);
  throwIfAborted(signal);
  options.onBodyRead?.();

  if (options.sha256 === undefined) return { bytes, integrity: 'unavailable' };
  const actual = await options.sha256(bytes);
  throwIfAborted(signal);
  if (actual !== ref.sha256) {
    throw new ArtifactError(
      'INDEX_INTEGRITY_FAILED',
      `artifact ${path} does not match its SHA-256 in the manifest`,
      { path, reason: 'sha256', retryable: true },
    );
  }
  return { bytes, integrity: 'verified' };
}

/**
 * Decode an artifact's bytes as UTF-8. Builds write valid UTF-8 only, so invalid bytes mean
 * the content is not what a build produced (TD-28: `INDEX_INTEGRITY_FAILED`).
 */
export function decodeArtifactText(bytes: Uint8Array, path: string): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new ArtifactError('INDEX_INTEGRITY_FAILED', `artifact ${path} is not valid UTF-8`, {
      path,
      reason: 'encoding',
      retryable: true,
    });
  }
}

/** Stream the body into a buffer of exactly the declared size. */
async function readExact(
  response: Response,
  ref: FileRef,
  signal: AbortSignal,
  onProgress: ((receivedBytes: number) => void) | undefined,
): Promise<Uint8Array<ArrayBuffer>> {
  const declared = ref.bytes;
  const buffer = new Uint8Array(declared);
  let received = 0;
  const body = response.body;
  if (body !== null) {
    const reader = body.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (received + value.byteLength > declared) {
          throw sizeMismatch(ref, `is longer than the declared ${declared} bytes`);
        }
        buffer.set(value, received);
        received += value.byteLength;
        onProgress?.(received);
      }
    } catch (error) {
      reader.cancel().catch(ignore);
      if (error instanceof SearchClientError) throw error;
      throw networkFailure(error, signal, ref.path, `reading artifact ${ref.path} failed`);
    }
  }
  if (received !== declared) {
    throw sizeMismatch(ref, `ended after ${received} of the declared ${declared} bytes`);
  }
  return buffer;
}

function sizeMismatch(ref: FileRef, detail: string): ArtifactError {
  return new ArtifactError('INDEX_INTEGRITY_FAILED', `artifact ${ref.path} ${detail}`, {
    path: ref.path,
    reason: 'size',
    retryable: true,
  });
}

/** A failed request or body read: cancelled by the attempt's signal, or a network failure. */
function networkFailure(
  error: unknown,
  signal: AbortSignal,
  path: string,
  message: string,
): SearchClientError {
  if (signal.aborted) return aborted();
  return new ArtifactError('INDEX_FETCH_FAILED', `${message} (${describeCause(error)})`, {
    path,
    reason: 'network',
    retryable: true,
    cause: error,
  });
}

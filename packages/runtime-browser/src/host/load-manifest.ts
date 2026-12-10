/**
 * The manifest stage of loading (planning review section 7.1, stages 1-4; TD-28).
 *
 * 1. Fetch the manifest with `cache: 'no-cache'` (M3-D16), following redirects.
 * 2. Require the final URL to keep the configured origin (M3-D3) and the status to be 2xx.
 * 3. Read at most `MAX_MANIFEST_BYTES` while streaming (M3-D16).
 * 4. Decode UTF-8 and parse JSON. A body that isn't JSON is usually an HTML fallback page
 *    or a file truncated mid-deploy, so it is a retryable fetch failure.
 * 5. Validate with core's `parseManifest`. Its `YourSearchError`s propagate unchanged.
 * 6. Resolve every artifact URL (origin and directory rule).
 * 7. Check the declared sizes against `maxIndexRawBytes`, before any artifact request: the
 *    summed index files, and each document-store chunk on its own. The chunk check is not a
 *    cumulative document-store limit; it bounds the buffer a single chunk download allocates.
 *
 * No artifact is fetched here. Every failure is a `SearchClientError` or core's
 * `YourSearchError` (TD-28, M3-D2).
 */
import { parseManifest, type FileRef, type IndexManifest } from '@yoursearch/core';

import { SearchClientError } from '../errors.ts';
import { aborted, describeCause, discardBody, ignore, type FetchLike } from './http.ts';
import { assertSameOrigin, finalResponseUrl, resolveArtifactUrl } from './urls.ts';

/** Largest manifest the browser reads (M3-D16). */
export const MAX_MANIFEST_BYTES = 1024 * 1024;

export interface LoadManifestOptions {
  /** The configured manifest URL, already validated by `resolveManifestUrl`. */
  readonly manifestUrl: URL;
  /**
   * Upper bound for the summed declared size of the index files, and for the declared size
   * of each individual document-store chunk (S3 review decision).
   */
  readonly maxIndexRawBytes: number;
  readonly fetch: FetchLike;
  /** Aborts the load attempt (for example on `destroy()`). */
  readonly signal: AbortSignal;
}

export interface LoadedManifest {
  readonly manifest: IndexManifest;
  /** The URL the manifest was finally served from; artifacts resolve against it. */
  readonly url: URL;
  /** The configured manifest URL's origin, which every artifact response must keep. */
  readonly origin: string;
  /** Sum of the declared sizes of all index files (`FileRef.bytes`). */
  readonly indexBytes: number;
  /** Resolve a file reference of this manifest (already validated for every reference). */
  artifactUrl(ref: FileRef): URL;
}

export async function loadManifest(options: LoadManifestOptions): Promise<LoadedManifest> {
  const { manifestUrl, signal } = options;
  const origin = manifestUrl.origin;
  if (signal.aborted) throw aborted();

  let response: Response;
  try {
    response = await options.fetch(manifestUrl, {
      cache: 'no-cache',
      credentials: 'same-origin',
      redirect: 'follow',
      signal,
    });
  } catch (error) {
    throw requestFailure(error, signal, `the manifest request to ${manifestUrl.href} failed`);
  }

  const url = finalResponseUrl(response, manifestUrl);
  try {
    assertSameOrigin(url, origin, 'the manifest');
    if (!response.ok) {
      throw new SearchClientError(
        'INDEX_FETCH_FAILED',
        `the manifest request to ${url.href} returned HTTP ${response.status}`,
        { retryable: true },
      );
    }
  } catch (error) {
    discardBody(response);
    throw error;
  }

  const bytes = await readCapped(response, MAX_MANIFEST_BYTES, signal);
  const manifest = parseManifest(decodeJson(bytes, url));

  const artifactUrl = (ref: FileRef): URL => resolveArtifactUrl(ref.path, url, origin);
  let indexBytes = 0;
  for (const partition of manifest.partitions) {
    artifactUrl(partition.index);
    for (const chunk of partition.docStore.chunks) {
      artifactUrl(chunk);
      if (chunk.bytes > options.maxIndexRawBytes) {
        throw new SearchClientError(
          'INDEX_TOO_LARGE',
          `document-store chunk ${chunk.path} declares ${chunk.bytes} bytes, above ` +
            `maxIndexRawBytes (${options.maxIndexRawBytes}), which also limits each chunk`,
          { retryable: false },
        );
      }
    }
    indexBytes += partition.index.bytes;
  }
  if (indexBytes > options.maxIndexRawBytes) {
    throw new SearchClientError(
      'INDEX_TOO_LARGE',
      `the index declares ${indexBytes} bytes, above maxIndexRawBytes (${options.maxIndexRawBytes})`,
      { retryable: false },
    );
  }
  return { manifest, url, origin, indexBytes, artifactUrl };
}

/** Read the whole body, failing as soon as it exceeds `maxBytes`. */
async function readCapped(
  response: Response,
  maxBytes: number,
  signal: AbortSignal,
): Promise<Uint8Array> {
  const body = response.body;
  if (body === null) return new Uint8Array(0);
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        throw new SearchClientError(
          'INDEX_TOO_LARGE',
          `the manifest is larger than ${maxBytes} bytes`,
          { retryable: false },
        );
      }
      chunks.push(value);
    }
  } catch (error) {
    reader.cancel().catch(ignore);
    if (error instanceof SearchClientError) throw error;
    throw requestFailure(error, signal, 'reading the manifest failed');
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

function decodeJson(bytes: Uint8Array, url: URL): unknown {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new SearchClientError(
      'INDEX_FETCH_FAILED',
      `the manifest at ${url.href} is not valid UTF-8 text`,
      { retryable: true },
    );
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new SearchClientError(
      'INDEX_FETCH_FAILED',
      `the manifest at ${url.href} is not valid JSON. Typical causes: the host served an HTML ` +
        'fallback page for a missing file, or the file was truncated during a deploy',
      { retryable: true },
    );
  }
}

/** A failed request or body read: cancelled by the attempt's signal, or a network failure. */
function requestFailure(error: unknown, signal: AbortSignal, message: string): SearchClientError {
  if (signal.aborted) return aborted();
  return new SearchClientError('INDEX_FETCH_FAILED', `${message} (${describeCause(error)})`, {
    retryable: true,
    cause: error,
  });
}

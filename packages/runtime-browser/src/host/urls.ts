/**
 * Response and artifact URL rules of the host (TECHNICAL_DECISIONS TD-28, M3-D3).
 *
 * - Every response must come from the origin of the configured manifest URL, also after
 *   redirects. A violation is `INDEX_FETCH_FAILED` and is not retryable.
 * - Artifacts resolve against the manifest's final URL (after redirects) and must stay in
 *   its directory. `parseManifest` already allows only bare file names, so the checks here
 *   are a second line of defence.
 *
 * The manifest URL itself is validated on the main thread (url-rules.ts).
 */
import { SearchClientError } from '../errors.ts';
import { isArtifactName } from '../url-rules.ts';

/**
 * The URL a response was finally served from. Synthetic responses (a service worker's
 * `new Response()`) can have an empty `url`; they come from the page's own origin, so the
 * requested URL stands in for it.
 */
export function finalResponseUrl(response: Response, requested: URL): URL {
  return response.url === '' ? requested : new URL(response.url);
}

/** Require `url` to be on `expectedOrigin` (the configured manifest URL's origin). */
export function assertSameOrigin(url: URL, expectedOrigin: string, what: string): void {
  if (url.origin !== expectedOrigin) {
    throw new SearchClientError(
      'INDEX_FETCH_FAILED',
      `${what} was served from ${url.origin}, not from the manifest origin ${expectedOrigin}`,
      { retryable: false },
    );
  }
}

/**
 * Resolve an artifact path from the manifest against the manifest's final URL, and require
 * the result to be a file in the same directory on the expected origin.
 */
export function resolveArtifactUrl(path: string, manifestUrl: URL, expectedOrigin: string): URL {
  if (!isArtifactName(path)) {
    throw new SearchClientError(
      'INDEX_FETCH_FAILED',
      `artifact path ${JSON.stringify(path)} is not a bare file name`,
      { retryable: false },
    );
  }
  const url = new URL(path, manifestUrl);
  assertSameOrigin(url, expectedOrigin, `artifact ${path}`);
  if (new URL('.', url).href !== new URL('.', manifestUrl).href) {
    throw new SearchClientError(
      'INDEX_FETCH_FAILED',
      `artifact ${path} does not resolve next to the manifest`,
      { retryable: false },
    );
  }
  return url;
}

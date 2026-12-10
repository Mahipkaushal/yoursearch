/**
 * URL rules for loading artifacts (TECHNICAL_DECISIONS TD-28, M3-D3).
 *
 * - The configured manifest URL must be an absolute or base-relative http(s) URL without
 *   credentials. Anything else is a programming error: `TypeError`, not a client state.
 * - Every response must come from the origin of the configured manifest URL, also after
 *   redirects. A violation is `INDEX_FETCH_FAILED` and is not retryable.
 * - Artifacts resolve against the manifest's final URL (after redirects) and must stay in
 *   its directory. `parseManifest` already allows only bare file names, so the checks here
 *   are a second line of defence.
 */
import { SearchClientError } from '../errors.ts';

const ALLOWED_PROTOCOLS: ReadonlySet<string> = new Set(['http:', 'https:']);

/** The same rule `parseManifest` applies to file references: a bare file name. */
const ARTIFACT_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,200}$/;

/**
 * Whether `value` is a bare artifact file name: the rule `parseManifest` applies, without
 * `..`. It rules out absolute URLs, separators, traversal, queries, fragments, and percent
 * encoding. Used for paths received from a Worker (reload paths), which are compared
 * against manifest paths and never used to build a URL.
 */
export function isArtifactName(value: unknown): value is string {
  return typeof value === 'string' && ARTIFACT_NAME.test(value) && !value.includes('..');
}

/**
 * Resolve and validate the configured manifest URL. `base` is the page's base URL
 * (`document.baseURI`) on the main thread. A Worker resolves relative URLs against its own
 * script URL, so the manifest URL is always resolved here, before it reaches a Worker.
 */
export function resolveManifestUrl(input: string | URL, base: string | undefined): URL {
  let url: URL;
  try {
    url = new URL(input, base);
  } catch {
    throw new TypeError('manifestUrl is not a valid absolute or base-relative URL');
  }
  if (!ALLOWED_PROTOCOLS.has(url.protocol)) {
    throw new TypeError(`manifestUrl must use http: or https:, not ${url.protocol}`);
  }
  if (url.username !== '' || url.password !== '') {
    throw new TypeError('manifestUrl must not contain credentials');
  }
  url.hash = '';
  return url;
}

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

/**
 * URL and path rules the client applies on the main thread (TECHNICAL_DECISIONS TD-28,
 * M3-D3, and the reload-path clarification approved during implementation).
 *
 * - The configured manifest URL must be an absolute or base-relative http(s) URL without
 *   credentials. Anything else is a programming error: `TypeError`, not a client state.
 * - An artifact path is a bare file name (`isArtifactName`). The host applies the same rule
 *   when it resolves artifact URLs (host/urls.ts); the main thread applies it to reload paths
 *   received from a Worker.
 *
 * Kept apart from host/urls.ts so that the client entry, which loads before any executor,
 * does not carry the host's response and artifact URL checks.
 */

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

/**
 * Link targets from the index, re-checked before they are used (SECURITY_AND_PERFORMANCE
 * section 2.6; M4 planning review section 5.13). URLs are validated at build time
 * (CONTENT_MODEL section 4.2); this is defense in depth against tampered artifacts.
 *
 * The check uses the WHATWG URL parser, the one browsers use for `href`. It strips tabs and
 * newlines and leading and trailing control characters exactly as a browser does, so a
 * target such as "java\nscript:..." is recognized as the javascript: URL a browser would
 * follow. No DOM global is used, so this also runs on the server and in Workers.
 */
import type { SearchResult } from '@yoursearch/core';

/** Base for resolving relative URLs. Only the resulting protocol and credentials are read. */
const PLACEHOLDER_BASE = 'https://placeholder.invalid/';

const ALLOWED_PROTOCOLS: ReadonlySet<string> = new Set(['http:', 'https:']);

/**
 * `url` itself if it is an http(s) URL or a relative URL without credentials, otherwise
 * `undefined`. An empty or whitespace-only string is `undefined`: it is not a link target.
 * A protocol-relative URL (`//host/path`) resolves to https and is allowed.
 */
export function safeHref(url: string): string | undefined {
  if (typeof url !== 'string' || url.trim() === '') return undefined;
  let parsed: URL;
  try {
    parsed = new URL(url, PLACEHOLDER_BASE);
  } catch {
    return undefined;
  }
  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) return undefined;
  if (parsed.username !== '' || parsed.password !== '') return undefined;
  return url;
}

/** The link target of a result: its best heading's URL, else the document URL, if safe. */
export function resultHref(result: SearchResult): string | undefined {
  return safeHref(result.bestHeading?.url ?? result.document.url);
}

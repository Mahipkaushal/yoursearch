import { hasControlOrSpace } from './chars.ts';

export type UrlCheck =
  { readonly ok: true; readonly url: string } | { readonly ok: false; readonly message: string };

const PLACEHOLDER_ORIGIN = 'https://placeholder.invalid';

/**
 * Validate and normalize a document URL (CONTENT_MODEL 4.2). Allowed: root-relative paths
 * (`/docs/intro`) and absolute `https:` URLs (`http:` only with `allowHttp`). Rejected:
 * other schemes (`javascript:`, `data:`, `file:`, ...), protocol-relative `//host`,
 * backslashes, userinfo, whitespace, and control characters. Fragments are removed.
 */
export function checkUrl(input: string, allowHttp: boolean): UrlCheck {
  const value = input.trim();
  if (value === '') return { ok: false, message: 'url is empty' };
  if (hasControlOrSpace(value))
    return { ok: false, message: 'url contains whitespace or control characters' };
  if (value.includes('\\')) return { ok: false, message: 'url contains a backslash' };
  const withoutFragment = value.replace(/#.*$/s, '');
  if (withoutFragment.startsWith('/')) {
    if (withoutFragment.startsWith('//'))
      return { ok: false, message: 'protocol-relative urls (//host) are not allowed' };
    try {
      new URL(withoutFragment, PLACEHOLDER_ORIGIN);
    } catch {
      return { ok: false, message: `invalid url ${JSON.stringify(input)}` };
    }
    return { ok: true, url: withoutFragment };
  }
  let url: URL;
  try {
    url = new URL(withoutFragment);
  } catch {
    return {
      ok: false,
      message: `url ${JSON.stringify(input)} must be root-relative (/path) or absolute https:`,
    };
  }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && allowHttp)) {
    return {
      ok: false,
      message: `url scheme ${url.protocol} is not allowed${url.protocol === 'http:' ? ' (set site.allowHttp)' : ''}`,
    };
  }
  if (url.username !== '' || url.password !== '')
    return { ok: false, message: 'url must not contain credentials' };
  url.hash = '';
  return { ok: true, url: url.href };
}

/**
 * Canonical form for duplicate detection (CONTENT_MODEL 4.9): lowercase scheme and host,
 * default port and fragment removed, trailing slash removed (except the root), query
 * parameters sorted, `utm_*` parameters removed. Root-relative URLs are resolved against
 * `baseUrl` when set, so `/docs/a` and `https://site/docs/a` compare equal.
 */
export function canonicalUrl(url: string, baseUrl: string | undefined): string {
  // A root-relative path is relative to the host root, whatever path baseUrl has.
  const parsed = new URL(url, baseUrl ?? PLACEHOLDER_ORIGIN);
  const params = [...parsed.searchParams.entries()]
    .filter(([key]) => !key.toLowerCase().startsWith('utm_'))
    .sort(([a, x], [b, y]) => (a < b ? -1 : a > b ? 1 : x < y ? -1 : x > y ? 1 : 0));
  const query = new URLSearchParams(params).toString();
  const path = parsed.pathname.length > 1 ? parsed.pathname.replace(/\/+$/, '') : parsed.pathname;
  return `${parsed.protocol}//${parsed.host}${path}${query === '' ? '' : `?${query}`}`;
}

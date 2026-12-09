import { z } from 'zod';

export const urlMappingSchema = z.strictObject({
  /** Prefix for generated URLs, e.g. `/docs`. */
  base: z.string().optional(),
  /** Template with `{path}`, `{slug}`, `{dir}`, `{name}`, e.g. `/blog/{slug}`. */
  pattern: z.string().optional(),
  trailingSlash: z.enum(['never', 'always', 'preserve']).optional(),
  /** `'strip'` maps `guide/index.md` to `/guide`; `'keep'` to `/guide/index`. */
  index: z.enum(['strip', 'keep']).optional(),
});

export type UrlMapping = z.infer<typeof urlMappingSchema>;

const encodeSegments = (value: string): string =>
  value
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');

/**
 * Map a natural key to a document URL. Template values are URL-encoded per path segment.
 * `slug` (from frontmatter) replaces `{slug}`, or the last path segment when the pattern
 * has no `{slug}`.
 */
export function mapUrl(key: string, mapping: UrlMapping, slug?: string): string {
  const segments = key.split('/');
  const name = segments.at(-1) ?? '';
  const isIndex = name === 'index' && (mapping.index ?? 'strip') === 'strip';
  const pathSegments = isIndex ? segments.slice(0, -1) : segments;
  const dir = segments.slice(0, -1).join('/');
  const values = {
    path: pathSegments.join('/'),
    dir,
    name: isIndex ? (pathSegments.at(-1) ?? '') : name,
    slug: slug ?? (isIndex ? (pathSegments.at(-1) ?? '') : name),
  };
  let url: string;
  if (mapping.pattern !== undefined) {
    url = mapping.pattern.replace(/\{(path|slug|dir|name)\}/g, (_, k: keyof typeof values) =>
      encodeSegments(values[k]),
    );
    if (mapping.base !== undefined) url = `${mapping.base}/${url}`;
  } else {
    const path = slug === undefined ? values.path : [...pathSegments.slice(0, -1), slug].join('/');
    url = `${mapping.base ?? ''}/${encodeSegments(path)}`;
  }
  return applyTrailingSlash(collapseSlashes(url), mapping.trailingSlash ?? 'never');
}

function collapseSlashes(url: string): string {
  const collapsed = url.replace(/\/{2,}/g, '/');
  return collapsed.startsWith('/') ? collapsed : `/${collapsed}`;
}

function applyTrailingSlash(url: string, mode: 'never' | 'always' | 'preserve'): string {
  if (url === '/' || mode === 'preserve') return url;
  if (mode === 'never') return url.replace(/\/+$/, '') || '/';
  return url.endsWith('/') ? url : `${url}/`;
}

/**
 * The path the site is served below (Vite's `base`): `/`, or `/yoursearch/` on GitHub Pages
 * (scripts/site-base.ts). Routes, page data, and the search index never contain it, so the
 * same content works at any address. Only what the browser gets as a URL has it.
 */
const BASE = import.meta.env.BASE_URL;

/** A path of this site (`/docs/x#y`) as a URL for the browser. Other URLs stay as they are. */
export function withBase(href: string, base: string = BASE): string {
  return href.startsWith('/') ? `${base}${href.slice(1)}` : href;
}

/** The path of this site that a URL path names, or undefined for a path outside the site. */
export function withoutBase(pathname: string, base: string = BASE): string | undefined {
  if (pathname.startsWith(base)) return `/${pathname.slice(base.length)}`;
  return `${pathname}/` === base ? '/' : undefined;
}

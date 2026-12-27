/**
 * A History API router without dependencies (M4 planning review section 9.2, M4-D21): the
 * current location as React state, navigation, and interception of clicks on links to
 * pages of this site. Heading anchors stay real `#fragments`, so hash routing is not an
 * option. Every page also has its own HTML file (route shells), so deep links work on any
 * static host.
 */
import { useSyncExternalStore } from 'react';

import { withoutBase } from './base.ts';

export interface SiteLocation {
  /** The route: the path below the site's base, without a trailing slash (except `/`). */
  readonly path: string;
  /** The decoded fragment without `#`, or ''. */
  readonly hash: string;
  /** 0 for the page the browser loaded; incremented by every navigation since. */
  readonly key: number;
}

/** The route of a URL path of this site, or undefined for a path outside the site. */
export function routeOf(pathname: string): string | undefined {
  return withoutBase(pathname)?.replace(/(?!^)\/+$/, '');
}

function decodeHash(hash: string): string {
  try {
    return decodeURIComponent(hash.replace(/^#/, ''));
  } catch {
    return '';
  }
}

const read = (key: number): SiteLocation => ({
  // The host serves this page only below the base; anything else has no page.
  path: routeOf(location.pathname) ?? location.pathname,
  hash: decodeHash(location.hash),
  key,
});

let snapshot = read(0);
const listeners = new Set<() => void>();
const update = (): void => {
  snapshot = read(snapshot.key + 1);
  for (const listener of listeners) listener();
};

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) window.addEventListener('popstate', update);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener('popstate', update);
  };
}

/** The current location; re-renders on every navigation, including back and forward. */
export function useSiteLocation(): SiteLocation {
  return useSyncExternalStore(subscribe, () => snapshot);
}

/** Go to a URL of this site without reloading the page. */
export function navigate(href: string): void {
  history.pushState(null, '', new URL(href, location.href));
  update();
}

/**
 * Handle primary-button clicks without modifier keys on links to pages of this site
 * (`isPage` decides, by route). Other links keep the browser's behaviour.
 */
export function interceptLinks(isPage: (path: string) => boolean): () => void {
  const onClick = (event: MouseEvent): void => {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
    if (
      !(link instanceof HTMLAnchorElement) ||
      link.target !== '' ||
      link.hasAttribute('download')
    ) {
      return;
    }
    const route = link.origin === location.origin ? routeOf(link.pathname) : undefined;
    if (route === undefined || !isPage(route)) return;
    event.preventDefault();
    navigate(link.href);
  };
  document.addEventListener('click', onClick);
  return () => {
    document.removeEventListener('click', onClick);
  };
}

/**
 * Loading a page's data, and pages prepared ahead of a navigation (manual check M-4).
 *
 * A search selection loads the destination's data while the dialog is still open, then
 * navigates. DocPage takes the prepared result on its first render, so the page, the
 * dialog's close, and the focus on the destination heading happen in one step, with no
 * stop on the Search button and no loading state in between. A prepared result is used
 * once; later visits load the page as usual.
 */
import { withBase } from './base.ts';
import { pageDataPath, type PageData } from './page-data.ts';

export type Loaded =
  | { readonly state: 'loading' }
  | { readonly state: 'ready'; readonly page: PageData }
  | { readonly state: 'error' };

/** The page's data, or an error for an HTTP error or a network failure. */
export async function fetchPageData(route: string, signal: AbortSignal): Promise<PageData> {
  const response = await fetch(withBase(pageDataPath(route)), { signal });
  if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
  return (await response.json()) as PageData;
}

const prepared = new Map<string, Loaded>();

/**
 * Load a page for a navigation that follows. Resolves when the page is ready or has failed
 * (a failure is prepared too: the page then shows its error at once). Rejects only when
 * aborted, and then prepares nothing.
 */
export async function preparePage(route: string, signal: AbortSignal): Promise<void> {
  let result: Loaded;
  try {
    result = { state: 'ready', page: await fetchPageData(route, signal) };
  } catch (error) {
    if (signal.aborted) throw error;
    result = { state: 'error' };
  }
  signal.throwIfAborted();
  prepared.set(route, result);
}

/** The prepared result for a route, if any; it stays until `takePrepared`. */
export function peekPrepared(route: string): Loaded | undefined {
  return prepared.get(route);
}

/** Remove the prepared result for a route, once used. */
export function takePrepared(route: string): void {
  prepared.delete(route);
}

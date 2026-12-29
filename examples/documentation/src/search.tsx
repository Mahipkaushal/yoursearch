/**
 * The site's search (M4 planning review section 9.6): a SearchDialog in the header, with
 * filters by type and package, a custom result layout, and selection through the site's
 * router. Only public APIs: `@yoursearch/runtime-browser` for the client, and
 * `@yoursearch/ui/react` (with types from `@yoursearch/ui/controller`) for the interface.
 *
 * - The client is created once by `useSearchClient` (in App) with the default
 *   `preload: 'none'`. The dialog's trigger starts loading on focus or hover, before the
 *   dialog opens.
 * - A chosen result opens its page through the router: no reload, and the page then moves
 *   focus to the result's heading (DocPage). Ctrl or Cmd opens it in a new tab instead.
 * - The navigation waits for the page (manual check M-4): the dialog stays open while the
 *   destination's data loads, then closes in the same step that shows the page and focuses
 *   its heading. Focus never stops on the Search button on the way, and a screen reader is
 *   not left reading the old result while the page changes underneath. If the page fails to
 *   load, the site still navigates and shows the error, focused. Escape or Close while it
 *   loads cancels the navigation.
 * - Each option is named by its title; the type, package, heading, and snippet are the
 *   result's details, which describe it (manual check M-3).
 */
import { useCallback, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { flushSync } from 'react-dom';

import {
  createSearchClient,
  type ClientState,
  type SearchClient,
} from '@yoursearch/runtime-browser';
import type { SearchSelection } from '@yoursearch/ui/controller';
import {
  Highlight,
  SearchBox,
  SearchDialog,
  SearchFilters,
  SearchProvider,
  SearchResults,
  type SearchFiltersProps,
  type SearchResultsProps,
} from '@yoursearch/ui/react';

import { withBase } from './base.ts';
import { preparePage } from './page-loading.ts';
import { navigate, routeOf } from './router.ts';

/** The index that `yoursearch build` wrote to public/search/ (served at /search/). */
export function createSiteClient(): SearchClient {
  return createSearchClient({ manifestUrl: `${import.meta.env.BASE_URL}search/manifest.json` });
}

const IDLE: ClientState = { status: 'idle' };
const ignore = (): (() => void) => () => undefined;

/** The client's state, re-rendered on every change (idle while there is no client). */
export function useClientState(client: SearchClient | null): ClientState {
  const subscribe = useCallback(
    (listener: () => void) => (client === null ? ignore() : client.subscribe(listener)),
    [client],
  );
  return useSyncExternalStore(subscribe, () => client?.state ?? IDLE);
}

/** The `type` of each source in yoursearch.config.json, as readers see it. */
const TYPE_LABELS: Readonly<Record<string, string>> = {
  guide: 'Guide',
  about: 'About this site',
  doc: 'Design document',
  package: 'Package',
  reference: 'Error code',
};

const typeLabel = (type: string): string => TYPE_LABELS[type] ?? type;

type Render = NonNullable<SearchResultsProps['renderResult']>;

/**
 * A result: the title names the option; the details describe it (the type as a badge, the
 * package of an error code, the best heading, and the snippet). The badges stay on the
 * title's line (src/theme.css). Module scope, so it stays the same function and options
 * re-render only when they change. Nothing in it is interactive (M4-D9).
 */
const renderResult: Render = (result) => {
  const { document } = result;
  const pkg = document.metadata?.package;
  return {
    title: (
      <Highlight
        className="ys-result-title"
        text={document.title}
        ranges={result.titleHighlights}
      />
    ),
    details: (
      <>
        <span className="result-badges">
          <span className="result-type">{typeLabel(document.type)}</span>
          {typeof pkg === 'string' ? (
            <>
              {' '}
              <span className="result-package">{pkg}</span>
            </>
          ) : null}
        </span>
        {result.bestHeading === undefined ? null : (
          <span className="ys-result-heading">{result.bestHeading.text}</span>
        )}
        {result.snippet.text === '' ? null : (
          <Highlight
            className="ys-result-snippet"
            text={result.snippet.text}
            ranges={result.snippet.highlights}
          />
        )}
      </>
    ),
  };
};

const FILTERS = [
  { field: 'type', label: 'Type', formatValue: typeLabel },
  { field: 'metadata.package', label: 'Package' },
] as const satisfies SearchFiltersProps['fields'];

export interface SiteSearchProps {
  readonly client: SearchClient | null;
  /** Whether a route is a page of this site, which the router can show. */
  readonly isPage: (path: string) => boolean;
}

/**
 * Close the dialog and show the destination in one step: the page renders (prepared, so
 * without a loading state), and DocPage focuses its heading. The trigger is inert while
 * the dialog closes, so the browser does not return focus to it first; if the page moves
 * focus nowhere, SearchDialog returns it to the trigger on the dialog's close event.
 */
function closeAndNavigate(href: string, close: () => void): void {
  const triggers = [...document.querySelectorAll<HTMLElement>('.ys-dialog-trigger')];
  for (const trigger of triggers) trigger.inert = true;
  try {
    flushSync(close);
    // In WebKit (27.2), focus() on the new page right after the modal dialog closes fails
    // without an error until the next style update: force that update first.
    document.documentElement.getBoundingClientRect();
    flushSync(() => {
      navigate(href);
    });
  } finally {
    for (const trigger of triggers) trigger.inert = false;
  }
}

/** The search dialog of the header. */
export function SiteSearch({ client, isPage }: SiteSearchProps): ReactNode {
  const [open, setOpen] = useState(false);
  /** The navigation being prepared, cancelled by a new selection or by closing the dialog. */
  const pending = useRef<AbortController | null>(null);
  /**
   * Set by a selection until the end of its task: the dialog's close request in the same call
   * is then the selection's, and is not acted on.
   *
   * Contract relied on: for a selection without Ctrl or Cmd, SearchDialog asks to close
   * (onOpenChange(false)) in the same synchronous call as onSelect; the ui package calls it
   * just before onSelect. The DOC-3 selection tests fail if that changes. The flag clears
   * itself before the task ends, whatever happens next (Escape, Close, a cancelled or failed
   * navigation), so it can never stay set.
   */
  const selecting = useRef(false);

  const onOpenChange = (next: boolean): void => {
    if (next) {
      setOpen(true);
      return;
    }
    // SearchDialog asks to close in the same call as onSelect (today, just before it). Decide
    // after both: a selection keeps the dialog open until its page is ready; Escape, Close,
    // and the backdrop close it (and cancel a navigation that is still loading).
    queueMicrotask(() => {
      if (selecting.current) return;
      pending.current?.abort();
      pending.current = null;
      setOpen(false);
    });
  };

  const onSelect = (selection: SearchSelection): void => {
    if (selection.href === undefined) return;
    const { modifiers } = selection;
    // The index holds routes: the site's base is added here, like for every other link.
    const href = withBase(selection.href);
    if (modifiers.ctrlKey || modifiers.metaKey) {
      // Inside the keydown or click handler, so this counts as a user activation.
      window.open(href, '_blank', 'noopener');
      return;
    }
    const url = new URL(href, location.href);
    const route = url.origin === location.origin ? routeOf(url.pathname) : undefined;
    if (route === undefined || !isPage(route)) {
      location.assign(url.href);
      return;
    }
    selecting.current = true;
    // Cleared two microtasks later, still in this task: after onOpenChange's check whichever
    // of the two calls came first, and before any later event. A later Escape or Close is
    // never taken for the selection's close request, and the flag never stays set. (Not a
    // timer: Chromium runs input events before timers, so a quick Escape would be swallowed.)
    queueMicrotask(() => {
      queueMicrotask(() => {
        selecting.current = false;
      });
    });
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    // The home page has no data, and the current page is already shown.
    const ready =
      route === '/' || route === routeOf(location.pathname)
        ? Promise.resolve()
        : preparePage(route, controller.signal);
    ready
      .then(() => {
        if (controller.signal.aborted) return;
        pending.current = null;
        closeAndNavigate(url.href, () => {
          setOpen(false);
        });
      })
      .catch(() => {
        // Aborted: the dialog was closed or another result chosen.
      });
  };

  return (
    <SearchProvider client={client} facets onSelect={onSelect}>
      <SearchDialog open={open} onOpenChange={onOpenChange}>
        <SearchBox />
        <SearchFilters fields={FILTERS} />
        <SearchResults renderResult={renderResult} />
      </SearchDialog>
    </SearchProvider>
  );
}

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
 */
import { useCallback, useSyncExternalStore, type ReactNode } from 'react';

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

import { navigate, normalizePath } from './router.ts';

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
  doc: 'Design document',
  package: 'Package',
  reference: 'Error code',
};

const typeLabel = (type: string): string => TYPE_LABELS[type] ?? type;

type Result = Parameters<NonNullable<SearchResultsProps['renderResult']>>[0];

/**
 * The option content: the title with the result's type as a badge, the package of an error
 * code, the best heading, and the snippet. Module scope, so it stays the same function and
 * options re-render only when they change. Nothing in it is interactive (M4-D9).
 */
function renderResult(result: Result): ReactNode {
  const { document } = result;
  const pkg = document.metadata?.package;
  return (
    <>
      <span className="result-line">
        <Highlight
          className="ys-result-title"
          text={document.title}
          ranges={result.titleHighlights}
        />
        <span className="result-type">{typeLabel(document.type)}</span>
        {typeof pkg === 'string' ? <span className="result-package">{pkg}</span> : null}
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
  );
}

const FILTERS = [
  { field: 'type', label: 'Type', formatValue: typeLabel },
  { field: 'metadata.package', label: 'Package' },
] as const satisfies SearchFiltersProps['fields'];

export interface SiteSearchProps {
  readonly client: SearchClient | null;
  /** Whether a path (normalized) is a page of this site, which the router can show. */
  readonly isPage: (path: string) => boolean;
}

/** The search dialog of the header. */
export function SiteSearch({ client, isPage }: SiteSearchProps): ReactNode {
  const onSelect = ({ href, modifiers }: SearchSelection): void => {
    if (href === undefined) return;
    if (modifiers.ctrlKey || modifiers.metaKey) {
      // Inside the keydown or click handler, so this counts as a user activation.
      window.open(href, '_blank', 'noopener');
      return;
    }
    const url = new URL(href, location.href);
    if (url.origin === location.origin && isPage(normalizePath(url.pathname))) navigate(url.href);
    else location.assign(url.href);
  };
  return (
    <SearchProvider client={client} facets onSelect={onSelect}>
      <SearchDialog>
        <SearchBox />
        <SearchFilters fields={FILTERS} />
        <SearchResults renderResult={renderResult} />
      </SearchDialog>
    </SearchProvider>
  );
}

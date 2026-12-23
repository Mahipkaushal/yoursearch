/**
 * A consumer of @yoursearch/ui, type-checked against the built declarations (B-4, M4 planning
 * review section 11.6): the package is imported by name, so its `exports` map leads to
 * dist/*.d.ts. Checked by test/built-artifacts.test.ts with `moduleResolution` bundler and
 * nodenext, `exactOptionalPropertyTypes`, and without `skipLibCheck`. Never run.
 */
import type { ReactNode } from 'react';

import { createSearchClient } from '@yoursearch/runtime-browser';
import {
  createSearchController,
  resultHref,
  safeHref,
  splitHighlights,
  type SearchControllerState,
  type SearchSelection,
} from '@yoursearch/ui/controller';
import {
  Highlight,
  SearchBox,
  SearchDialog,
  SearchFilters,
  SearchProvider,
  SearchResults,
  useSearchClient,
  useSearchController,
  useSearchState,
  type SearchMessages,
  type SearchResultsProps,
} from '@yoursearch/ui/react';

const messages: Partial<SearchMessages> = {
  placeholder: 'Search the docs',
  results: (total, query) => `${String(total)} results for ${query}`,
};

const renderResult: NonNullable<SearchResultsProps['renderResult']> = (result, { active }) => ({
  title: (
    <span data-active={active}>
      <Highlight text={result.document.title} ranges={result.titleHighlights} />
    </span>
  ),
  details: result.snippet.text,
});

function onSelect(selection: SearchSelection): void {
  if (selection.href !== undefined && !selection.modifiers.ctrlKey) location.assign(selection.href);
}

function Count(): ReactNode {
  const total = useSearchState((state: SearchControllerState) => state.total);
  const controller = useSearchController();
  return (
    <button
      type="button"
      onClick={() => {
        controller.setQuery('worker');
      }}
    >
      {total ?? 0}
    </button>
  );
}

export function Site(): ReactNode {
  const client = useSearchClient(() =>
    createSearchClient({ manifestUrl: '/search/manifest.json' }),
  );
  return (
    <>
      <SearchProvider client={client} facets pageSize={10} messages={messages} onSelect={onSelect}>
        <SearchDialog filters={[{ field: 'type', label: 'Type' }]} shortcut="mod+k" />
      </SearchProvider>
      <SearchProvider client={client} initialQuery="worker" initialFilters={{ type: ['doc'] }}>
        <SearchBox className="inline" autoFocus />
        <SearchResults renderResult={renderResult} />
        <SearchFilters fields={[{ field: 'tags', label: 'Tags', formatValue: (v) => `#${v}` }]} />
        <Count />
      </SearchProvider>
    </>
  );
}

// The controller on its own, as a non-React binding would use it.
const controller = createSearchController({ debounceMs: 120, onSelect });
const unsubscribe = controller.subscribe(() => {
  const { results, activeIndex } = controller.getState();
  const active = results[activeIndex];
  if (active !== undefined) {
    const href: string | undefined = resultHref(active);
    if (href !== undefined) history.pushState(null, '', href);
  }
});
unsubscribe();
controller.dispose();
const segments = splitHighlights('worker', [[0, 3]]);
export const checks = [segments.length, safeHref('/docs') ?? ''];

// The declarations are strict: each of these must stay an error. A directive without an
// error fails the check, so loose `any` types would be caught.
export const rejected = (
  <SearchProvider client={null}>
    {/* @ts-expect-error exactOptionalPropertyTypes: undefined is not a className. */}
    <SearchBox className={undefined} />
    {/* @ts-expect-error renderResult must be a function. */}
    <SearchResults renderResult="title" />
    {/* @ts-expect-error fields is required. */}
    <SearchFilters />
    {/* @ts-expect-error shortcut is 'mod+k' or false. */}
    <SearchDialog shortcut="ctrl+k" />
  </SearchProvider>
);
// @ts-expect-error pageSize is a number.
createSearchController({ pageSize: '10' });

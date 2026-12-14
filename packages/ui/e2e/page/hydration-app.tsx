/**
 * The tree for the hydration test (S-3). The fixture renders it to a string in Node at
 * bundle time (e2e/page/ssr.tsx), and the harness hydrates that markup with the same tree.
 * It must not touch browser globals at module scope.
 */
import type { ReactNode } from 'react';

import type { SearchClientLike } from '../../dist/controller/index.js';
import {
  SearchBox,
  SearchDialog,
  SearchFilters,
  SearchProvider,
  SearchResults,
  useSearchClient,
} from '../../dist/react/index.js';

export type ClientFactory = () => SearchClientLike & { destroy(): void };

export const FILTER_FIELDS = [
  { field: 'type', label: 'Type' },
  { field: 'tags', label: 'Tags' },
] as const;

function Inline({ factory }: { readonly factory: ClientFactory }): ReactNode {
  const client = useSearchClient(factory);
  return (
    <SearchProvider client={client} initialQuery="worker" facets pageSize={10}>
      <SearchBox />
      <SearchResults />
      <SearchFilters fields={FILTER_FIELDS} />
    </SearchProvider>
  );
}

function Dialog({ factory }: { readonly factory: ClientFactory }): ReactNode {
  const client = useSearchClient(factory);
  return (
    <SearchProvider client={client} facets pageSize={10}>
      <SearchDialog filters={FILTER_FIELDS} />
    </SearchProvider>
  );
}

/** An inline search with an initial query, and a dialog search, each with its own client. */
export function HydrationApp({ factory }: { readonly factory: ClientFactory }): ReactNode {
  return (
    <main>
      <section data-testid="inline">
        <Inline factory={factory} />
      </section>
      <section data-testid="dialog">
        <Dialog factory={factory} />
      </section>
    </main>
  );
}

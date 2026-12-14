/**
 * The words the React components use (M4 planning review section 6.3): the one
 * internationalization hook. `SearchProvider` merges its `messages` prop over the defaults.
 *
 * The defaults are plain English and format numbers with `String`, not a locale API, so the
 * server and the browser render the same text (no hydration mismatch).
 */
import type { SearchUiError } from '../controller/index.ts';

export interface SearchMessages {
  /** Accessible name of the search input. */
  readonly inputLabel: string;
  readonly placeholder: string;
  /** Accessible name of the results listbox. */
  readonly resultsLabel: string;
  readonly dialogTitle: string;
  /** Text of the button that opens the search dialog. */
  readonly trigger: string;
  /** Accessible name of the button that clears the query. */
  readonly clear: string;
  /** Text of the button that clears every selected filter. */
  readonly clearFilters: string;
  /** Accessible name of the button that closes the dialog. */
  readonly close: string;
  readonly retry: string;
  readonly loadMore: string;
  /** Announced while a search waits for the index to load. */
  readonly loading: string;
  /** Announced when results are shown. `relaxed`: no result had every word, so some match only some. */
  readonly results: (total: number, query: string, relaxed: boolean) => string;
  readonly noResults: (query: string) => string;
  readonly error: (error: SearchUiError) => string;
}

const plural = (total: number): string => `${String(total)} result${total === 1 ? '' : 's'}`;

export const DEFAULT_MESSAGES: SearchMessages = Object.freeze({
  inputLabel: 'Search',
  placeholder: 'Search the documentation',
  resultsLabel: 'Search results',
  dialogTitle: 'Search',
  trigger: 'Search',
  clear: 'Clear search',
  clearFilters: 'Clear filters',
  close: 'Close',
  retry: 'Try again',
  loadMore: 'Load more results',
  loading: 'Loading search',
  results: (total: number, query: string, relaxed: boolean) =>
    relaxed
      ? `${plural(total)} with some of the words in "${query}"`
      : `${plural(total)} for "${query}"`,
  noResults: (query: string) => `No results for "${query}"`,
  error: (error: SearchUiError) =>
    error.scope === 'index'
      ? 'Search is not available right now.'
      : 'This search could not be completed.',
});

/** The message names, in a fixed order (the dependency list of the merged messages). */
export const MESSAGE_KEYS = Object.freeze(Object.keys(DEFAULT_MESSAGES)) as ReadonlyArray<
  keyof SearchMessages
>;

/** The defaults with every defined override applied. */
export function resolveMessages(overrides: Partial<SearchMessages> | undefined): SearchMessages {
  if (overrides === undefined) return DEFAULT_MESSAGES;
  const merged: Record<string, unknown> = { ...DEFAULT_MESSAGES };
  for (const key of MESSAGE_KEYS) {
    const value = overrides[key];
    if (value !== undefined) merged[key] = value;
  }
  return Object.freeze(merged) as unknown as SearchMessages;
}

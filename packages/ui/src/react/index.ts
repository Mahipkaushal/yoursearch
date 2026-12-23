// @yoursearch/ui/react public API. Everything not exported here is internal.
//
// React bindings over the framework-free controller (TECHNICAL_DECISIONS TD-29). They need
// React 18.3 or 19 (an optional peer dependency) and never import react-dom. Step S4 added
// the provider, the hooks, and Highlight; step S5 the components. No stub exports
// (ARCHITECTURE section 2.3).

export { Highlight } from './highlight.tsx';
export type { HighlightProps } from './highlight.tsx';
export { useSearchClient, useSearchController, useSearchState } from './hooks.ts';
export type { SearchMessages } from './messages.ts';
export { SearchProvider } from './provider.tsx';
export type { SearchProviderProps } from './provider.tsx';
export { SearchBox } from './search-box.tsx';
export type { SearchBoxProps } from './search-box.tsx';
export { SearchDialog } from './search-dialog.tsx';
export type { SearchDialogProps } from './search-dialog.tsx';
export { SearchFilters } from './search-filters.tsx';
export type { SearchFiltersProps } from './search-filters.tsx';
export { SearchResults } from './search-results.tsx';
export type { ResultContent, SearchResultsProps } from './search-results.tsx';

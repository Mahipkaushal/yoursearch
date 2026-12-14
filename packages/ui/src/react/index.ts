// @yoursearch/ui/react public API. Everything not exported here is internal.
//
// React bindings over the framework-free controller (TECHNICAL_DECISIONS TD-29). They need
// React 18.3 or 19 (an optional peer dependency) and never import react-dom. Step S4 adds
// the provider, the hooks, and Highlight; the components follow in step S5. No stub
// exports (ARCHITECTURE section 2.3).

export { Highlight } from './highlight.tsx';
export type { HighlightProps } from './highlight.tsx';
export { useSearchClient, useSearchController, useSearchState } from './hooks.ts';
export type { SearchMessages } from './messages.ts';
export { SearchProvider } from './provider.tsx';
export type { SearchProviderProps } from './provider.tsx';

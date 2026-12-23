// @yoursearch/ui/controller public API. Everything not exported here is internal.
//
// Built step by step in M4 (TECHNICAL_DECISIONS TD-29). Step S1 added the framework-free
// rendering utilities, step S2 the controller's core (state, lifecycle, query scheduling,
// errors, and retry), and step S3 the interaction model: filters and facets, pagination,
// the combobox and keyboard model with its ARIA attributes, selection, and announcements.
// No stub exports (ARCHITECTURE section 2.3).

export { createSearchController } from './controller.ts';
export type {
  SearchAnnouncement,
  SearchClientLike,
  SearchController,
  SearchControllerIds,
  SearchControllerOptions,
  SearchControllerState,
  SearchFacets,
  SearchKeyInput,
  SearchSelection,
  SearchStatus,
  SearchUiError,
  SelectionModifiers,
} from './controller.ts';
export type { SearchErrorCode } from './errors.ts';
export { splitHighlights } from './highlight.ts';
export type { HighlightSegment } from './highlight.ts';
export { resultHref, safeHref } from './href.ts';

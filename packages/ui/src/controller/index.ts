// @yoursearch/ui/controller public API. Everything not exported here is internal.
//
// Built step by step in M4 (TECHNICAL_DECISIONS TD-29). Step S1 added the framework-free
// rendering utilities; step S2 adds the controller's core (state, lifecycle, query
// scheduling, errors, and retry). Filters, pagination, the combobox and keyboard model,
// selection, and announcements follow in step S3. No stub exports (ARCHITECTURE section 2.3).

export { createSearchController } from './controller.ts';
export type {
  SearchClientLike,
  SearchController,
  SearchControllerOptions,
  SearchControllerState,
  SearchStatus,
  SearchUiError,
} from './controller.ts';
export type { SearchErrorCode } from './errors.ts';
export { splitHighlights } from './highlight.ts';
export type { HighlightSegment } from './highlight.ts';
export { resultHref, safeHref } from './href.ts';

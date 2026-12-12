// @yoursearch/ui/controller public API. Everything not exported here is internal.
//
// Built step by step in M4 (TECHNICAL_DECISIONS TD-29). Step S1 provides the framework-free
// rendering utilities; the controller itself (createSearchController) arrives in steps S2
// and S3. No stub exports (ARCHITECTURE section 2.3).

export { splitHighlights } from './highlight.ts';
export type { HighlightSegment } from './highlight.ts';
export { resultHref, safeHref } from './href.ts';

// @yoursearch/runtime-browser public API. Everything not exported here is internal.
//
// Built step by step in M3 (TECHNICAL_DECISIONS TD-28). The Worker entry (`./worker`) is
// exported once its self-contained bundle exists (step S7).

export { createSearchClient } from './client.ts';
export type { ClientState, SearchClient, SearchClientOptions } from './client.ts';
export { SearchClientError } from './errors.ts';
export type { ClientErrorCode } from './errors.ts';

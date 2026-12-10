// @yoursearch/runtime-browser public API. Everything not exported here is internal.
//
// Built step by step in M3 (TECHNICAL_DECISIONS TD-28). The client and its main-thread
// executor exist (step S5, src/client.ts). createSearchClient is exported with the Worker
// executor (step S6): the Worker is its default, so exporting it earlier would ship a stub.

export { SearchClientError } from './errors.ts';
export type { ClientErrorCode } from './errors.ts';

import type { IndexSettings } from '@yoursearch/core';

/** Settings used for the golden suite, the determinism checks, and the benchmarks. Defaults otherwise. */
export const DEV_CORPUS_SETTINGS: IndexSettings = {
  filters: ['type', 'tags', 'source', 'authors'],
};

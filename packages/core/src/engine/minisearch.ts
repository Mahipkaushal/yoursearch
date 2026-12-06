import MiniSearch, { type AsPlainObject, type Options, type Query } from 'minisearch';

import { YourSearchError } from '../errors.ts';
import type {
  EngineBuilder,
  EngineConfig,
  EngineHit,
  EngineQuery,
  IndexableRecord,
  SearchEngine,
} from './engine.ts';

export const ENGINE_ID = 'minisearch';
/** Installed MiniSearch version; a unit test keeps this in sync with the dependency. */
export const ENGINE_VERSION = '7.2.0';
/** MiniSearch's `toJSON()` serialization version that this runtime reads and writes. */
export const ENGINE_SERIALIZATION_VERSION = 2;

const identity = (term: string): string => term;
const noLog = (): void => undefined;

function miniSearchOptions(
  config: EngineConfig,
  indexTokenize: (text: string) => string[],
): Options<IndexableRecord> {
  return {
    idField: 'id',
    fields: [...config.fields],
    storeFields: [],
    tokenize: indexTokenize,
    processTerm: identity,
    autoVacuum: false,
    logger: noLog,
    searchOptions: {
      // Query terms arrive already analyzed: never re-tokenize or re-process them.
      tokenize: (text: string) => [text],
      processTerm: identity,
      boost: { ...config.boosts },
      bm25: { ...config.bm25 },
      maxFuzzy: config.maxFuzzy,
      weights: { ...config.weights },
    },
  };
}

export function createMiniSearchBuilder(
  config: EngineConfig,
  indexTokenize: (text: string) => string[],
): EngineBuilder {
  const engine = new MiniSearch<IndexableRecord>(miniSearchOptions(config, indexTokenize));
  return {
    addAll(records) {
      engine.addAll([...records]);
    },
    toJSON() {
      return engine.toJSON();
    },
  };
}

export function loadMiniSearch(serialized: unknown, config: EngineConfig): SearchEngine {
  let engine: MiniSearch<IndexableRecord>;
  try {
    // Query-time terms are pre-analyzed, so the index tokenizer is never called here.
    engine = MiniSearch.loadJS(
      serialized as AsPlainObject,
      miniSearchOptions(config, (text) => [text]),
    );
  } catch (error) {
    throw new YourSearchError('INDEX_FORMAT_UNSUPPORTED', 'cannot load the engine index', {
      cause: error,
    });
  }
  return {
    documentCount: engine.documentCount,
    query(query: EngineQuery): EngineHit[] {
      if (query.terms.length === 0) return [];
      const tree: Query = {
        combineWith: query.combineWith,
        queries: query.terms.map((t) =>
          t.alternatives === undefined
            ? { queries: [t.term], prefix: t.prefix, fuzzy: t.fuzzy }
            : {
                combineWith: 'OR' as const,
                queries: [...t.alternatives],
                prefix: false,
                fuzzy: false,
              },
        ),
      };
      return engine.search(tree).map((result) => ({
        id: result.id as string,
        score: result.score,
        match: result.match,
      }));
    },
  };
}

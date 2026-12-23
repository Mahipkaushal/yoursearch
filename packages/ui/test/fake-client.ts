/**
 * A scripted SearchClientLike for controller tests. It behaves like the runtime where the
 * controller depends on it (M4 planning review sections 2.4 and 2.5):
 *
 * - subscribe() does not call the listener immediately; setState() notifies synchronously.
 * - An aborted caller signal rejects the call synchronously inside abort(), with
 *   SearchClientError('ABORTED'), as the runtime's scheduler does. `rejectOnAbort: false`
 *   lets a test settle the call itself afterwards (a late outcome).
 * - preload() never rejects.
 */
import type { SearchRequest, SearchResponse, SearchResult, StoredDocument } from '@yoursearch/core';
import { SearchClientError, type ClientState } from '@yoursearch/runtime-browser';

import type { SearchClientLike } from '../src/controller/controller.ts';

export const READY: ClientState = Object.freeze({
  status: 'ready',
  execution: 'main-thread',
  integrity: 'verified',
});
export const IDLE: ClientState = Object.freeze({ status: 'idle' });
export const LOADING: ClientState = Object.freeze({
  status: 'loading',
  loadedBytes: 0,
  totalBytes: null,
});

export function errorState(code: string, retryable: boolean): ClientState {
  return Object.freeze({
    status: 'error',
    error: Object.freeze({ code, message: `${code}: failed`, retryable }),
  }) as ClientState;
}

export interface Call {
  readonly request: SearchRequest;
  readonly signal: AbortSignal | undefined;
  settled: boolean;
  resolve(response: SearchResponse): void;
  reject(error: Error): void;
}

export class FakeClient implements SearchClientLike {
  state: ClientState;
  readonly calls: Call[] = [];
  preloads = 0;
  rejectOnAbort = true;
  private listeners: Array<(state: ClientState) => void> = [];

  constructor(state: ClientState = READY) {
    this.state = state;
  }

  get listenerCount(): number {
    return this.listeners.length;
  }

  subscribe(listener: (state: ClientState) => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  setState(state: ClientState): void {
    this.state = state;
    for (const listener of [...this.listeners]) listener(state);
  }

  preload(): Promise<void> {
    this.preloads++;
    return Promise.resolve();
  }

  search(request: SearchRequest, options?: { signal?: AbortSignal }): Promise<SearchResponse> {
    return new Promise<SearchResponse>((resolve, reject) => {
      const call: Call = {
        request,
        signal: options?.signal,
        settled: false,
        resolve: (response) => {
          if (call.settled) return;
          call.settled = true;
          resolve(response);
        },
        reject: (error) => {
          if (call.settled) return;
          call.settled = true;
          reject(error);
        },
      };
      options?.signal?.addEventListener(
        'abort',
        () => {
          if (this.rejectOnAbort) {
            call.reject(
              new SearchClientError('ABORTED', 'the search was aborted by its caller', {
                retryable: false,
              }),
            );
          }
        },
        { once: true },
      );
      this.calls.push(call);
    });
  }

  /** The most recent call. */
  get last(): Call {
    const call = this.calls.at(-1);
    if (call === undefined) throw new Error('no search call yet');
    return call;
  }
}

/** A SearchResponse for `q` with one result per id. */
export function response(q: string, ids: readonly string[], buildId = 'build-1'): SearchResponse {
  return {
    buildId,
    query: { q, terms: q.split(/\s+/).filter(Boolean), relaxed: false, truncated: false },
    total: ids.length,
    results: ids.map(result),
  };
}

export function result(id: string): SearchResult {
  const document: StoredDocument = {
    id,
    type: 'doc',
    title: `Title ${id}`,
    url: `/docs/${id}`,
    tags: [],
    headings: [],
    authors: [],
    source: 'docs',
  };
  return {
    id,
    score: 1,
    document,
    snippet: { text: `About ${id}`, highlights: [] },
    titleHighlights: [],
    matchedTerms: [],
  };
}

/** Let every pending microtask and promise reaction run (setImmediate is not faked). */
export function settle(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

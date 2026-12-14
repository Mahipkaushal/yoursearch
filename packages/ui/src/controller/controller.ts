/**
 * The search controller: interaction state over the browser runtime's SearchClient
 * (M4 planning review sections 5.1 to 5.4, 5.10, and 5.12; TECHNICAL_DECISIONS TD-29).
 *
 * It owns what the user does, not how searches run. Search execution, cancellation of
 * queued work, latest-wins, generations, and loading stay in the runtime. The controller
 * adds:
 *
 * - **Fewer requests.** A trailing debounce for typing, and dedupe against the key whose
 *   results it holds (completed) or whose request is still live (section 5.4).
 * - **Stricter rendering.** Every request has a record. A response is applied only if its
 *   record is the live one and the controller did not cancel it (section 5.12).
 * - **Presentation.** One status (idle, loading, searching, ready, error) and one error, in
 *   index scope (the client is in its error state) or query scope (this search failed and the
 *   client is still ready) (sections 5.3 and 5.10).
 *
 * It is DOM-free and framework-free. Construction is pure: no timer, no client call, and no
 * global access, so it can be created during server rendering. The client arrives through
 * connect(), which can be undone (React StrictMode replays effects); dispose() is final.
 */
import type { SearchRequest, SearchResponse, SearchResult } from '@yoursearch/core';
import type { ClientState, SearchClient } from '@yoursearch/runtime-browser';

import { classifyError, type SearchErrorCode } from './errors.ts';

/** The part of the runtime's SearchClient the controller uses. It never calls suggest() or destroy(). */
export type SearchClientLike = Pick<SearchClient, 'state' | 'search' | 'preload' | 'subscribe'>;

export interface SearchControllerOptions {
  /** Trailing debounce for typing, in ms. Default 120 (SECURITY_AND_PERFORMANCE section 3.4; provisional, TD-29 M4-D13); 0 disables it. */
  readonly debounceMs?: number;
  /** `limit` of each request. Default: omitted, so the index's default applies. */
  readonly pageSize?: number;
  /** The query text to start with, for example from the page URL. */
  readonly initialQuery?: string;
  /** Called by submit() (Enter with no active option), after the pending search is flushed. */
  readonly onSubmit?: (query: string) => void;
  /** Called on every change of the query text, for example to keep `?q=` in the URL. */
  readonly onQueryChange?: (query: string) => void;
}

export type SearchStatus = 'idle' | 'loading' | 'searching' | 'ready' | 'error';

export interface SearchUiError {
  /** 'index': the client is in its error state. 'query': this search failed; the client is still ready. */
  readonly scope: 'index' | 'query';
  readonly code: SearchErrorCode;
  readonly message: string;
  readonly retryable: boolean;
}

export interface SearchControllerState {
  /** The input text, exactly as typed. */
  readonly query: string;
  /** The connected client's state, passed through unchanged; null while not connected. */
  readonly client: ClientState | null;
  /** What to present (M4 planning review section 5.3). */
  readonly status: SearchStatus;
  /** The results of `resultsKey`. Kept while a newer query is searching. */
  readonly results: readonly SearchResult[];
  /** The query the results belong to (normalized: NFC, trimmed); null when there are none. */
  readonly resultsKey: { readonly q: string } | null;
  /** `total` of the response the results came from; null when there are none. */
  readonly total: number | null;
  /** The response's AND matched nothing, so it was retried with OR. */
  readonly relaxed: boolean;
  /** The response's query text or term list was cut to the index limits. */
  readonly truncated: boolean;
  readonly error: SearchUiError | null;
}

export interface SearchController {
  /** The current snapshot. The same object until something changes (useSyncExternalStore contract). */
  getState(): SearchControllerState;
  /** Called synchronously after every change, never on subscribe. Returns the unsubscribe function. */
  subscribe(listener: () => void): () => void;
  /**
   * Bind to a client: reads client.state, subscribes, and, in a microtask, searches the
   * current query if it has no completed results. Returns the disconnect function, which
   * only ever ends this connection. Connecting while connected disconnects first.
   */
  connect(client: SearchClientLike): () => void;
  /** Search intent (input focus, dialog open): starts loading the index if the client is idle. */
  activate(): void;
  /** Update the text. Searches after the debounce, or at once with `immediate`. While `composing` (IME), only stores the text. */
  setQuery(
    query: string,
    options?: { readonly immediate?: boolean; readonly composing?: boolean },
  ): void;
  /** Enter with no active option: flush the pending search, then call onSubmit(query). */
  submit(): void;
  /**
   * Index scope and retryable: client.preload(), then search the current query once the
   * client is ready. Query scope and retryable: search the current query again. Otherwise
   * nothing happens.
   */
  retry(): void;
  /** Disconnect, then freeze: later calls do nothing and listeners are dropped. Idempotent. */
  dispose(): void;
}

const DEFAULT_DEBOUNCE_MS = 120;

/** Why the controller cancelled a request of its own (section 5.12). */
type Cancellation = 'superseded' | 'cleared' | 'disconnected' | 'disposed';

/** A request key. S2 keys hold the query only; filters and the offset join them in S3. */
interface RequestKey {
  readonly q: string;
}

interface RequestRecord {
  readonly seq: number;
  readonly key: RequestKey;
  readonly abort: AbortController;
  /** Set by the controller before it calls abort.abort(); null while it has not cancelled the request. */
  cancelled: Cancellation | null;
  outcome: 'pending' | 'completed' | 'failed' | 'aborted';
}

interface Completed {
  readonly key: RequestKey;
  readonly response: SearchResponse;
  readonly resultsKey: { readonly q: string };
}

interface Failure {
  readonly key: RequestKey;
  readonly error: SearchUiError;
}

interface Connection {
  readonly client: SearchClientLike;
  readonly unsubscribe: () => void;
  /** The connect search is still waiting for its microtask. */
  pending: boolean;
}

const NO_RESULTS: readonly SearchResult[] = Object.freeze([]);

const WARNING =
  '@yoursearch/ui: a search of this controller was cancelled by another caller of the same ' +
  'SearchClient, or the client was destroyed. Use one controller per client for each ' +
  'search session, and give concurrent independent sessions their own clients (TD-29, M4-D5).';

/** Create a controller. Invalid options throw TypeError. */
export function createSearchController(options: SearchControllerOptions = {}): SearchController {
  return new Controller(parseOptions(options));
}

interface ParsedOptions {
  readonly debounceMs: number;
  readonly pageSize: number | undefined;
  readonly initialQuery: string;
  readonly onSubmit: ((query: string) => void) | undefined;
  readonly onQueryChange: ((query: string) => void) | undefined;
}

function parseOptions(options: SearchControllerOptions): ParsedOptions {
  if (typeof options !== 'object' || (options as unknown) === null) {
    throw new TypeError('createSearchController needs an options object');
  }
  const { debounceMs = DEFAULT_DEBOUNCE_MS, pageSize, initialQuery = '' } = options;
  if (!Number.isSafeInteger(debounceMs) || debounceMs < 0) {
    throw new TypeError('debounceMs must be an integer of at least 0');
  }
  if (pageSize !== undefined && (!Number.isSafeInteger(pageSize) || pageSize < 1)) {
    throw new TypeError('pageSize must be an integer of at least 1');
  }
  if (typeof initialQuery !== 'string') throw new TypeError('initialQuery must be a string');
  return {
    debounceMs,
    pageSize,
    initialQuery,
    onSubmit: callback(options.onSubmit, 'onSubmit'),
    onQueryChange: callback(options.onQueryChange, 'onQueryChange'),
  };
}

function callback<T extends (...args: never[]) => unknown>(
  value: T | undefined,
  name: string,
): T | undefined {
  if (value !== undefined && typeof value !== 'function') {
    throw new TypeError(`${name} must be a function`);
  }
  return value;
}

/** The key core would compute: NFC, then trim (normalizeQueryText), before truncation. */
function keyOf(query: string): RequestKey {
  return { q: query.normalize('NFC').trim() };
}

function sameKey(a: RequestKey | undefined, b: RequestKey): boolean {
  return a?.q === b.q;
}

class Controller implements SearchController {
  private readonly options: ParsedOptions;
  private query: string;
  private composing = false;
  private connection: Connection | undefined;
  /** The client of the last connection, to tell a reconnect from a client swap. */
  private lastClient: SearchClientLike | undefined;
  private clientState: ClientState | null = null;
  private indexError: { readonly from: ClientState; readonly error: SearchUiError } | undefined;
  /** Increments on every connect and disconnect; a stale connect microtask sees a newer value. */
  private connectionId = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private seq = 0;
  private live: RequestRecord | undefined;
  private completed: Completed | undefined;
  private failure: Failure | undefined;
  /** retry() in index scope: search the current query once the client is ready. */
  private retryPending = false;
  private warned = false;
  private disposed = false;
  private listeners: Array<() => void> = [];
  private notifying = false;
  private notifyAgain = false;
  private snapshot: SearchControllerState;

  constructor(options: ParsedOptions) {
    this.options = options;
    this.query = options.initialQuery;
    this.snapshot = this.compose();
  }

  getState(): SearchControllerState {
    return this.snapshot;
  }

  subscribe(listener: () => void): () => void {
    if (this.disposed) return noop;
    let active = true;
    const entry = (): void => {
      if (active) listener();
    };
    this.listeners.push(entry);
    return () => {
      if (!active) return;
      active = false;
      this.listeners = this.listeners.filter((l) => l !== entry);
    };
  }

  connect(client: SearchClientLike): () => void {
    if (this.disposed) return noop;
    this.disconnectNow('disconnected');
    if (this.lastClient !== undefined && this.lastClient !== client) {
      // Another client is another index: its results and failures do not carry over.
      this.completed = undefined;
      this.failure = undefined;
    }
    this.lastClient = client;
    const id = ++this.connectionId;
    this.clientState = client.state;
    const connection: Connection = {
      client,
      unsubscribe: client.subscribe((state) => {
        if (id === this.connectionId) this.onClientState(state);
      }),
      pending: false,
    };
    this.connection = connection;
    const key = keyOf(this.query);
    if (key.q !== '' && !this.composing && !sameKey(this.completed?.key, key)) {
      // A microtask, so StrictMode's connect, disconnect, connect sends one request.
      connection.pending = true;
      void Promise.resolve().then(() => {
        if (id !== this.connectionId || this.disposed) return;
        connection.pending = false;
        this.flush(false);
        this.publish();
      });
    }
    this.publish();
    return () => {
      if (id !== this.connectionId || this.disposed) return;
      this.disconnectNow('disconnected');
      this.publish();
    };
  }

  activate(): void {
    const connection = this.connection;
    if (this.disposed || connection === undefined) return;
    // Only intent to load. In an error state preload() would be the retry, which stays explicit.
    if (connection.client.state.status === 'idle') void connection.client.preload();
  }

  setQuery(
    query: string,
    options: { readonly immediate?: boolean; readonly composing?: boolean } = {},
  ): void {
    if (this.disposed) return;
    if (typeof query !== 'string') throw new TypeError('setQuery needs a string');
    const changed = query !== this.query;
    this.query = query;
    this.composing = options.composing === true;
    if (this.composing) {
      this.clearTimer();
    } else {
      this.schedule(options.immediate === true);
    }
    this.publish();
    if (changed) this.options.onQueryChange?.(query);
  }

  submit(): void {
    if (this.disposed) return;
    this.composing = false;
    this.schedule(true);
    this.publish();
    this.options.onSubmit?.(this.query);
  }

  retry(): void {
    const connection = this.connection;
    if (this.disposed || connection === undefined) return;
    const error = this.snapshot.error;
    if (!error?.retryable) return;
    if (error.scope === 'index') {
      this.retryPending = true;
      void connection.client.preload();
      this.publish();
      return;
    }
    // Query scope: the same key again, even though it equals the failed one.
    this.flush(true);
    this.publish();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disconnectNow('disposed');
    this.disposed = true;
    this.listeners = [];
  }

  // --- Scheduling (section 5.4) -------------------------------------------------------

  /** Typing, submit, or immediate: decide whether and when to search the current query. */
  private schedule(immediate: boolean): void {
    this.clearTimer();
    const key = keyOf(this.query);
    if (key.q === '') {
      // Core would return nothing for an empty query; clear instead of asking.
      this.cancelLive('cleared');
      this.completed = undefined;
      this.failure = undefined;
      return;
    }
    if (this.dedupe(key)) return;
    if (immediate || this.options.debounceMs === 0) {
      this.flush(false);
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.flush(false);
      this.publish();
    }, this.options.debounceMs);
  }

  /**
   * True when nothing needs to be sent for `key`: its results are completed, or its request
   * is live and not cancelled. A live request for another key is cancelled when the
   * completed results already match, so it cannot replace them later.
   */
  private dedupe(key: RequestKey): boolean {
    const live = this.live;
    if (live?.cancelled === null && sameKey(live.key, key)) return true;
    if (sameKey(this.completed?.key, key)) {
      this.cancelLive('superseded');
      this.failure = undefined;
      return true;
    }
    return false;
  }

  /** Send the current query now if connected (`force` skips the dedupe, for retries). */
  private flush(force: boolean): void {
    this.clearTimer();
    const connection = this.connection;
    if (connection === undefined || this.composing) return;
    const key = keyOf(this.query);
    if (key.q === '') return;
    if (!force && this.dedupe(key)) return;
    this.issue(connection, key);
  }

  private issue(connection: Connection, key: RequestKey): void {
    this.cancelLive('superseded');
    const record: RequestRecord = {
      seq: ++this.seq,
      key,
      abort: new AbortController(),
      cancelled: null,
      outcome: 'pending',
    };
    this.live = record;
    if (sameKey(this.failure?.key, key)) this.failure = undefined;
    const request: SearchRequest = {
      q: key.q,
      ...(this.options.pageSize === undefined ? {} : { limit: this.options.pageSize }),
    };
    let pending: Promise<SearchResponse>;
    try {
      pending = connection.client.search(request, { signal: record.abort.signal });
    } catch (error) {
      // The runtime never throws synchronously; a broken client must not break the controller.
      pending = Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
    pending.then(
      (response) => {
        this.onResponse(record, response);
      },
      (error: unknown) => {
        this.onRejection(record, error);
      },
    );
  }

  /** Cancel the live request: mark the reason first, then abort (section 5.10). */
  private cancelLive(reason: Cancellation): void {
    const live = this.live;
    if (live === undefined) return;
    this.live = undefined;
    live.cancelled = reason;
    live.outcome = 'aborted';
    live.abort.abort();
  }

  private clearTimer(): void {
    if (this.timer === undefined) return;
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  // --- Outcomes (sections 5.10 and 5.12) ----------------------------------------------

  private onResponse(record: RequestRecord, response: SearchResponse): void {
    // The controller's own cancellation, or an outcome after dispose: changes nothing.
    if (this.disposed || record.cancelled !== null || record !== this.live) return;
    this.live = undefined;
    record.outcome = 'completed';
    this.completed = { key: record.key, response, resultsKey: Object.freeze({ q: record.key.q }) };
    this.failure = undefined;
    this.publish();
  }

  private onRejection(record: RequestRecord, error: unknown): void {
    if (this.disposed || record.cancelled !== null || record !== this.live) return;
    this.live = undefined;
    const classified = classifyError(error);
    if (classified.kind === 'aborted') {
      // Not cancelled by this controller: another caller of the client, or a destroyed client.
      record.outcome = 'aborted';
      if (!this.warned) {
        this.warned = true;
        console.warn(WARNING);
      }
    } else {
      record.outcome = 'failed';
      // When the client is in its error state, the error is the client's (index scope) and
      // comes through the subscription; a query-scope failure would report it twice.
      if (this.connection?.client.state.status !== 'error') {
        this.failure = {
          key: record.key,
          error: Object.freeze({
            scope: 'query',
            code: classified.code,
            message: classified.message,
            retryable: classified.retryable,
          }),
        };
      }
    }
    this.publish();
  }

  private onClientState(state: ClientState): void {
    this.clientState = state;
    if (state.status === 'ready' && this.retryPending) {
      this.retryPending = false;
      // The old results belong to a lost generation: search the current query again.
      this.flush(true);
    } else if (state.status === 'error') {
      this.retryPending = false;
    }
    this.publish();
  }

  private disconnectNow(reason: Cancellation): void {
    const connection = this.connection;
    if (connection === undefined) return;
    this.connection = undefined;
    this.connectionId++;
    this.clearTimer();
    this.cancelLive(reason);
    this.retryPending = false;
    this.clientState = null;
    connection.unsubscribe();
  }

  // --- Snapshot (sections 5.2 and 5.3) ------------------------------------------------

  private compose(): SearchControllerState {
    const completed = this.completed;
    const response = completed?.response;
    const error = this.currentError();
    return Object.freeze({
      query: this.query,
      client: this.clientState,
      status: this.status(error),
      results: response?.results ?? NO_RESULTS,
      resultsKey: completed?.resultsKey ?? null,
      total: response?.total ?? null,
      relaxed: response?.query.relaxed ?? false,
      truncated: response?.query.truncated ?? false,
      error,
    });
  }

  private currentError(): SearchUiError | null {
    const state = this.clientState;
    if (state?.status === 'error') {
      // One error object per client error state, so unchanged snapshots stay identical.
      if (this.indexError?.from !== state) {
        this.indexError = {
          from: state,
          error: Object.freeze({ scope: 'index', ...state.error }),
        };
      }
      return this.indexError.error;
    }
    const failure = this.failure;
    if (failure !== undefined && sameKey(failure.key, keyOf(this.query))) return failure.error;
    return null;
  }

  private status(error: SearchUiError | null): SearchStatus {
    const state = this.clientState;
    if (state === null) return 'idle';
    if (error?.scope === 'index') return 'error';
    const key = keyOf(this.query);
    if (key.q === '') return 'idle';
    const waiting =
      this.composing ||
      this.timer !== undefined ||
      this.retryPending ||
      this.connection?.pending === true ||
      (this.live !== undefined && sameKey(this.live.key, key));
    if (waiting) return state.status === 'ready' ? 'searching' : 'loading';
    if (error !== null) return 'error';
    // Completed results for this key, or the previous results after an interruption (an
    // external ABORTED). While the client is not ready, nothing current can be shown.
    return state.status === 'ready' ? 'ready' : 'loading';
  }

  /** Recompose; notify listeners only if something changed. */
  private publish(): void {
    if (this.disposed) return;
    const next = this.compose();
    if (shallowEqual(next, this.snapshot)) return;
    this.snapshot = next;
    if (this.notifying) {
      this.notifyAgain = true;
      return;
    }
    this.notifying = true;
    try {
      do {
        this.notifyAgain = false;
        for (const listener of [...this.listeners]) {
          try {
            listener();
          } catch (error) {
            queueMicrotask(() => {
              throw error;
            });
          }
        }
        // Read through a call: listeners may set notifyAgain (or dispose) during the loop.
      } while (this.shouldNotifyAgain());
    } finally {
      this.notifying = false;
    }
  }

  private shouldNotifyAgain(): boolean {
    return this.notifyAgain && !this.disposed;
  }
}

function shallowEqual(a: SearchControllerState, b: SearchControllerState): boolean {
  for (const key of Object.keys(a) as Array<keyof SearchControllerState>) {
    if (!Object.is(a[key], b[key])) return false;
  }
  return true;
}

function noop(): void {
  // Nothing to undo.
}

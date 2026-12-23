/**
 * The search controller: interaction state over the browser runtime's SearchClient
 * (M4 planning review sections 5.1 to 5.12; TECHNICAL_DECISIONS TD-29).
 *
 * It owns what the user does, not how searches run. Search execution, cancellation of
 * queued work, latest-wins, generations, and loading stay in the runtime. The controller
 * adds:
 *
 * - **Fewer requests.** A trailing debounce for typing, and dedupe against the key whose
 *   results it holds (completed) or whose request is still live (section 5.4).
 * - **Stricter rendering.** Every request has a record. A response is applied only if its
 *   record is the live one and the controller did not cancel it (section 5.12). A "load
 *   more" page is appended only if it comes from the same index build as the first page.
 * - **Presentation.** One status and one error, in index scope (the client is in its error
 *   state) or query scope (this search failed and the client is still ready) (sections 5.3
 *   and 5.10); the combobox model (expanded, active option, keyboard, ARIA attributes;
 *   sections 5.5 and 5.6); filters and facets (5.7); pagination (5.8); selection (5.9); and
 *   live-region announcements (5.11).
 *
 * It is DOM-free and framework-free. Construction is pure apart from a module counter for
 * default ids: no timer, no client call, and no global access, so it can be created during
 * server rendering. The client arrives through connect(), which can be undone (React
 * StrictMode replays effects); dispose() is final.
 */
import type {
  FacetValue,
  FilterField,
  SearchFilters,
  SearchRequest,
  SearchResponse,
  SearchResult,
} from '@yoursearch/core';
import type { ClientState, SearchClient } from '@yoursearch/runtime-browser';

import { classifyError, type SearchErrorCode } from './errors.ts';
import { resultHref } from './href.ts';

/** The part of the runtime's SearchClient the controller uses. It never calls suggest() or destroy(). */
export type SearchClientLike = Pick<SearchClient, 'state' | 'search' | 'preload' | 'subscribe'>;

/** Modifier keys held when an option was chosen (a primary-button click, or Enter). */
export interface SelectionModifiers {
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
}

export interface SearchSelection {
  readonly result: SearchResult;
  readonly index: number;
  /** `bestHeading.url`, else `document.url`, if it is http(s) or relative; otherwise undefined. */
  readonly href: string | undefined;
  readonly modifiers: SelectionModifiers;
}

/** A DOM KeyboardEvent satisfies this structurally. */
export interface SearchKeyInput {
  readonly key: string;
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly isComposing: boolean;
  /** 229 marks a key that belongs to an IME composition in engines that report isComposing late. */
  readonly keyCode?: number;
}

export interface SearchControllerOptions {
  /** Prefix for element ids. React passes useId(); the default comes from a module counter (`ys-1`, ...). */
  readonly idPrefix?: string;
  /** Trailing debounce for typing, in ms. Default 120 (SECURITY_AND_PERFORMANCE section 3.4; provisional, TD-29 M4-D13); 0 disables it. */
  readonly debounceMs?: number;
  /** `limit` of each request. Default: omitted, so the index's default applies. */
  readonly pageSize?: number;
  /** The highest `offset` loadMore() requests. Default 500, core's default `query.maxOffset`. */
  readonly maxOffset?: number;
  /** Request facet counts. Default false: no counting cost unless a filter UI is shown (TD-29 M4-D12). */
  readonly facets?: boolean;
  /** The query text to start with, for example from the page URL. */
  readonly initialQuery?: string;
  /** The filters to start with. */
  readonly initialFilters?: SearchFilters;
  /** Enter or a primary-button click on an option. The controller never navigates itself. */
  readonly onSelect?: (selection: SearchSelection) => void;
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

/**
 * What the live region should say. The binding chooses the words; `id` changes with every new
 * announcement, so the same text is announced again.
 */
export type SearchAnnouncement =
  | { readonly id: number; readonly kind: 'loading' }
  | {
      readonly id: number;
      readonly kind: 'results';
      readonly total: number;
      readonly query: string;
      readonly relaxed: boolean;
    }
  | { readonly id: number; readonly kind: 'error'; readonly error: SearchUiError };

export type SearchFacets = Readonly<Partial<Record<FilterField, readonly FacetValue[]>>>;

export interface SearchControllerState {
  /** The input text, exactly as typed. */
  readonly query: string;
  /** The selected filter values: OR within a field, AND across fields (core semantics). */
  readonly filters: SearchFilters;
  /** The connected client's state, passed through unchanged; null while not connected. */
  readonly client: ClientState | null;
  /** What to present (M4 planning review section 5.3). */
  readonly status: SearchStatus;
  /** Every page loaded so far for `resultsKey`. Kept while a newer query is searching. */
  readonly results: readonly SearchResult[];
  /** The query (normalized: NFC, trimmed) and filters the results belong to; null when there are none. */
  readonly resultsKey: { readonly q: string; readonly filters: SearchFilters } | null;
  /** `total` of the response the results came from; null when there are none. */
  readonly total: number | null;
  /** Facet counts of the first page (only when the `facets` option is on and the index has filter fields). */
  readonly facets: SearchFacets | undefined;
  /** The response's AND matched nothing, so it was retried with OR. */
  readonly relaxed: boolean;
  /** The response's query text or term list was cut to the index limits. */
  readonly truncated: boolean;
  /** loadMore() would request another page. */
  readonly hasMore: boolean;
  readonly error: SearchUiError | null;
  /** Whether the listbox popup is shown (aria-expanded). */
  readonly expanded: boolean;
  /** Index into `results`; -1 when no option is active. */
  readonly activeIndex: number;
  /** The latest message for the live region. */
  readonly announcement: SearchAnnouncement | null;
}

export interface SearchControllerIds {
  readonly combobox: string;
  readonly listbox: string;
  readonly status: string;
  option(index: number): string;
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
  /** Replace one field's selection; an empty array clears the field. Searches at once, from page 1. */
  setFilter(field: FilterField, values: readonly string[]): void;
  /** Add or remove one value. Searches at once, from page 1. */
  toggleFilter(field: FilterField, value: string): void;
  /** Clear every filter. Searches at once, from page 1. */
  clearFilters(): void;
  /** Request the next page for the current query and append it. Does nothing unless `hasMore`. */
  loadMore(): void;
  /**
   * Index scope and retryable: client.preload(), then search the current query once the
   * client is ready. Query scope and retryable: repeat the failed search (a page, for a failed
   * "load more"). Otherwise nothing happens.
   */
  retry(): void;
  /** Show or hide the listbox. Hiding clears the active option. */
  setExpanded(expanded: boolean): void;
  /** -1 clears the active option; other values are clamped to the results and show the listbox. */
  setActiveIndex(index: number): void;
  /** Apply a key to the combobox (section 5.6). True when handled: the caller then calls preventDefault(). */
  handleKeyDown(event: SearchKeyInput): boolean;
  /** Choose option `index`: calls onSelect and hides the listbox. The query is kept. */
  select(index: number, modifiers?: SelectionModifiers): void;
  readonly ids: SearchControllerIds;
  /** For the input: id, role, aria-expanded, aria-controls, aria-autocomplete, aria-activedescendant, autocomplete. */
  getComboboxAttributes(): Readonly<Record<string, string>>;
  /** For the listbox element: id, role, aria-busy. */
  getListboxAttributes(): Readonly<Record<string, string>>;
  /** For option `index`: id, role, aria-selected, aria-posinset, aria-setsize. */
  getOptionAttributes(index: number): Readonly<Record<string, string>>;
  /** Disconnect, then freeze: later calls do nothing and listeners are dropped. Idempotent. */
  dispose(): void;
}

const DEFAULT_DEBOUNCE_MS = 120;
const DEFAULT_MAX_OFFSET = 500;

/**
 * Results are announced once they have been unchanged this long, so typing does not cause
 * chatter. **Provisional** (TD-29): confirmed or changed by the manual NVDA and VoiceOver
 * validation before M4 acceptance. Tests read this constant; none asserts its value.
 */
export const ANNOUNCEMENT_DELAY_MS = 500;

/** Why the controller cancelled a request of its own (section 5.12). */
type Cancellation = 'superseded' | 'cleared' | 'disconnected' | 'disposed';

/** The query and filters a search is for. `id` compares equal exactly when the requests would. */
interface BaseKey {
  readonly q: string;
  readonly filters: SearchFilters;
  readonly id: string;
}

/** A request: a base key and the offset of the page it asks for. */
interface RequestKey {
  readonly base: BaseKey;
  readonly offset: number;
}

interface RequestRecord {
  readonly seq: number;
  readonly key: RequestKey;
  readonly abort: AbortController;
  /** Set by the controller before it calls abort.abort(); null while it has not cancelled the request. */
  cancelled: Cancellation | null;
  outcome: 'pending' | 'completed' | 'failed' | 'aborted';
}

/** The results for one base key: the first page's response plus every page appended since. */
interface Completed {
  readonly base: BaseKey;
  readonly first: SearchResponse;
  readonly results: readonly SearchResult[];
  readonly total: number;
  readonly resultsKey: { readonly q: string; readonly filters: SearchFilters };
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
const NO_FILTERS: SearchFilters = Object.freeze({});
const NO_MODIFIERS: SelectionModifiers = Object.freeze({
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
});

const WARNING =
  '@yoursearch/ui: a search of this controller was cancelled by another caller of the same ' +
  'SearchClient, or the client was destroyed. Use one controller per client for each ' +
  'search session, and give concurrent independent sessions their own clients (TD-29, M4-D5).';

/** Default id prefixes. The only module state: React passes useId() instead. */
let idCounter = 0;

/** Create a controller. Invalid options throw TypeError. */
export function createSearchController(options: SearchControllerOptions = {}): SearchController {
  return new Controller(parseOptions(options));
}

interface ParsedOptions {
  readonly idPrefix: string;
  readonly debounceMs: number;
  readonly pageSize: number | undefined;
  readonly maxOffset: number;
  readonly facets: boolean;
  readonly initialQuery: string;
  readonly initialFilters: SearchFilters;
  readonly onSelect: ((selection: SearchSelection) => void) | undefined;
  readonly onSubmit: ((query: string) => void) | undefined;
  readonly onQueryChange: ((query: string) => void) | undefined;
}

function parseOptions(options: SearchControllerOptions): ParsedOptions {
  if (typeof options !== 'object' || (options as unknown) === null) {
    throw new TypeError('createSearchController needs an options object');
  }
  const {
    debounceMs = DEFAULT_DEBOUNCE_MS,
    pageSize,
    maxOffset = DEFAULT_MAX_OFFSET,
    initialQuery = '',
  } = options;
  if (!Number.isSafeInteger(debounceMs) || debounceMs < 0) {
    throw new TypeError('debounceMs must be an integer of at least 0');
  }
  if (pageSize !== undefined && (!Number.isSafeInteger(pageSize) || pageSize < 1)) {
    throw new TypeError('pageSize must be an integer of at least 1');
  }
  if (!Number.isSafeInteger(maxOffset) || maxOffset < 0) {
    throw new TypeError('maxOffset must be an integer of at least 0');
  }
  const facets = (options.facets as unknown) ?? false;
  if (typeof facets !== 'boolean') throw new TypeError('facets must be a boolean');
  if (typeof (initialQuery as unknown) !== 'string') {
    throw new TypeError('initialQuery must be a string');
  }
  const idPrefix = (options.idPrefix as unknown) ?? `ys-${String(++idCounter)}`;
  if (typeof idPrefix !== 'string' || idPrefix === '' || /\s/.test(idPrefix)) {
    throw new TypeError('idPrefix must be a non-empty string without whitespace');
  }
  return {
    idPrefix,
    debounceMs,
    pageSize,
    maxOffset,
    facets,
    initialQuery,
    initialFilters: normalizeFilters(options.initialFilters ?? NO_FILTERS),
    onSelect: callback(options.onSelect, 'onSelect'),
    onSubmit: callback(options.onSubmit, 'onSubmit'),
    onQueryChange: callback(options.onQueryChange, 'onQueryChange'),
  };
}

function callback<T extends (...args: never[]) => unknown>(
  value: T | undefined,
  name: string,
): T | undefined {
  if (value !== undefined && typeof (value as unknown) !== 'function') {
    throw new TypeError(`${name} must be a function`);
  }
  return value;
}

/**
 * Filters in canonical form: fields sorted, values deduplicated and sorted, empty fields
 * dropped, everything frozen. Value order and repetition do not change core's results (OR
 * within a field), so they must not make two keys differ.
 */
function normalizeFilters(input: SearchFilters): SearchFilters {
  if (typeof input !== 'object' || (input as unknown) === null || Array.isArray(input)) {
    throw new TypeError('filters must be an object of string arrays');
  }
  const out: Record<string, readonly string[]> = {};
  for (const field of Object.keys(input).sort()) {
    const values = (input as Readonly<Record<string, unknown>>)[field];
    if (values === undefined) continue;
    if (!Array.isArray(values) || values.some((v) => typeof v !== 'string')) {
      throw new TypeError(`filters.${field} must be an array of strings`);
    }
    const unique = [...new Set(values as readonly string[])].sort();
    if (unique.length > 0) out[field] = Object.freeze(unique);
  }
  return Object.keys(out).length === 0 ? NO_FILTERS : Object.freeze(out);
}

function hasFilters(filters: SearchFilters): boolean {
  return Object.keys(filters).length > 0;
}

/** The key core would compute: NFC, then trim (normalizeQueryText), before truncation. */
function baseOf(query: string, filters: SearchFilters): BaseKey {
  const q = query.normalize('NFC').trim();
  return { q, filters, id: JSON.stringify([q, Object.entries(filters)]) };
}

function sameBase(a: BaseKey | undefined, b: BaseKey): boolean {
  return a?.id === b.id;
}

class Controller implements SearchController {
  readonly ids: SearchControllerIds;
  private readonly options: ParsedOptions;
  private query: string;
  private filters: SearchFilters;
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
  /** The listbox is open (the user typed or navigated); shown only if it has something to show. */
  private open = false;
  private active = -1;
  private announcement: SearchAnnouncement | null = null;
  private announcementSeq = 0;
  private announceTimer: ReturnType<typeof setTimeout> | undefined;
  /** The completed results last announced, so the same results are not announced twice. */
  private announcedFor: Completed | undefined;
  private announcedError: SearchUiError | null = null;
  /** A loading announcement was made for the current load. */
  private loadingAnnounced = false;
  private disposed = false;
  private listeners: Array<() => void> = [];
  private notifying = false;
  private notifyAgain = false;
  private snapshot: SearchControllerState;

  constructor(options: ParsedOptions) {
    this.options = options;
    this.query = options.initialQuery;
    this.filters = options.initialFilters;
    const prefix = options.idPrefix;
    this.ids = Object.freeze({
      combobox: `${prefix}-input`,
      listbox: `${prefix}-listbox`,
      status: `${prefix}-status`,
      option: (index: number) => `${prefix}-option-${String(index)}`,
    });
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
      this.active = -1;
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
    const base = this.currentBase();
    if (base.q !== '' && !this.composing && !sameBase(this.completed?.base, base)) {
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
    if (typeof (query as unknown) !== 'string') throw new TypeError('setQuery needs a string');
    const changed = query !== this.query;
    this.query = query;
    this.composing = options.composing === true;
    if (changed) {
      // Typing shows the listbox; the active option belongs to the results being replaced.
      this.open = true;
      this.active = -1;
    }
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

  setFilter(field: FilterField, values: readonly string[]): void {
    if (this.disposed) return;
    if (typeof (field as unknown) !== 'string') throw new TypeError('a filter field is a string');
    this.applyFilters(normalizeFilters({ ...this.filters, [field]: values }));
  }

  toggleFilter(field: FilterField, value: string): void {
    if (this.disposed) return;
    if (typeof (value as unknown) !== 'string') throw new TypeError('a filter value is a string');
    const current = this.filters[field] ?? [];
    const next = current.includes(value) ? current.filter((v) => v !== value) : [...current, value];
    this.setFilter(field, next);
  }

  clearFilters(): void {
    if (this.disposed) return;
    this.applyFilters(NO_FILTERS);
  }

  loadMore(): void {
    const connection = this.connection;
    const completed = this.completed;
    if (this.disposed || connection === undefined || completed === undefined) return;
    if (!this.snapshot.hasMore) return;
    const live = this.live;
    // A page for these results is already on its way.
    if (live?.cancelled === null && sameBase(live.key.base, completed.base)) return;
    this.issue(connection, { base: completed.base, offset: completed.results.length });
    this.publish();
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
    // Query scope: the failed request again, even though its key equals the failed one.
    const failed = this.failure?.key;
    const completed = this.completed;
    if (
      failed !== undefined &&
      failed.offset > 0 &&
      sameBase(completed?.base, failed.base) &&
      completed?.results.length === failed.offset
    ) {
      this.issue(connection, failed);
    } else {
      this.flush(true);
    }
    this.publish();
  }

  setExpanded(expanded: boolean): void {
    if (this.disposed) return;
    this.open = expanded;
    if (!expanded) this.active = -1;
    this.publish();
  }

  setActiveIndex(index: number): void {
    if (this.disposed) return;
    const count = this.snapshot.results.length;
    if (!Number.isInteger(index) || index < 0 || count === 0) {
      this.active = -1;
    } else {
      this.active = Math.min(index, count - 1);
      this.open = true;
    }
    this.publish();
  }

  handleKeyDown(event: SearchKeyInput): boolean {
    if (this.disposed) return false;
    // Keys that belong to an IME composition never act on the listbox (section 5.4, step 8).
    if (event.isComposing || event.keyCode === 229) return false;
    const state = this.snapshot;
    const count = state.results.length;
    switch (event.key) {
      case 'ArrowDown': {
        if (event.ctrlKey || event.metaKey) return false;
        if (event.altKey) {
          if (state.expanded || !this.hasContent()) return false;
          this.open = true;
          this.publish();
          return true;
        }
        if (count === 0) return false;
        this.open = true;
        this.active = !state.expanded || state.activeIndex + 1 >= count ? 0 : state.activeIndex + 1;
        this.publish();
        return true;
      }
      case 'ArrowUp': {
        if (event.ctrlKey || event.metaKey || event.altKey || count === 0) return false;
        this.open = true;
        this.active = !state.expanded || state.activeIndex <= 0 ? count - 1 : state.activeIndex - 1;
        this.publish();
        return true;
      }
      case 'Enter': {
        if (state.expanded && state.activeIndex >= 0) {
          this.select(state.activeIndex, modifiersOf(event));
        } else {
          this.submit();
        }
        return true;
      }
      case 'Escape': {
        if (state.expanded) {
          this.setExpanded(false);
          return true;
        }
        if (this.query !== '') {
          this.setQuery('');
          return true;
        }
        return false;
      }
      case 'Tab': {
        // Focus moves on as usual; nothing is selected.
        if (state.expanded) this.setExpanded(false);
        return false;
      }
      default:
        return false;
    }
  }

  select(index: number, modifiers: SelectionModifiers = NO_MODIFIERS): void {
    if (this.disposed) return;
    const result = this.snapshot.results[index];
    if (result === undefined) return;
    this.open = false;
    this.active = -1;
    this.publish();
    this.options.onSelect?.(
      Object.freeze({
        result,
        index,
        href: resultHref(result),
        modifiers: Object.freeze({
          ctrlKey: modifiers.ctrlKey,
          metaKey: modifiers.metaKey,
          shiftKey: modifiers.shiftKey,
        }),
      }),
    );
  }

  getComboboxAttributes(): Readonly<Record<string, string>> {
    const state = this.snapshot;
    return Object.freeze({
      id: this.ids.combobox,
      role: 'combobox',
      'aria-expanded': String(state.expanded),
      'aria-controls': this.ids.listbox,
      'aria-autocomplete': 'list',
      autocomplete: 'off',
      ...(state.activeIndex >= 0
        ? { 'aria-activedescendant': this.ids.option(state.activeIndex) }
        : {}),
    });
  }

  getListboxAttributes(): Readonly<Record<string, string>> {
    const { status } = this.snapshot;
    return Object.freeze({
      id: this.ids.listbox,
      role: 'listbox',
      'aria-busy': String(status === 'searching' || status === 'loading'),
    });
  }

  getOptionAttributes(index: number): Readonly<Record<string, string>> {
    const state = this.snapshot;
    return Object.freeze({
      id: this.ids.option(index),
      role: 'option',
      'aria-selected': String(index === state.activeIndex),
      'aria-posinset': String(index + 1),
      'aria-setsize': String(state.total ?? state.results.length),
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disconnectNow('disposed');
    this.disposed = true;
    this.listeners = [];
  }

  // --- Scheduling (sections 5.4, 5.7, 5.8) --------------------------------------------

  private currentBase(): BaseKey {
    return baseOf(this.query, this.filters);
  }

  private applyFilters(filters: SearchFilters): void {
    if (JSON.stringify(filters) === JSON.stringify(this.filters)) return;
    this.filters = filters;
    this.active = -1;
    // Filters are a deliberate choice: no debounce, and the loaded pages are replaced.
    this.composing = false;
    this.schedule(true);
    this.publish();
  }

  /** Typing, submit, filters, or immediate: decide whether and when to search page 1. */
  private schedule(immediate: boolean): void {
    this.clearTimer();
    this.clearAnnounceTimer();
    const base = this.currentBase();
    if (base.q === '') {
      // Core would return nothing for an empty query; clear instead of asking.
      this.cancelLive('cleared');
      this.completed = undefined;
      this.failure = undefined;
      this.active = -1;
      return;
    }
    if (this.dedupe(base)) {
      this.armAnnouncement();
      return;
    }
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
   * True when nothing needs to be sent for page 1 of `base`: its results are completed, or
   * its request is live and not cancelled. A live request for another base is cancelled when
   * the completed results already match, so it cannot replace them later.
   */
  private dedupe(base: BaseKey): boolean {
    const live = this.live;
    if (live?.cancelled === null && sameBase(live.key.base, base) && live.key.offset === 0) {
      return true;
    }
    if (sameBase(this.completed?.base, base)) {
      if (live !== undefined && !sameBase(live.key.base, base)) this.cancelLive('superseded');
      return true;
    }
    return false;
  }

  /** Send page 1 of the current query now if connected (`force` skips the dedupe, for retries). */
  private flush(force: boolean): void {
    this.clearTimer();
    const connection = this.connection;
    if (connection === undefined || this.composing) return;
    const base = this.currentBase();
    if (base.q === '') return;
    if (!force && this.dedupe(base)) return;
    this.issue(connection, { base, offset: 0 });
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
    if (sameBase(this.failure?.key.base, key.base)) this.failure = undefined;
    const request: SearchRequest = {
      q: key.base.q,
      ...(hasFilters(key.base.filters) ? { filters: key.base.filters } : {}),
      ...(key.offset > 0 ? { offset: key.offset } : {}),
      ...(this.options.pageSize === undefined ? {} : { limit: this.options.pageSize }),
      // Always explicit: core counts facets by default whenever the index has filter fields.
      facets: this.options.facets,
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

  // --- Outcomes (sections 5.8, 5.10, 5.12) --------------------------------------------

  private onResponse(record: RequestRecord, response: SearchResponse): void {
    // The controller's own cancellation, or an outcome after dispose: changes nothing.
    if (this.disposed || record.cancelled !== null || record !== this.live) return;
    this.live = undefined;
    record.outcome = 'completed';
    const { base, offset } = record.key;
    if (offset === 0) {
      this.completed = {
        base,
        first: response,
        results: response.results,
        total: response.total,
        resultsKey: Object.freeze({ q: base.q, filters: base.filters }),
      };
      this.active = -1; // the results were replaced
      this.failure = undefined;
      this.armAnnouncement();
      this.publish();
      return;
    }
    const completed = this.completed;
    if (completed === undefined || !sameBase(completed.base, base)) return;
    if (response.buildId !== completed.first.buildId) {
      // The index changed between pages (F9): never mix builds. Start again from page 1.
      const connection = this.connection;
      if (connection !== undefined) this.issue(connection, { base, offset: 0 });
      this.publish();
      return;
    }
    this.completed = {
      ...completed,
      results: Object.freeze([...completed.results, ...response.results]),
      total: response.total,
    };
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
    if (state.status === 'ready' || state.status === 'error') this.loadingAnnounced = false;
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
    this.clearAnnounceTimer();
    this.cancelLive(reason);
    this.retryPending = false;
    this.clientState = null;
    connection.unsubscribe();
  }

  // --- Announcements (section 5.11) ---------------------------------------------------

  /** Announce the completed results once they have stayed unchanged for the delay. */
  private armAnnouncement(): void {
    this.clearAnnounceTimer();
    const completed = this.completed;
    if (completed === undefined || completed === this.announcedFor) return;
    this.announceTimer = setTimeout(() => {
      this.announceTimer = undefined;
      const current = this.completed;
      if (current === undefined || !sameBase(current.base, this.currentBase())) return;
      if (this.snapshot.status !== 'ready') return;
      this.announcedFor = current;
      this.announcement = Object.freeze({
        id: ++this.announcementSeq,
        kind: 'results',
        total: current.total,
        query: current.base.q,
        relaxed: current.first.query.relaxed,
      });
      this.publish();
    }, ANNOUNCEMENT_DELAY_MS);
  }

  private clearAnnounceTimer(): void {
    if (this.announceTimer === undefined) return;
    clearTimeout(this.announceTimer);
    this.announceTimer = undefined;
  }

  /** Loading (once per load, with a pending query) and errors (at once) are announced here. */
  private updateAnnouncement(draft: SearchControllerState): void {
    if (draft.error !== null && draft.error !== this.announcedError) {
      this.announcedError = draft.error;
      this.clearAnnounceTimer();
      this.announcement = Object.freeze({
        id: ++this.announcementSeq,
        kind: 'error',
        error: draft.error,
      });
      return;
    }
    if (draft.error === null) this.announcedError = null;
    if (draft.status === 'loading' && !this.loadingAnnounced) {
      this.loadingAnnounced = true;
      this.announcement = Object.freeze({ id: ++this.announcementSeq, kind: 'loading' });
    }
  }

  // --- Snapshot (sections 5.2, 5.3, 5.5) ----------------------------------------------

  private compose(): SearchControllerState {
    const completed = this.completed;
    const error = this.currentError();
    const status = this.status(error);
    const results = completed?.results ?? NO_RESULTS;
    const expanded = this.open && this.hasContent(error, status);
    const base = this.currentBase();
    const hasMore =
      completed !== undefined &&
      sameBase(completed.base, base) &&
      this.clientState?.status === 'ready' &&
      completed.total > completed.results.length &&
      completed.results.length <= this.options.maxOffset;
    return Object.freeze({
      query: this.query,
      filters: this.filters,
      client: this.clientState,
      status,
      results,
      resultsKey: completed?.resultsKey ?? null,
      total: completed?.total ?? null,
      facets: completed?.first.facets,
      relaxed: completed?.first.query.relaxed ?? false,
      truncated: completed?.first.query.truncated ?? false,
      hasMore,
      error,
      expanded,
      activeIndex: expanded && this.active < results.length ? this.active : -1,
      announcement: this.announcement,
    });
  }

  /**
   * Whether the listbox has something to show for a non-empty query: results (possibly of an
   * older query while a newer one searches), a "no results" message, or an error.
   */
  private hasContent(
    error: SearchUiError | null = this.snapshot.error,
    status: SearchStatus = this.snapshot.status,
  ): boolean {
    if (this.currentBase().q === '') return false;
    const completed = this.completed;
    if (completed !== undefined && completed.results.length > 0) return true;
    if (error !== null) return true;
    return status === 'ready' && sameBase(completed?.base, this.currentBase());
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
    if (failure !== undefined && sameBase(failure.key.base, this.currentBase())) {
      return failure.error;
    }
    return null;
  }

  private status(error: SearchUiError | null): SearchStatus {
    const state = this.clientState;
    if (state === null) return 'idle';
    if (error?.scope === 'index') return 'error';
    const base = this.currentBase();
    if (base.q === '') return 'idle';
    const waiting =
      this.composing ||
      this.timer !== undefined ||
      this.retryPending ||
      this.connection?.pending === true ||
      (this.live !== undefined && sameBase(this.live.key.base, base));
    if (waiting) return state.status === 'ready' ? 'searching' : 'loading';
    if (error !== null) return 'error';
    // Completed results for this key, or the previous results after an interruption (an
    // external ABORTED). While the client is not ready, nothing current can be shown.
    return state.status === 'ready' ? 'ready' : 'loading';
  }

  /** Recompose; notify listeners only if something changed. */
  private publish(): void {
    if (this.disposed) return;
    this.updateAnnouncement(this.compose());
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

function modifiersOf(event: SearchKeyInput): SelectionModifiers {
  return { ctrlKey: event.ctrlKey, metaKey: event.metaKey, shiftKey: event.shiftKey };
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

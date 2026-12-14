/**
 * The controller's interaction model over a scripted client (M4 planning review sections
 * 5.5 to 5.9, 5.11, and 11.1): keyboard (C-K), ARIA attributes, ids, and announcements
 * (C-A), filters and facets (C-F), pagination (C-P), selection (C-S), and the parts of C-L9
 * and C-E4 that need pagination.
 */
import type { SearchResponse } from '@yoursearch/core';
import { YourSearchError } from '@yoursearch/core';
import { SearchClientError } from '@yoursearch/runtime-browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ANNOUNCEMENT_DELAY_MS,
  createSearchController,
  type SearchController,
  type SearchControllerOptions,
  type SearchKeyInput,
  type SearchSelection,
} from '../src/controller/controller.ts';
import {
  errorState,
  FakeClient,
  IDLE,
  LOADING,
  READY,
  response,
  result,
  settle,
} from './fake-client.ts';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function connected(
  options: SearchControllerOptions = {},
  client = new FakeClient(),
): Promise<{ controller: SearchController; client: FakeClient; disconnect: () => void }> {
  const controller = createSearchController({ debounceMs: 0, ...options });
  const disconnect = controller.connect(client);
  await settle();
  return { controller, client, disconnect };
}

/** Search `q` (no debounce) and answer with `ids`; `total` defaults to the number of ids. */
async function answered(
  controller: SearchController,
  client: FakeClient,
  q: string,
  ids: readonly string[],
  extra: Partial<SearchResponse> = {},
): Promise<void> {
  controller.setQuery(q);
  client.last.resolve({ ...response(q, ids), ...extra });
  await settle();
}

const key = (k: string, mods: Partial<SearchKeyInput> = {}): SearchKeyInput => ({
  key: k,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  isComposing: false,
  ...mods,
});

describe('keyboard (C-K)', () => {
  it('C-K1: ArrowDown expands and activates the first option, then moves down and wraps', async () => {
    const { controller, client } = await connected();
    await answered(controller, client, 'w', ['a', 'b', 'c']);
    controller.setExpanded(false);
    expect(controller.handleKeyDown(key('ArrowDown'))).toBe(true);
    expect(controller.getState()).toMatchObject({ expanded: true, activeIndex: 0 });
    controller.handleKeyDown(key('ArrowDown'));
    controller.handleKeyDown(key('ArrowDown'));
    expect(controller.getState().activeIndex).toBe(2);
    controller.handleKeyDown(key('ArrowDown'));
    expect(controller.getState().activeIndex).toBe(0);
  });

  it('C-K1: ArrowDown from no active option in an open listbox goes to the first', async () => {
    const { controller, client } = await connected();
    await answered(controller, client, 'w', ['a', 'b']);
    expect(controller.getState()).toMatchObject({ expanded: true, activeIndex: -1 });
    controller.handleKeyDown(key('ArrowDown'));
    expect(controller.getState().activeIndex).toBe(0);
  });

  it('C-K1: ArrowDown without results, or with Ctrl or Meta, is not handled', async () => {
    const { controller, client } = await connected();
    expect(controller.handleKeyDown(key('ArrowDown'))).toBe(false);
    await answered(controller, client, 'w', ['a']);
    expect(controller.handleKeyDown(key('ArrowDown', { ctrlKey: true }))).toBe(false);
    expect(controller.handleKeyDown(key('ArrowDown', { metaKey: true }))).toBe(false);
    expect(controller.getState().activeIndex).toBe(-1);
  });

  it('C-K2: ArrowUp expands to the last option, moves up, and wraps', async () => {
    const { controller, client } = await connected();
    await answered(controller, client, 'w', ['a', 'b', 'c']);
    controller.setExpanded(false);
    expect(controller.handleKeyDown(key('ArrowUp'))).toBe(true);
    expect(controller.getState()).toMatchObject({ expanded: true, activeIndex: 2 });
    controller.handleKeyDown(key('ArrowUp'));
    expect(controller.getState().activeIndex).toBe(1);
    controller.setActiveIndex(0);
    controller.handleKeyDown(key('ArrowUp'));
    expect(controller.getState().activeIndex).toBe(2);
    controller.setActiveIndex(-1);
    controller.setExpanded(true);
    controller.handleKeyDown(key('ArrowUp'));
    expect(controller.getState().activeIndex).toBe(2);
    expect(controller.handleKeyDown(key('ArrowUp', { altKey: true }))).toBe(false);
  });

  it('C-K3: Alt+ArrowDown expands without activating an option', async () => {
    const { controller, client } = await connected();
    await answered(controller, client, 'w', ['a', 'b']);
    controller.setExpanded(false);
    expect(controller.handleKeyDown(key('ArrowDown', { altKey: true }))).toBe(true);
    expect(controller.getState()).toMatchObject({ expanded: true, activeIndex: -1 });
    // Already expanded, or nothing to show: not handled.
    expect(controller.handleKeyDown(key('ArrowDown', { altKey: true }))).toBe(false);
    controller.setQuery('');
    expect(controller.handleKeyDown(key('ArrowDown', { altKey: true }))).toBe(false);
  });

  it('C-K4: Enter on the active option selects it and collapses', async () => {
    const onSelect = vi.fn<(s: SearchSelection) => void>();
    const { controller, client } = await connected({ onSelect });
    await answered(controller, client, 'w', ['a', 'b']);
    controller.handleKeyDown(key('ArrowDown'));
    controller.handleKeyDown(key('ArrowDown'));
    expect(controller.handleKeyDown(key('Enter'))).toBe(true);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0]?.[0]).toMatchObject({ index: 1, href: '/docs/b' });
    expect(controller.getState()).toMatchObject({ expanded: false, activeIndex: -1, query: 'w' });
  });

  it('C-K5: Enter without an active option submits', async () => {
    const onSubmit = vi.fn();
    const onSelect = vi.fn();
    const { controller, client } = await connected({ onSubmit, onSelect });
    await answered(controller, client, 'w', ['a']);
    expect(controller.handleKeyDown(key('Enter'))).toBe(true);
    expect(onSubmit).toHaveBeenCalledWith('w');
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('C-K6: Escape collapses first, then clears the query, then is not handled', async () => {
    const onQueryChange = vi.fn();
    const { controller, client } = await connected({ onQueryChange });
    await answered(controller, client, 'w', ['a']);
    controller.handleKeyDown(key('ArrowDown'));
    expect(controller.handleKeyDown(key('Escape'))).toBe(true);
    expect(controller.getState()).toMatchObject({ expanded: false, activeIndex: -1, query: 'w' });
    expect(controller.handleKeyDown(key('Escape'))).toBe(true);
    expect(controller.getState()).toMatchObject({ query: '', results: [], status: 'idle' });
    expect(onQueryChange).toHaveBeenLastCalledWith('');
    expect(controller.handleKeyDown(key('Escape'))).toBe(false);
  });

  it('C-K7: Tab collapses without selecting and is not handled', async () => {
    const onSelect = vi.fn();
    const { controller, client } = await connected({ onSelect });
    await answered(controller, client, 'w', ['a']);
    controller.handleKeyDown(key('ArrowDown'));
    expect(controller.handleKeyDown(key('Tab'))).toBe(false);
    expect(controller.handleKeyDown(key('Tab', { shiftKey: true }))).toBe(false);
    expect(controller.getState()).toMatchObject({ expanded: false, activeIndex: -1 });
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('C-K8: caret keys, paging keys, and characters are left to the input', async () => {
    const { controller, client } = await connected();
    await answered(controller, client, 'w', ['a', 'b']);
    controller.handleKeyDown(key('ArrowDown'));
    const before = controller.getState();
    for (const k of ['Home', 'End', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'a', ' ']) {
      expect(controller.handleKeyDown(key(k)), k).toBe(false);
    }
    expect(controller.getState()).toBe(before);
  });

  it('C-K8: keys of an IME composition are never handled, so Enter there never selects', async () => {
    const onSelect = vi.fn();
    const onSubmit = vi.fn();
    const { controller, client } = await connected({ onSelect, onSubmit });
    await answered(controller, client, 'w', ['a']);
    controller.handleKeyDown(key('ArrowDown'));
    expect(controller.handleKeyDown(key('Enter', { isComposing: true }))).toBe(false);
    expect(controller.handleKeyDown(key('Enter', { keyCode: 229 }))).toBe(false);
    expect(controller.handleKeyDown(key('ArrowDown', { isComposing: true }))).toBe(false);
    expect(onSelect).not.toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(controller.getState().activeIndex).toBe(0);
  });
});

describe('combobox state, ids, and ARIA attributes (C-A)', () => {
  it('typing expands; a "no results" answer and an error also have something to show', async () => {
    const { controller, client } = await connected();
    controller.setQuery('zzz');
    expect(controller.getState().expanded).toBe(false); // nothing to show yet
    client.last.resolve(response('zzz', []));
    await settle();
    expect(controller.getState()).toMatchObject({ expanded: true, status: 'ready', total: 0 });
    controller.setQuery('bad');
    client.last.reject(new YourSearchError('QUERY_INVALID', 'x'));
    await settle();
    expect(controller.getState()).toMatchObject({ expanded: true, status: 'error' });
    controller.setQuery('');
    expect(controller.getState().expanded).toBe(false);
  });

  it('setActiveIndex clamps, shows the listbox, and -1 clears', async () => {
    const { controller, client } = await connected();
    await answered(controller, client, 'w', ['a', 'b']);
    controller.setExpanded(false);
    controller.setActiveIndex(9);
    expect(controller.getState()).toMatchObject({ expanded: true, activeIndex: 1 });
    controller.setActiveIndex(-1);
    expect(controller.getState().activeIndex).toBe(-1);
    controller.setActiveIndex(1.5);
    expect(controller.getState().activeIndex).toBe(-1);
  });

  it('new results reset the active option', async () => {
    const { controller, client } = await connected();
    await answered(controller, client, 'w', ['a', 'b']);
    controller.handleKeyDown(key('ArrowDown'));
    controller.setQuery('wo');
    expect(controller.getState().activeIndex).toBe(-1);
    client.last.resolve(response('wo', ['c']));
    await settle();
    expect(controller.getState().activeIndex).toBe(-1);
  });

  it('C-A1: attributes in every state', async () => {
    const { controller, client } = await connected({ idPrefix: 'p' });
    expect(controller.getComboboxAttributes()).toEqual({
      id: 'p-input',
      role: 'combobox',
      'aria-expanded': 'false',
      'aria-controls': 'p-listbox',
      'aria-autocomplete': 'list',
      autocomplete: 'off',
    });
    controller.setQuery('w');
    expect(controller.getListboxAttributes()).toEqual({
      id: 'p-listbox',
      role: 'listbox',
      'aria-busy': 'true',
    });
    client.last.resolve({ ...response('w', ['a', 'b']), total: 57 });
    await settle();
    expect(controller.getListboxAttributes()['aria-busy']).toBe('false');
    controller.handleKeyDown(key('ArrowDown'));
    expect(controller.getComboboxAttributes()).toMatchObject({
      'aria-expanded': 'true',
      'aria-activedescendant': 'p-option-0',
    });
    expect(controller.getOptionAttributes(0)).toEqual({
      id: 'p-option-0',
      role: 'option',
      'aria-selected': 'true',
      'aria-posinset': '1',
      'aria-setsize': '57',
    });
    expect(controller.getOptionAttributes(1)).toMatchObject({
      'aria-selected': 'false',
      'aria-posinset': '2',
    });
    controller.handleKeyDown(key('Escape'));
    expect('aria-activedescendant' in controller.getComboboxAttributes()).toBe(false);
  });

  it('C-A1: the listbox is busy while the index loads', async () => {
    const client = new FakeClient(IDLE);
    const { controller } = await connected({}, client);
    controller.setQuery('w');
    client.setState(LOADING);
    expect(controller.getListboxAttributes()['aria-busy']).toBe('true');
  });

  it('C-A2: ids come from the prefix and are unique per controller', () => {
    const a = createSearchController({ idPrefix: 'r1' });
    expect(a.ids).toMatchObject({
      combobox: 'r1-input',
      listbox: 'r1-listbox',
      status: 'r1-status',
    });
    expect(a.ids.option(3)).toBe('r1-option-3');
    const x = createSearchController();
    const y = createSearchController();
    expect(x.ids.combobox).not.toBe(y.ids.combobox);
    expect(x.ids.combobox).toMatch(/^ys-\d+-input$/);
    expect(() => createSearchController({ idPrefix: '' })).toThrow(TypeError);
    expect(() => createSearchController({ idPrefix: 'a b' })).toThrow(TypeError);
  });

  it('C-A3: results are announced once they stay unchanged for the delay', async () => {
    const { controller, client } = await connected();
    await answered(controller, client, 'w', ['a', 'b'], { total: 12 });
    expect(controller.getState().announcement).toBeNull();
    vi.advanceTimersByTime(ANNOUNCEMENT_DELAY_MS - 1);
    expect(controller.getState().announcement).toBeNull();
    vi.advanceTimersByTime(1);
    expect(controller.getState().announcement).toMatchObject({
      kind: 'results',
      total: 12,
      query: 'w',
      relaxed: false,
    });
  });

  it('C-A3: a newer query cancels the pending announcement', async () => {
    const { controller, client } = await connected();
    await answered(controller, client, 'w', ['a']);
    vi.advanceTimersByTime(ANNOUNCEMENT_DELAY_MS / 2);
    controller.setQuery('wo');
    vi.advanceTimersByTime(ANNOUNCEMENT_DELAY_MS);
    expect(controller.getState().announcement).toBeNull();
    client.last.resolve(response('wo', ['b', 'c']));
    await settle();
    vi.advanceTimersByTime(ANNOUNCEMENT_DELAY_MS);
    expect(controller.getState().announcement).toMatchObject({ kind: 'results', query: 'wo' });
  });

  it('C-A3: the same results are not announced twice; new results with the same count get a new id', async () => {
    const { controller, client } = await connected();
    await answered(controller, client, 'w', ['a']);
    vi.advanceTimersByTime(ANNOUNCEMENT_DELAY_MS);
    const first = controller.getState().announcement;
    controller.setQuery('wx');
    controller.setQuery('w'); // back to the completed key: deduped
    vi.advanceTimersByTime(ANNOUNCEMENT_DELAY_MS);
    expect(controller.getState().announcement).toBe(first);
    await answered(controller, client, 'v', ['b']);
    vi.advanceTimersByTime(ANNOUNCEMENT_DELAY_MS);
    const second = controller.getState().announcement;
    expect(second).toMatchObject({ kind: 'results', total: 1, query: 'v' });
    expect(second?.id).not.toBe(first?.id);
  });

  it('C-A3: loading is announced once per load, only with a pending query', async () => {
    const client = new FakeClient(IDLE);
    const { controller } = await connected({}, client);
    controller.activate(); // a silent preload on focus
    client.setState(LOADING);
    expect(controller.getState().announcement).toBeNull();
    controller.setQuery('w');
    expect(controller.getState().announcement).toMatchObject({ kind: 'loading' });
    const loading = controller.getState().announcement;
    controller.setQuery('wo');
    expect(controller.getState().announcement).toBe(loading);
  });

  it('C-A3: errors are announced at once, and each error only once', async () => {
    const { controller, client } = await connected();
    await answered(controller, client, 'w', ['a']);
    vi.advanceTimersByTime(ANNOUNCEMENT_DELAY_MS / 2);
    client.setState(errorState('INDEX_INTEGRITY_FAILED', true));
    const announcement = controller.getState().announcement;
    expect(announcement).toMatchObject({
      kind: 'error',
      error: { scope: 'index', code: 'INDEX_INTEGRITY_FAILED' },
    });
    vi.advanceTimersByTime(ANNOUNCEMENT_DELAY_MS);
    expect(controller.getState().announcement).toBe(announcement); // the results timer was dropped
    controller.setQuery('wo');
    expect(controller.getState().announcement).toBe(announcement);
  });
});

describe('filters and facets (C-F)', () => {
  it('C-F1: filter changes search at once from page 1 with canonical filters', async () => {
    const { controller, client } = await connected({ debounceMs: 120 });
    controller.setQuery('w', { immediate: true });
    client.last.resolve({ ...response('w', ['a', 'b']), total: 30 });
    await settle();
    controller.handleKeyDown(key('ArrowDown'));
    controller.toggleFilter('tags', 'react');
    expect(client.calls).toHaveLength(2);
    expect(client.last.request).toEqual({ q: 'w', filters: { tags: ['react'] }, facets: false });
    expect(controller.getState().activeIndex).toBe(-1);
    controller.setFilter('type', ['post', 'doc', 'post']);
    expect(client.last.request.filters).toEqual({ tags: ['react'], type: ['doc', 'post'] });
    expect(controller.getState().filters).toEqual({ tags: ['react'], type: ['doc', 'post'] });
    expect(Object.isFrozen(controller.getState().filters)).toBe(true);
  });

  it('C-F1: toggling twice removes the value; equal selections send nothing', async () => {
    const { controller, client } = await connected();
    controller.setQuery('w');
    controller.toggleFilter('type', 'doc');
    controller.toggleFilter('type', 'doc');
    expect(client.last.request).toEqual({ q: 'w', facets: false });
    const calls = client.calls.length;
    controller.setFilter('type', []);
    controller.clearFilters();
    expect(client.calls).toHaveLength(calls);
    controller.setFilter('type', ['b', 'a']);
    controller.setFilter('type', ['a', 'b', 'a']);
    expect(client.calls).toHaveLength(calls + 1);
    controller.clearFilters();
    expect(controller.getState().filters).toEqual({});
    expect(client.last.request).toEqual({ q: 'w', facets: false });
  });

  it('C-F1: filters without query text send nothing', async () => {
    const { controller, client } = await connected();
    controller.toggleFilter('type', 'doc');
    expect(client.calls).toHaveLength(0);
    expect(controller.getState()).toMatchObject({ filters: { type: ['doc'] }, status: 'idle' });
    controller.setQuery('w');
    expect(client.last.request).toEqual({ q: 'w', filters: { type: ['doc'] }, facets: false });
  });

  it('C-F1: invalid filters throw TypeError', () => {
    const controller = createSearchController();
    expect(() => {
      controller.setFilter('type', 'doc' as unknown as string[]);
    }).toThrow(TypeError);
    expect(() => {
      controller.setFilter('type', [1] as unknown as string[]);
    }).toThrow(TypeError);
    expect(() => createSearchController({ initialFilters: [] as never })).toThrow(TypeError);
    expect(() => createSearchController({ facets: 'yes' as unknown as boolean })).toThrow(
      TypeError,
    );
  });

  it('C-F2: facets are requested only when enabled, and passed through as returned', async () => {
    const { controller, client } = await connected({ facets: true });
    controller.setQuery('w');
    expect(client.last.request.facets).toBe(true);
    const facets = {
      type: [
        { value: 'doc', count: 4 },
        { value: 'post', count: 0 },
      ],
    };
    client.last.resolve({ ...response('w', ['a']), facets });
    await settle();
    expect(controller.getState().facets).toBe(facets);
  });

  it('initial filters and query are used for the first search', async () => {
    const client = new FakeClient();
    const controller = createSearchController({
      initialQuery: 'w',
      initialFilters: { type: ['doc'] },
    });
    controller.connect(client);
    await settle();
    expect(client.last.request).toEqual({ q: 'w', filters: { type: ['doc'] }, facets: false });
    expect(controller.getState().filters).toEqual({ type: ['doc'] });
  });

  it('a query error for an unknown filter field stays in query scope', async () => {
    const { controller, client } = await connected();
    controller.setQuery('w');
    controller.toggleFilter('metadata.nope', 'x');
    client.last.reject(new YourSearchError('QUERY_INVALID', 'filters.metadata.nope'));
    await settle();
    expect(controller.getState().error).toMatchObject({ scope: 'query', code: 'QUERY_INVALID' });
    controller.clearFilters();
    expect(controller.getState().error).toBeNull();
  });
});

describe('pagination (C-P)', () => {
  it('C-P1: loadMore appends the next page and keeps the active option', async () => {
    const { controller, client } = await connected({ pageSize: 2 });
    await answered(controller, client, 'w', ['a', 'b'], { total: 5 });
    expect(controller.getState().hasMore).toBe(true);
    controller.handleKeyDown(key('ArrowDown'));
    controller.handleKeyDown(key('ArrowDown'));
    controller.loadMore();
    controller.loadMore(); // already on its way
    expect(client.calls).toHaveLength(2);
    expect(client.last.request).toEqual({ q: 'w', offset: 2, limit: 2, facets: false });
    expect(controller.getState().status).toBe('searching');
    client.last.resolve({ ...response('w', ['c', 'd']), total: 5 });
    await settle();
    expect(controller.getState().results.map((r) => r.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(controller.getState()).toMatchObject({ activeIndex: 1, hasMore: true, status: 'ready' });
    controller.loadMore();
    client.last.resolve({ ...response('w', ['e']), total: 5 });
    await settle();
    expect(controller.getState()).toMatchObject({ hasMore: false, total: 5 });
    controller.loadMore();
    expect(client.calls).toHaveLength(3);
  });

  it('C-P1: hasMore respects maxOffset', async () => {
    const { controller, client } = await connected({ maxOffset: 2 });
    await answered(controller, client, 'w', ['a', 'b'], { total: 9 });
    expect(controller.getState().hasMore).toBe(true); // offset 2 is allowed
    controller.loadMore();
    client.last.resolve({ ...response('w', ['c', 'd']), total: 9 });
    await settle();
    expect(controller.getState().hasMore).toBe(false); // offset 4 would exceed 2
  });

  it('C-P1: hasMore is false while the query differs from the results', async () => {
    const { controller, client } = await connected({ debounceMs: 120 });
    controller.setQuery('w', { immediate: true });
    client.last.resolve({ ...response('w', ['a']), total: 3 });
    await settle();
    controller.setQuery('wo');
    expect(controller.getState().hasMore).toBe(false);
    controller.loadMore();
    expect(client.calls).toHaveLength(1);
  });

  it('C-P2: a page from another index build is discarded and page 1 is searched again', async () => {
    const { controller, client } = await connected({ pageSize: 2 });
    await answered(controller, client, 'w', ['a', 'b'], { total: 4 });
    controller.loadMore();
    client.last.resolve({ ...response('w', ['c', 'd'], 'build-2'), total: 4 });
    await settle();
    expect(client.calls).toHaveLength(3);
    expect(client.last.request).toEqual({ q: 'w', limit: 2, facets: false });
    expect(controller.getState().results.map((r) => r.id)).toEqual(['a', 'b']);
    client.last.resolve({ ...response('w', ['x', 'y'], 'build-2'), total: 4 });
    await settle();
    expect(controller.getState().results.map((r) => r.id)).toEqual(['x', 'y']);
  });

  it('C-P3: typing during "load more" supersedes it; the page is never applied', async () => {
    const { controller, client } = await connected({ pageSize: 2 });
    client.rejectOnAbort = false;
    await answered(controller, client, 'w', ['a', 'b'], { total: 4 });
    controller.loadMore();
    const page = client.last;
    controller.setQuery('wo');
    expect(page.signal?.aborted).toBe(true);
    page.resolve({ ...response('w', ['c', 'd']), total: 4 });
    client.last.resolve(response('wo', ['z']));
    await settle();
    expect(controller.getState().results.map((r) => r.id)).toEqual(['z']);
  });

  it('a failed page is retried as that page', async () => {
    const { controller, client } = await connected({ pageSize: 2 });
    await answered(controller, client, 'w', ['a', 'b'], { total: 4 });
    controller.loadMore();
    client.last.reject(new SearchClientError('INDEX_FETCH_FAILED', 'chunk', { retryable: true }));
    await settle();
    expect(controller.getState()).toMatchObject({ status: 'error', error: { scope: 'query' } });
    expect(controller.getState().results).toHaveLength(2);
    controller.retry();
    expect(client.last.request).toEqual({ q: 'w', offset: 2, limit: 2, facets: false });
  });

  it('C-L9: an interrupted "load more" is not sent again on reconnect', async () => {
    const { controller, client, disconnect } = await connected({ pageSize: 2 });
    await answered(controller, client, 'w', ['a', 'b'], { total: 4 });
    controller.loadMore();
    disconnect();
    controller.connect(client);
    await settle();
    expect(client.calls).toHaveLength(2);
    expect(controller.getState()).toMatchObject({ hasMore: true, status: 'ready' });
    expect(controller.getState().results).toHaveLength(2);
  });

  it('C-E4: losing the generation makes hasMore false', async () => {
    const { controller, client } = await connected();
    await answered(controller, client, 'w', ['a'], { total: 3 });
    expect(controller.getState().hasMore).toBe(true);
    client.setState(errorState('INDEX_INTEGRITY_FAILED', true));
    expect(controller.getState().hasMore).toBe(false);
    client.setState(READY);
    expect(controller.getState().hasMore).toBe(true);
  });
});

describe('selection (C-S)', () => {
  it('C-S1: onSelect gets the safe href; the listbox collapses and the query stays', async () => {
    const onSelect = vi.fn<(s: SearchSelection) => void>();
    const { controller, client } = await connected({ onSelect });
    const withHeading = {
      ...result('h'),
      bestHeading: { text: 'Usage', anchor: 'usage', url: '/docs/h#usage' },
    };
    const unsafe = {
      ...result('u'),
      document: { ...result('u').document, url: 'javascript:alert(1)' },
    };
    controller.setQuery('w');
    client.last.resolve({
      ...response('w', []),
      total: 3,
      results: [result('a'), withHeading, unsafe],
    });
    await settle();
    controller.select(0);
    controller.select(1);
    controller.select(2);
    controller.select(3); // out of range: nothing
    controller.select(-1);
    expect(onSelect.mock.calls.map((c) => c[0].href)).toEqual([
      '/docs/a',
      '/docs/h#usage',
      undefined,
    ]);
    expect(onSelect.mock.calls[1]?.[0]).toMatchObject({ index: 1, result: withHeading });
    expect(controller.getState()).toMatchObject({ expanded: false, activeIndex: -1, query: 'w' });
  });

  it('C-S2: modifiers from Enter are passed through; select() defaults to none', async () => {
    const onSelect = vi.fn<(s: SearchSelection) => void>();
    const { controller, client } = await connected({ onSelect });
    await answered(controller, client, 'w', ['a']);
    for (const mods of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }]) {
      controller.handleKeyDown(key('ArrowDown'));
      controller.handleKeyDown(key('Enter', mods));
    }
    controller.select(0);
    expect(onSelect.mock.calls.map((c) => c[0].modifiers)).toEqual([
      { ctrlKey: true, metaKey: false, shiftKey: false },
      { ctrlKey: false, metaKey: true, shiftKey: false },
      { ctrlKey: false, metaKey: false, shiftKey: true },
      { ctrlKey: false, metaKey: false, shiftKey: false },
    ]);
  });

  it('selecting works without an onSelect (the binding navigates)', async () => {
    const { controller, client } = await connected();
    await answered(controller, client, 'w', ['a']);
    controller.handleKeyDown(key('ArrowDown'));
    expect(controller.handleKeyDown(key('Enter'))).toBe(true);
    expect(controller.getState().expanded).toBe(false);
  });
});

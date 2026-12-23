/**
 * The React bindings in Node, with no DOM (M4 planning review section 11.5): server
 * rendering of the provider, the hooks, and Highlight (S-1), the Node part of R-8 (text that
 * looks like markup stays text), the server behaviour of useSearchClient (R-16 (a): the
 * factory never runs on the server), and importing the built entries without DOM globals
 * (S-2). Browser behaviour (effects, StrictMode) is covered by the Playwright suite (e2e/).
 */
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { HighlightRange } from '@yoursearch/core';
import { createElement, Fragment, type ReactNode } from 'react';
import { renderToStaticMarkup, renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SearchUiError } from '../src/controller/index.ts';
import { useSearchMessages } from '../src/react/hooks.ts';
import {
  Highlight,
  SearchBox,
  SearchDialog,
  SearchFilters,
  SearchProvider,
  SearchResults,
  useSearchClient,
  useSearchController,
  useSearchState,
  type SearchProviderProps,
} from '../src/react/index.ts';
import { DEFAULT_MESSAGES, resolveMessages } from '../src/react/messages.ts';
import { FakeClient } from './fake-client.ts';

const packageDir = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Browser globals the bindings must not read while rendering on the server. */
const BROWSER_GLOBALS = [
  'window',
  'document',
  'navigator',
  'location',
  'self',
  'history',
  'localStorage',
  'sessionStorage',
  'matchMedia',
  'requestAnimationFrame',
  'requestIdleCallback',
] as const;

/** A stack frame in this package's source (not React's own feature checks). */
const OUR_SOURCE = /packages[\\/]ui[\\/]src[\\/]/;

/**
 * Replace each browser global with a getter that records reads from this package's source.
 * Node 22 has `navigator`; the others do not exist. Returns the restore function.
 */
function trapGlobals(reads: string[]): () => void {
  const saved = new Map<string, PropertyDescriptor | undefined>();
  for (const name of BROWSER_GLOBALS) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
    saved.set(name, descriptor);
    const original: unknown =
      descriptor === undefined
        ? undefined
        : 'value' in descriptor
          ? descriptor.value
          : descriptor.get?.call(globalThis);
    Object.defineProperty(globalThis, name, {
      configurable: true,
      get() {
        if (OUR_SOURCE.test(new Error().stack ?? '')) reads.push(name);
        return original;
      },
    });
  }
  return () => {
    for (const [name, descriptor] of saved) {
      if (descriptor === undefined) Reflect.deleteProperty(globalThis, name);
      else Object.defineProperty(globalThis, name, descriptor);
    }
  };
}

let reads: string[] = [];
let restore: (() => void) | undefined;
let consoleError: ReturnType<typeof vi.spyOn>;
let consoleWarn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  reads = [];
  restore = trapGlobals(reads);
  consoleError = vi.spyOn(console, 'error');
  consoleWarn = vi.spyOn(console, 'warn');
});

afterEach(() => {
  restore?.();
  restore = undefined;
  // React reports server-rendering problems (for example a layout effect) on the console.
  expect(consoleError).not.toHaveBeenCalled();
  expect(consoleWarn).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});

const h = createElement;

/** Renders what the hooks return as plain markup. */
function Probe(): ReactNode {
  const controller = useSearchController();
  const query = useSearchState((s) => s.query);
  const status = useSearchState((s) => s.status);
  const expanded = useSearchState((s) => s.expanded);
  const messages = useSearchMessages();
  return h('output', {
    'data-status-id': controller.ids.status,
    'data-query': query,
    'data-status': status,
    'data-expanded': String(expanded),
    'aria-label': messages.inputLabel,
  });
}

const TITLE = 'Worker <b>execution</b> & "fallback"';
const TITLE_RANGES: readonly HighlightRange[] = [
  [0, 3],
  [7, 10],
];

const FIELDS = [{ field: 'type', label: 'Type' }] as const;

/** Every component under one provider: inline (box, filters, results) or in the dialog. */
function page(
  props: Partial<SearchProviderProps> = {},
  layout: 'inline' | 'dialog' = 'inline',
): ReactNode {
  return h(
    SearchProvider,
    { client: null, initialQuery: 'worker', facets: true, ...props },
    h(Probe),
    h(Highlight, { text: TITLE, ranges: TITLE_RANGES, className: 'ys-result-title' }),
    ...(layout === 'inline'
      ? [h(SearchBox), h(SearchFilters, { fields: FIELDS }), h(SearchResults)]
      : [h(SearchDialog, { filters: FIELDS })]),
  );
}

describe('S-1: server rendering with client null', () => {
  it('renders the provider, the hooks, and Highlight without reading browser globals', () => {
    const html = renderToString(page());
    expect(reads).toEqual([]);
    expect(html).toContain('data-query="worker"');
    expect(html).toContain('data-status="idle"');
    expect(html).toContain('data-expanded="false"');
    expect(html).toContain('aria-label="Search"');
    expect(html).toContain('<mark class="ys-highlight">Wor</mark>');
  });

  for (const layout of ['inline', 'dialog'] as const) {
    it(`renders the ${layout} components closed and empty`, () => {
      const html = renderToString(page({}, layout));
      expect(reads).toEqual([]);
      expect(html.match(/role="combobox"/g)).toHaveLength(1);
      expect(html).toMatch(/<input[^>]*aria-expanded="false"/);
      expect(html).not.toContain('aria-activedescendant');
      expect(html).toMatch(/<input[^>]*value="worker"/);
      expect(html).toMatch(/<ul[^>]*role="listbox"[^>]*aria-busy="false"/);
      expect(html).toContain('role="status"></div>');
      // No facets on the server: no filter fieldset.
      expect(html).not.toContain('<fieldset');
      const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
      expect(ids.length).toBeGreaterThanOrEqual(3);
      expect(new Set(ids).size).toBe(ids.length);
      expect(renderToString(page({}, layout))).toBe(html);
      expect(html).not.toMatch(/ style=/);
      if (layout === 'inline') {
        // Collapsed: the panel is hidden.
        expect(html).toMatch(/<div[^>]*class="ys-results-panel"[^>]*hidden/);
      } else {
        // The dialog is rendered closed: an open attribute would make it non-modal (section 6.5).
        expect(html).toMatch(/<dialog[^>]*aria-labelledby="[^"]+"/);
        expect(html).not.toMatch(/<dialog[^>]* open/);
        // The shortcut label depends on the platform: rendered only after mount.
        expect(html).not.toContain('<kbd');
      }
    });
  }

  it('is deterministic and has no inline style attributes', () => {
    const first = renderToString(page());
    expect(renderToString(page())).toBe(first);
    expect(first).not.toMatch(/\sstyle=/);
  });

  it('takes element ids from useId, unique per provider', () => {
    const html = renderToString(h(Fragment, null, page(), page()));
    const ids = [...html.matchAll(/<output data-status-id="([^"]+)"/g)].map((m) => m[1] ?? '');
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    for (const id of ids) expect(id).toMatch(/-status$/);
  });

  it('never connects, so a client passed on the server is not used', () => {
    const client = new FakeClient();
    const html = renderToString(page({ client }));
    expect(html).toContain('data-status="idle"');
    expect(client.calls).toEqual([]);
    expect(client.listenerCount).toBe(0);
    expect(client.preloads).toBe(0);
  });

  it('uses the messages prop over the defaults', () => {
    const html = renderToString(page({ messages: { inputLabel: 'Suche' } }));
    expect(html).toContain('aria-label="Suche"');
  });

  it('hooks outside a provider throw a clear error', () => {
    // React logs the render error on the console before rethrowing it.
    consoleError.mockImplementation(() => undefined);
    expect(() => renderToString(h(Probe))).toThrow(
      'useSearchController must be used inside a <SearchProvider>',
    );
    consoleError.mockReset();
  });
});

describe('R-16 (a) on the server: useSearchClient', () => {
  it('never calls the factory during server rendering and returns null', () => {
    const factory = vi.fn(() => Object.assign(new FakeClient(), { destroy: vi.fn() }));
    let seen: unknown = 'unset';
    function Owner(): ReactNode {
      seen = useSearchClient(factory);
      return null;
    }
    renderToString(h(Owner));
    expect(factory).not.toHaveBeenCalled();
    expect(seen).toBeNull();
  });
});

describe('R-8 (Node part): Highlight renders text, never markup', () => {
  const text = '<img src=x onerror="alert(1)"> and <script>run()</script>';

  it('escapes text that looks like markup and marks each merged range once', () => {
    const ranges: HighlightRange[] = [
      [0, 4],
      [2, 8], // overlaps the first: one <mark>
      [35, 42], // "<script"
      [42, 42], // empty: dropped
    ];
    const html = renderToStaticMarkup(h(Highlight, { text, ranges }));
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<script');
    expect(html.match(/<mark class="ys-highlight">/g)).toHaveLength(2);
    expect(html).toBe(
      '<span><mark class="ys-highlight">&lt;img src</mark>=x onerror=&quot;alert(1)&quot;&gt; and ' +
        '<mark class="ys-highlight">&lt;script</mark>&gt;run()&lt;/script&gt;</span>',
    );
  });

  it('renders the text unchanged when there are no ranges', () => {
    const html = renderToStaticMarkup(h(Highlight, { text: 'a < b', ranges: [], className: 'x' }));
    expect(html).toBe('<span class="x">a &lt; b</span>');
  });
});

describe('messages', () => {
  const error = (scope: 'index' | 'query'): SearchUiError => ({
    scope,
    code: 'INDEX_FETCH_FAILED',
    message: 'm',
    retryable: true,
  });

  it('formats the default announcements', () => {
    expect(DEFAULT_MESSAGES.results(1, 'worker', false)).toBe('1 result for "worker"');
    expect(DEFAULT_MESSAGES.results(12, 'worker run', true)).toBe(
      '12 results with some of the words in "worker run"',
    );
    expect(DEFAULT_MESSAGES.noResults('zzz')).toBe('No results for "zzz"');
    expect(DEFAULT_MESSAGES.error(error('index'))).toBe('Search is not available right now.');
    expect(DEFAULT_MESSAGES.error(error('query'))).toBe('This search could not be completed.');
  });

  it('merges defined overrides only, and returns the frozen defaults without any', () => {
    expect(resolveMessages(undefined)).toBe(DEFAULT_MESSAGES);
    const merged = resolveMessages({ retry: 'Retry', close: undefined } as never);
    expect(merged.retry).toBe('Retry');
    expect(merged.close).toBe('Close');
    expect(Object.isFrozen(merged)).toBe(true);
  });
});

describe('S-2: importing the built entries in Node without DOM globals', () => {
  it('imports ui/controller and ui/react by their package names', () => {
    const script = [
      "for (const name of ['window', 'document', 'navigator', 'location', 'self']) {",
      '  Reflect.deleteProperty(globalThis, name);',
      "  if (name in globalThis) throw new Error('could not remove ' + name);",
      '}',
      "const controller = await import('@yoursearch/ui/controller');",
      "const react = await import('@yoursearch/ui/react');",
      'console.log(JSON.stringify([Object.keys(controller).sort(), Object.keys(react).sort()]));',
    ].join('\n');
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: packageDir,
      encoding: 'utf8',
    });
    expect(run.stderr).toBe('');
    expect(run.status).toBe(0);
    const [controllerKeys, reactKeys] = JSON.parse(run.stdout) as [string[], string[]];
    expect(controllerKeys).toContain('createSearchController');
    expect(reactKeys).toEqual([
      'Highlight',
      'SearchBox',
      'SearchDialog',
      'SearchFilters',
      'SearchProvider',
      'SearchResults',
      'useSearchClient',
      'useSearchController',
      'useSearchState',
    ]);
  });
});

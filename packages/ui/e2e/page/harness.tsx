/**
 * The in-page harness for the ui Playwright suites. e2e/fixtures.ts bundles it with esbuild
 * twice, once with React 19 and once with React 18.3 (the R-15 lane), in development mode so
 * that StrictMode replays effects. It renders the built bindings (dist/react) and loads the
 * built standalone runtime client from /runtime/client.js, as a page without a bundler
 * would, so the Worker path is real.
 *
 * `window.harness` mounts scenarios and exposes a log of what happened, in order: renders
 * and commits with the client each saw, factory calls, destroy() calls, the searches that
 * reached each client with how they settled, selections, option-row and filter renders,
 * every text put into a status region, Ctrl/⌘+K key events, and CSP violations.
 */
import {
  Component,
  Profiler,
  StrictMode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  version,
  type ErrorInfo,
  type ReactNode,
} from 'react';
import { flushSync } from 'react-dom';
import { createRoot, hydrateRoot, type Root } from 'react-dom/client';
import type { HighlightRange, SearchResult } from '@yoursearch/core';
import type * as Runtime from '@yoursearch/runtime-browser';

import type {
  SearchClientLike,
  SearchController,
  SearchSelection,
} from '../../dist/controller/index.js';
import {
  Highlight,
  SearchBox,
  SearchDialog,
  SearchFilters,
  SearchProvider,
  SearchResults,
  type ResultContent,
  useSearchClient,
  useSearchController,
  useSearchState,
} from '../../dist/react/index.js';
import { FILTER_FIELDS, HydrationApp } from './hydration-app.tsx';

const runtime = (await import(new URL('/runtime/client.js', location.href).href)) as typeof Runtime;

export type LogEntry =
  | { readonly type: 'render' | 'commit'; readonly client: number | null }
  | { readonly type: 'factory' | 'destroy' | 'preload'; readonly client: number }
  | { readonly type: 'search'; readonly client: number; readonly q: string }
  | {
      readonly type: 'settled';
      readonly client: number;
      readonly q: string;
      readonly outcome: string;
    }
  | { readonly type: 'probe'; readonly name: string; readonly value: unknown }
  | { readonly type: 'boundary'; readonly message: string }
  | {
      readonly type: 'select';
      readonly index: number;
      readonly href: string | undefined;
      readonly ctrlKey: boolean;
      readonly metaKey: boolean;
      readonly shiftKey: boolean;
    }
  | { readonly type: 'row'; readonly index: number; readonly active: boolean }
  | { readonly type: 'profile'; readonly id: string }
  | { readonly type: 'status'; readonly region: string; readonly text: string }
  | { readonly type: 'open'; readonly open: boolean }
  | { readonly type: 'shortcut'; readonly defaultPrevented: boolean }
  | { readonly type: 'csp'; readonly directive: string; readonly blocked: string }
  | { readonly type: 'recoverable'; readonly message: string };

export interface MountSpec {
  /**
   * `search`: useSearchClient + SearchProvider. `state`: a provider without a client and
   * selector probes. `inline`: SearchBox, SearchResults, and SearchFilters. `dialog`: an
   * unrelated input and SearchDialog. `multi`: two providers, each with SearchBox and
   * SearchResults, with their own clients or one shared client.
   */
  readonly scenario: 'search' | 'state' | 'highlight' | 'inline' | 'dialog' | 'multi';
  readonly strict: boolean;
  /** `search`: the provider's initialQuery. */
  readonly query?: string;
  /** `search`: the factory throws instead of creating a client. */
  readonly throws?: boolean;
  /** `highlight`: the text and ranges. */
  readonly text?: string;
  readonly ranges?: readonly HighlightRange[];
  /**
   * `log`: an onSelect that records the selection. `focus` (dialog): records it, and then,
   * like a single-page app after navigating, moves focus to a heading from an effect.
   * Default: the binding's navigation.
   */
  readonly select?: 'log' | 'focus';
  /** inline: count option renders through renderResult. */
  readonly countRows?: boolean;
  /** inline: another index (the 550-option diagnostic). */
  readonly manifest?: string;
  /** inline and dialog: the page size (default 10). */
  readonly pageSize?: number;
  /** multi: both providers use one client. */
  readonly shared?: boolean;
}

const log: LogEntry[] = [];
const live = new Set<number>();
let nextClient = 0;
let root: Root | undefined;
let spec: MountSpec | undefined;
let key = 0;
let tick = 0;
let controller: SearchController | undefined;

type TrackedClient = SearchClientLike & { readonly id: number; destroy(): void };

const describeError = (error: unknown): string =>
  typeof error === 'object' && error !== null && 'code' in error
    ? String(error.code)
    : String(error);

/** A real client over the test site, with every call recorded. */
function createTrackedClient(
  throws: boolean,
  manifestUrl = '/search/manifest.json',
): TrackedClient {
  if (throws) throw new Error('factory failed');
  const id = ++nextClient;
  log.push({ type: 'factory', client: id });
  // preload defaults to 'none': nothing loads until the first search.
  const real = runtime.createSearchClient({ manifestUrl });
  live.add(id);
  return {
    id,
    get state() {
      return real.state;
    },
    subscribe: (listener) => real.subscribe(listener),
    preload: () => {
      log.push({ type: 'preload', client: id });
      return real.preload();
    },
    search: (request, options) => {
      log.push({ type: 'search', client: id, q: request.q });
      const pending = real.search(request, options);
      pending.then(
        () => log.push({ type: 'settled', client: id, q: request.q, outcome: 'ok' }),
        (error: unknown) =>
          log.push({ type: 'settled', client: id, q: request.q, outcome: describeError(error) }),
      );
      return pending;
    },
    destroy: () => {
      log.push({ type: 'destroy', client: id });
      live.delete(id);
      real.destroy();
    },
  };
}

class Boundary extends Component<
  { readonly children: ReactNode },
  { readonly error: string | null }
> {
  override state = { error: null as string | null };

  static getDerivedStateFromError(error: unknown): { error: string } {
    return { error: error instanceof Error ? error.message : String(error) };
  }

  override componentDidCatch(error: unknown, _info: ErrorInfo): void {
    log.push({ type: 'boundary', message: error instanceof Error ? error.message : String(error) });
  }

  override render(): ReactNode {
    return this.state.error === null ? (
      this.props.children
    ) : (
      <p data-testid="boundary">{this.state.error}</p>
    );
  }
}

function State(): ReactNode {
  const status = useSearchState((s) => s.status);
  const count = useSearchState((s) => s.results.length);
  const query = useSearchState((s) => s.query);
  return <output data-testid="state" data-status={status} data-count={count} data-query={query} />;
}

/** Owns a client through useSearchClient, with a new inline factory on every render. */
function ClientOwner({
  query,
  throws,
}: {
  readonly query: string;
  readonly throws: boolean;
}): ReactNode {
  const client = useSearchClient(() => createTrackedClient(throws));
  const id = client?.id ?? null;
  log.push({ type: 'render', client: id });
  useLayoutEffect(() => {
    log.push({ type: 'commit', client: id });
  });
  return (
    <SearchProvider client={client} initialQuery={query}>
      <State />
    </SearchProvider>
  );
}

/** Selector probes: each logs its renders, so a test can count them. */
function Probes(): ReactNode {
  controller = useSearchController();
  const long = useSearchState((s) => s.query.length > 3);
  log.push({ type: 'probe', name: 'boolean', value: long });
  return <ObjectProbe />;
}

function ObjectProbe(): ReactNode {
  // A new object from an inline selector on every call; isEqual keeps the previous one.
  const selected = useSearchState(
    (s) => ({ long: s.query.length > 3 }),
    (a, b) => a.long === b.long,
  );
  log.push({ type: 'probe', name: 'object', value: selected.long });
  return null;
}

const logSelection = (selection: SearchSelection): void => {
  log.push({
    type: 'select',
    index: selection.index,
    href: selection.href,
    ...selection.modifiers,
  });
};

const selectProps = (current: MountSpec): { onSelect?: (s: SearchSelection) => void } =>
  current.select === 'log' ? { onSelect: logSelection } : {};

/** Counts option renders (R-13). Module scope, so it is stable: options stay memoized. */
const countingResult = (
  result: SearchResult,
  { index, active }: { readonly index: number; readonly active: boolean },
): ResultContent => {
  log.push({ type: 'row', index, active });
  return { title: <span className="ys-result-title">{result.document.title}</span> };
};

const onProfile = (id: string): void => {
  log.push({ type: 'profile', id });
};

function Inline({ current }: { readonly current: MountSpec }): ReactNode {
  const client = useSearchClient(() => createTrackedClient(false, current.manifest));
  return (
    <SearchProvider
      client={client}
      facets
      pageSize={current.pageSize ?? 10}
      initialQuery={current.query ?? ''}
      {...selectProps(current)}
    >
      <SearchBox />
      <SearchResults {...(current.countRows === true ? { renderResult: countingResult } : {})} />
      <Profiler id="filters" onRender={onProfile}>
        <SearchFilters fields={FILTER_FIELDS} />
      </Profiler>
    </SearchProvider>
  );
}

function Dialog({ current }: { readonly current: MountSpec }): ReactNode {
  const client = useSearchClient(() => createTrackedClient(false));
  const [selections, setSelections] = useState(0);
  const target = useRef<HTMLHeadingElement>(null);
  // After the commit that closes the dialog (its effect runs first: it is earlier in the
  // tree), as a router's page does after a navigation.
  useEffect(() => {
    if (selections > 0) target.current?.focus();
  }, [selections]);
  const select =
    current.select === 'focus'
      ? {
          onSelect: (selection: SearchSelection) => {
            logSelection(selection);
            setSelections((n) => n + 1);
          },
        }
      : selectProps(current);
  return (
    <>
      <input data-testid="unrelated" aria-label="Unrelated input" />
      <SearchProvider client={client} facets pageSize={current.pageSize ?? 10} {...select}>
        <SearchDialog
          filters={FILTER_FIELDS}
          onOpenChange={(open) => {
            log.push({ type: 'open', open });
          }}
        />
      </SearchProvider>
      {current.select === 'focus' ? (
        <h2 ref={target} tabIndex={-1} data-testid="target">
          Target
        </h2>
      ) : null}
    </>
  );
}

function Section({
  name,
  shared,
}: {
  readonly name: string;
  readonly shared: TrackedClient | null | undefined;
}): ReactNode {
  const own = useSearchClient(() => createTrackedClient(false));
  return (
    <section data-testid={name}>
      <SearchProvider client={shared === undefined ? own : shared} pageSize={10}>
        <SearchBox />
        <SearchResults />
      </SearchProvider>
    </section>
  );
}

function Multi({ current }: { readonly current: MountSpec }): ReactNode {
  const shared = useSearchClient(() => createTrackedClient(false));
  const client = current.shared === true ? shared : undefined;
  return (
    <>
      <Section name="a" shared={client} />
      <Section name="b" shared={client} />
    </>
  );
}

function tree(current: MountSpec): ReactNode {
  let content: ReactNode;
  if (current.scenario === 'inline') {
    content = <Inline current={current} />;
  } else if (current.scenario === 'dialog') {
    content = <Dialog current={current} />;
  } else if (current.scenario === 'multi') {
    content = <Multi current={current} />;
  } else if (current.scenario === 'search') {
    content = (
      <Boundary>
        <ClientOwner key={key} query={current.query ?? ''} throws={current.throws === true} />
      </Boundary>
    );
  } else if (current.scenario === 'state') {
    // A new callback on every render, naming the render it came from.
    const generation = tick;
    content = (
      <SearchProvider
        client={null}
        debounceMs={0}
        onQueryChange={(query) => {
          log.push({
            type: 'probe',
            name: 'onQueryChange',
            value: `${String(generation)}:${query}`,
          });
        }}
      >
        <Probes />
      </SearchProvider>
    );
  } else {
    content = (
      <Highlight text={current.text ?? ''} ranges={current.ranges ?? []} className="probe" />
    );
  }
  // The tick is only there to make each render a new element tree.
  const app = (
    <div id="app" data-tick={tick}>
      {content}
    </div>
  );
  return current.strict ? <StrictMode>{app}</StrictMode> : app;
}

function render(): void {
  if (root === undefined || spec === undefined) throw new Error('nothing is mounted');
  const current = spec;
  const target = root;
  flushSync(() => {
    target.render(tree(current));
  });
}

const container = document.createElement('div');
document.body.append(container);

// Every text put into a status region, as a new node (R-7).
new MutationObserver((mutations) => {
  for (const mutation of mutations) {
    const region = mutation.target;
    if (!(region instanceof HTMLElement) || region.getAttribute('role') !== 'status') continue;
    for (const node of mutation.addedNodes) {
      const text = node.textContent ?? '';
      if (text !== '') log.push({ type: 'status', region: region.id, text });
    }
  }
}).observe(document.body, { childList: true, subtree: true });

// Ctrl/⌘+K as the page sees it after every listener (R-11: the shortcut listener is gone).
window.addEventListener('keydown', (event) => {
  if (event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey)) {
    log.push({ type: 'shortcut', defaultPrevented: event.defaultPrevented });
  }
});

document.addEventListener('securitypolicyviolation', (event) => {
  log.push({ type: 'csp', directive: event.effectiveDirective, blocked: event.blockedURI });
});

const harness = {
  reactVersion: version,
  mount(next: MountSpec): void {
    spec = next;
    root = createRoot(container);
    render();
  },
  /** Re-render the mounted tree `times` times, each in its own commit. */
  rerender(times: number): void {
    for (let i = 0; i < times; i++) {
      tick++;
      render();
    }
  },
  /** Mount a new ClientOwner (a new `key`): an ordinary unmount and mount. */
  remount(): void {
    key++;
    render();
  },
  unmount(): void {
    root?.unmount();
    root = undefined;
  },
  /** Hydrate the server-rendered markup in #ssr (S-3). */
  hydrate(): void {
    const ssr = document.getElementById('ssr');
    if (ssr === null) throw new Error('this page has no server-rendered markup');
    root = hydrateRoot(ssr, <HydrationApp factory={() => createTrackedClient(false)} />, {
      onRecoverableError: (error: unknown) => {
        log.push({
          type: 'recoverable',
          message: error instanceof Error ? error.message : String(error),
        });
      },
    });
  },
  setQuery(query: string): void {
    if (controller === undefined) throw new Error('the state scenario is not mounted');
    controller.setQuery(query);
  },
  log: (): readonly LogEntry[] => log,
  live: (): number[] => [...live],
};

export type Harness = typeof harness;

declare global {
  interface Window {
    harness: Harness;
  }
}

window.harness = harness;

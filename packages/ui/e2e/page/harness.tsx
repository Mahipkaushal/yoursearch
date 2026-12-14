/**
 * The in-page harness for the ui Playwright suites. e2e/fixtures.ts bundles it with esbuild
 * twice, once with React 19 and once with React 18.3 (the R-15 lane), in development mode so
 * that StrictMode replays effects. It renders the built bindings (dist/react) and loads the
 * built standalone runtime client from /runtime/client.js, as a page without a bundler
 * would, so the Worker path is real.
 *
 * `window.harness` mounts scenarios and exposes a log of what happened, in order: renders
 * and commits with the client each saw, factory calls, destroy() calls, and the searches
 * that reached each client with how they settled.
 */
import {
  Component,
  StrictMode,
  useLayoutEffect,
  version,
  type ErrorInfo,
  type ReactNode,
} from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import type { HighlightRange } from '@yoursearch/core';
import type * as Runtime from '@yoursearch/runtime-browser';

import type { SearchClientLike, SearchController } from '../../dist/controller/index.js';
import {
  Highlight,
  SearchProvider,
  useSearchClient,
  useSearchController,
  useSearchState,
} from '../../dist/react/index.js';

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
  | { readonly type: 'boundary'; readonly message: string };

export interface MountSpec {
  /** `search`: useSearchClient + SearchProvider. `state`: a provider without a client and selector probes. */
  readonly scenario: 'search' | 'state' | 'highlight';
  readonly strict: boolean;
  /** `search`: the provider's initialQuery. */
  readonly query?: string;
  /** `search`: the factory throws instead of creating a client. */
  readonly throws?: boolean;
  /** `highlight`: the text and ranges. */
  readonly text?: string;
  readonly ranges?: readonly HighlightRange[];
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
function createTrackedClient(throws: boolean): TrackedClient {
  if (throws) throw new Error('factory failed');
  const id = ++nextClient;
  log.push({ type: 'factory', client: id });
  // preload defaults to 'none': nothing loads until the first search.
  const real = runtime.createSearchClient({ manifestUrl: '/search/manifest.json' });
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

function tree(current: MountSpec): ReactNode {
  let content: ReactNode;
  if (current.scenario === 'search') {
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

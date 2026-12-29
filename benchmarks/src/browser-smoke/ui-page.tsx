/**
 * The search page of the browser harness: SearchProvider, SearchBox, and SearchResults from
 * the built ui package over the built standalone runtime, with production React. The runner
 * types with real key events; this page records, for each query text, the time from the key
 * press to its results being on the page.
 *
 * Clocks: a sample starts at the `keydown` event's own time stamp, so time the key waited for
 * a busy main thread counts. `committed` is when React has put the results in the document,
 * `painted` is the first task after the next frame.
 */
import { useLayoutEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type * as Runtime from '@yoursearch/runtime-browser';

import {
  SearchBox,
  SearchProvider,
  SearchResults,
  useSearchState,
} from '../../../packages/ui/dist/react/index.js';

const runtime = (await import(new URL('/runtime/client.js', location.href).href)) as typeof Runtime;

export interface UiSpec {
  readonly manifestUrl: string;
  readonly mode: 'worker' | 'main-thread';
  readonly debounceMs: number;
  readonly maxIndexRawBytes?: number;
}

export interface UiSample {
  readonly value: string;
  /** The controller called client.search (after the debounce). */
  readonly sentMs: number;
  /** The client resolved the search. */
  readonly answeredMs: number;
  readonly committedMs: number;
  readonly paintedMs: number;
  /** Results in the state, and options in the document. They must be equal. */
  readonly results: number;
  readonly options: number;
}

interface Keystroke {
  readonly value: string;
  readonly keyAt: number;
  committed: boolean;
  sentAt?: number;
  answeredAt?: number;
  sample?: UiSample;
}

let root: Root | undefined;
let client: Runtime.SearchClient | undefined;
let keyAt = 0;
let current: Keystroke | undefined;
let samples: UiSample[] = [];
let errors: string[] = [];
let wake: (() => void) | undefined;

document.addEventListener('keydown', (event) => (keyAt = event.timeStamp), true);
document.addEventListener(
  'input',
  (event) => {
    const value = (event.target as HTMLInputElement).value.trim();
    current = value === '' ? undefined : { value, keyAt, committed: false };
  },
  true,
);

/** Note when the search for the text in the box is sent, and when it is answered. */
function timeSearches(searchClient: Runtime.SearchClient): void {
  const search = searchClient.search.bind(searchClient);
  searchClient.search = async (request, options) => {
    const keystroke = current?.value === request.q ? current : undefined;
    if (keystroke !== undefined) keystroke.sentAt = performance.now();
    const response = await search(request, options);
    if (keystroke !== undefined) keystroke.answeredAt = performance.now();
    return response;
  };
}

function afterNextFrame(callback: () => void): void {
  requestAnimationFrame(() => {
    const channel = new MessageChannel();
    channel.port1.onmessage = callback;
    channel.port2.postMessage(null);
  });
}

/** Renders nothing. Its effect runs in the same commit that shows the results. */
function Recorder(): null {
  const key = useSearchState((state) => state.resultsKey);
  const results = useSearchState((state) => state.results.length);
  const error = useSearchState((state) => state.error);
  useLayoutEffect(() => {
    if (error === null) return;
    errors.push(`${error.code}: ${error.message}`);
    wake?.();
  }, [error]);
  useLayoutEffect(() => {
    const keystroke = current;
    if (key === null || keystroke === undefined || keystroke.committed) return;
    if (key.q !== keystroke.value) return;
    keystroke.committed = true;
    const committedMs = performance.now() - keystroke.keyAt;
    const options = document.querySelectorAll('[role="option"]').length;
    afterNextFrame(() => {
      keystroke.sample = {
        value: keystroke.value,
        sentMs: (keystroke.sentAt ?? Number.NaN) - keystroke.keyAt,
        answeredMs: (keystroke.answeredAt ?? Number.NaN) - keystroke.keyAt,
        committedMs,
        paintedMs: performance.now() - keystroke.keyAt,
        results,
        options,
      };
      samples.push(keystroke.sample);
      wake?.();
    });
  }, [key, results]);
  return null;
}

const ui = {
  /** Load the index, then show the search box. Resolves with the client's state. */
  async mount(spec: UiSpec): Promise<Runtime.ClientState> {
    client = runtime.createSearchClient({
      manifestUrl: spec.manifestUrl,
      ...(spec.mode === 'main-thread' ? { worker: false as const } : {}),
      ...(spec.maxIndexRawBytes === undefined ? {} : { maxIndexRawBytes: spec.maxIndexRawBytes }),
    });
    timeSearches(client);
    await client.preload();
    const container = document.getElementById('root');
    if (container === null) throw new Error('no #root');
    root = createRoot(container);
    root.render(
      <SearchProvider client={client} debounceMs={spec.debounceMs} onSelect={() => undefined}>
        <SearchBox />
        <SearchResults />
        <Recorder />
      </SearchProvider>,
    );
    return client.state;
  },

  /** Resolves when the results for `value`, the text now in the box, are on the page. */
  async settled(value: string): Promise<void> {
    if (current?.value !== value) throw new Error(`the box has ${String(current?.value)}`);
    while (current.sample === undefined && errors.length === 0) {
      await new Promise<void>((done) => (wake = done));
    }
  },

  /** The samples and errors since the last call. */
  take(): { samples: UiSample[]; errors: string[] } {
    const taken = { samples, errors };
    samples = [];
    errors = [];
    return taken;
  },

  async memory(): Promise<number | null> {
    const { measureUserAgentSpecificMemory: measure } = performance as Performance & {
      measureUserAgentSpecificMemory?: () => Promise<{ bytes: number }>;
    };
    return measure === undefined ? null : (await measure.call(performance)).bytes;
  },

  unmount(): void {
    root?.unmount();
    client?.destroy();
  },
};

declare global {
  interface Window {
    ui: typeof ui;
  }
}

window.ui = ui;

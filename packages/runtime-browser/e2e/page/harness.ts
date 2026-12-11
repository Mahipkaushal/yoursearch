/**
 * The in-page harness for the Playwright suites, served at /e2e/harness.js (esbuild strips
 * the types when the test server starts; see e2e/fixtures.ts). It loads the built standalone
 * client from /runtime/client.js, exactly as a page without a bundler would, and exposes
 * `window.harness`: operations that `page.evaluate` can call with plain data and whose
 * results are plain data.
 *
 * Errors are described, not returned: their class (client, core, or other), name, code,
 * message, `retryable`, and an id for the constructor, so a test can check that two errors
 * are instances of the same class object (for example a core error from the Worker and one
 * from the main-thread fallback).
 */
import type * as Api from '../../src/index.ts';
import type { ClientState, SearchClient, SearchClientOptions } from '../../src/index.ts';

/** `securitypolicyviolation` events of this document (T-W4, T-W5), from the first script on. */
const violations: Array<{ readonly directive: string; readonly blockedURI: string }> = [];
document.addEventListener('securitypolicyviolation', (event) => {
  violations.push({ directive: event.effectiveDirective, blockedURI: event.blockedURI });
});

const api = (await import(new URL('/runtime/client.js', location.href).href)) as typeof Api;

export interface ErrorInfo {
  /** `client`: a SearchClientError; `core`: a YourSearchError; `other`: anything else. */
  readonly kind: 'client' | 'core' | 'other';
  readonly name: string;
  readonly code: string | undefined;
  readonly message: string;
  readonly retryable: boolean | undefined;
  /** Equal ids mean the same constructor object. */
  readonly classId: number;
}

export type Outcome =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly error: ErrorInfo };

export interface ClientSpec {
  /** Relative URLs resolve against the page (T-O1), also for the Worker. */
  readonly manifestUrl: string;
  /** `false`: main thread only. A string: a factory creating a module Worker from that URL. */
  readonly worker?: false | string;
  readonly preload?: 'none' | 'eager' | 'idle';
  readonly maxIndexRawBytes?: number;
  readonly docStoreCacheBytes?: number;
}

export type Kind = 'search' | 'suggest';

interface Entry {
  readonly client: SearchClient;
  /** Every state published to `subscribe`, in order. */
  readonly states: ClientState[];
  /** Notifications received after `destroy()`. */
  notifiedAfterDestroy: number;
  destroyed: boolean;
  /** How often the Worker factory ran (a custom `worker` spec only). */
  readonly factory: { calls: number };
}

interface Op {
  readonly controller: AbortController;
  readonly promise: Promise<Outcome>;
  outcome: Outcome | undefined;
}

const classIds = new Map<unknown, number>();
const classId = (ctor: unknown): number => {
  const known = classIds.get(ctor);
  if (known !== undefined) return known;
  classIds.set(ctor, classIds.size + 1);
  return classIds.size;
};

function describeError(error: unknown): ErrorInfo {
  const e = error as Partial<Record<'name' | 'code' | 'message' | 'retryable', unknown>>;
  const kind =
    error instanceof api.SearchClientError
      ? 'client'
      : error instanceof Error && error.name === 'YourSearchError'
        ? 'core'
        : 'other';
  return {
    kind,
    name: typeof e.name === 'string' ? e.name : typeof error,
    code: typeof e.code === 'string' ? e.code : undefined,
    message: typeof e.message === 'string' ? e.message : String(error),
    retryable: typeof e.retryable === 'boolean' ? e.retryable : undefined,
    classId: classId((error as { constructor?: unknown } | null)?.constructor),
  };
}

const clients = new Map<number, Entry>();
const ops = new Map<number, Op>();

function entry(id: number): Entry {
  const found = clients.get(id);
  if (found === undefined) throw new Error(`no client ${String(id)}`);
  return found;
}

function op(id: number): Op {
  const found = ops.get(id);
  if (found === undefined) throw new Error(`no operation ${String(id)}`);
  return found;
}

const harness = {
  /** `SearchClientError`'s constructor id, to tell client errors from core errors by class. */
  clientErrorClassId: (): number => classId(api.SearchClientError),

  cspViolations: (): ReadonlyArray<{ readonly directive: string; readonly blockedURI: string }> =>
    violations.map((v) => ({ ...v })),

  create(spec: ClientSpec): number {
    const id = clients.size + 1;
    const factory = { calls: 0 };
    const workerUrl = spec.worker;
    const options: SearchClientOptions = {
      manifestUrl: spec.manifestUrl,
      ...(workerUrl === false ? { worker: false as const } : {}),
      ...(typeof workerUrl === 'string'
        ? {
            worker: () => {
              factory.calls += 1;
              return new Worker(new URL(workerUrl, location.href), { type: 'module' });
            },
          }
        : {}),
      ...(spec.preload === undefined ? {} : { preload: spec.preload }),
      ...(spec.maxIndexRawBytes === undefined ? {} : { maxIndexRawBytes: spec.maxIndexRawBytes }),
      ...(spec.docStoreCacheBytes === undefined
        ? {}
        : { docStoreCacheBytes: spec.docStoreCacheBytes }),
    };
    const client = api.createSearchClient(options);
    const created: Entry = {
      client,
      states: [],
      notifiedAfterDestroy: 0,
      destroyed: false,
      factory,
    };
    client.subscribe((state) => {
      if (created.destroyed) created.notifiedAfterDestroy += 1;
      created.states.push(state);
    });
    clients.set(id, created);
    return id;
  },

  state: (id: number): ClientState => entry(id).client.state,
  states: (id: number): readonly ClientState[] => entry(id).states,
  factoryCalls: (id: number): number => entry(id).factory.calls,
  notifiedAfterDestroy: (id: number): number => entry(id).notifiedAfterDestroy,

  preload: (id: number): Promise<void> => entry(id).client.preload(),

  destroy(id: number): void {
    const found = entry(id);
    found.destroyed = true;
    found.client.destroy();
  },

  /** Start a request; `withSignal` passes an AbortController's signal that `abort(op)` fires. */
  start(id: number, kind: Kind, request: unknown, withSignal = false): number {
    const { client } = entry(id);
    const controller = new AbortController();
    const options = withSignal ? { signal: controller.signal } : undefined;
    const call =
      kind === 'search'
        ? client.search(request as Parameters<SearchClient['search']>[0], options)
        : client.suggest(request as Parameters<SearchClient['suggest']>[0], options);
    const opId = ops.size + 1;
    const record: Op = {
      controller,
      outcome: undefined,
      promise: call.then(
        (value): Outcome => ({ ok: true, value }),
        (error: unknown): Outcome => ({ ok: false, error: describeError(error) }),
      ),
    };
    void record.promise.then((outcome) => {
      record.outcome = outcome;
    });
    ops.set(opId, record);
    return opId;
  },

  abort(opId: number): void {
    op(opId).controller.abort();
  },

  settled: (opId: number): Promise<Outcome> => op(opId).promise,
  isSettled: (opId: number): boolean => op(opId).outcome !== undefined,

  /** Run one request to completion. */
  run(id: number, kind: Kind, request: unknown): Promise<Outcome> {
    return harness.settled(harness.start(id, kind, request));
  },
};

export type Harness = typeof harness;

declare global {
  interface Window {
    harness: Harness;
  }
}

window.harness = harness;

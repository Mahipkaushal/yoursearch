/**
 * The Worker side of protocol v1 (planning review sections 6.3 and 6.5; TD-28 M3-D8). It
 * binds one host (one generation) to a message port: the Worker's global scope in
 * `worker.ts`, or a `MessageChannel` port in tests.
 *
 * - On start it posts `hello` with the protocol version and the runtime build.
 * - `init` (exactly once) loads the host. Progress is posted as it arrives. The result is
 *   `ready` with the manifest `buildId`, or `error` with `id: null`. Coded errors (core or
 *   client) are final; an unexpected exception is sent with origin `unexpected`, and the
 *   main thread then falls back.
 * - `search` and `suggest` (only after `ready`) post `released` once the engine phase is
 *   over, then `result` with the generation's `buildId` or `error` with `generationLost`.
 * - `reloadPath` is set only to an artifact path declared by the loaded manifest.
 * - A malformed or out-of-order message from the main thread can only come from a bug: the
 *   handler throws, which surfaces on the main thread as the Worker's `error` event (L14).
 *
 * No signal or cancel message exists: the main thread ends a generation by terminating the
 * Worker, which stops everything here.
 */
import { serializeError } from './errors.ts';
import { reloadPathOf } from './host/fetch-artifact.ts';
import { loadHost, type Host, type HostOutcome } from './host/host.ts';
import type { FetchLike } from './host/http.ts';
import { subtleSha256, type Sha256Hex } from './host/integrity.ts';
import {
  parseToWorker,
  PROTOCOL_VERSION,
  RUNTIME,
  type FromWorker,
  type InitMessage,
  type ToWorker,
} from './protocol.ts';

/** The part of a Worker's global scope (or of a message port) the runtime uses. */
export interface WorkerScope {
  postMessage(message: FromWorker): void;
  addEventListener(type: 'message', listener: (event: { readonly data: unknown }) => void): void;
}

export interface WorkerEnvironment {
  /** Default: the global `fetch`, looked up at call time. */
  readonly fetch?: FetchLike;
  /** Default: `crypto.subtle` of the global scope, or `undefined` where it is missing. */
  readonly sha256?: Sha256Hex | undefined;
}

export function serveWorker(scope: WorkerScope, environment: WorkerEnvironment = {}): void {
  let phase: 'new' | 'loading' | 'ready' | 'failed' = 'new';
  let host: Host | undefined;
  let artifactPaths: ReadonlySet<string> = new Set();
  const post = (message: FromWorker): void => {
    scope.postMessage(message);
  };
  /** A reload path only if the loaded manifest declares it. */
  const reloadPath = (error: unknown): { reloadPath?: string } => {
    const path = reloadPathOf(error);
    return path !== undefined && artifactPaths.has(path) ? { reloadPath: path } : {};
  };

  const init = async (message: InitMessage): Promise<void> => {
    try {
      host = await loadHost({
        manifestUrl: new URL(message.manifestUrl),
        maxIndexRawBytes: message.limits.maxIndexRawBytes,
        docStoreCacheBytes: message.limits.docStoreCacheBytes,
        reloadPaths: new Set(message.reloadPaths),
        fetch: environment.fetch ?? ((input, init) => fetch(input, init)),
        sha256: 'sha256' in environment ? environment.sha256 : subtleSha256(globalThis.crypto),
        // Never aborted: terminating the Worker ends the generation.
        signal: new AbortController().signal,
        onProgress: (loadedBytes, totalBytes) => {
          post({ v: 1, type: 'progress', loadedBytes, totalBytes });
        },
        onManifest: (paths) => {
          artifactPaths = paths;
        },
      });
    } catch (error) {
      phase = 'failed';
      post({
        v: 1,
        type: 'error',
        id: null,
        error: serializeError(error),
        generationLost: false,
        ...reloadPath(error),
      });
      return;
    }
    phase = 'ready';
    post({ v: 1, type: 'ready', integrity: host.integrity, buildId: host.buildId });
  };

  const run = (message: Exclude<ToWorker, InitMessage>, loaded: Host): void => {
    const { id } = message;
    const onReleased = (): void => {
      post({ v: 1, type: 'released', id });
    };
    const pending: Promise<HostOutcome<unknown>> =
      message.type === 'search'
        ? loaded.search(message.request, onReleased)
        : loaded.suggest(message.request, onReleased);
    void pending.then((outcome) => {
      post(
        outcome.ok
          ? {
              v: 1,
              type: 'result',
              id,
              buildId: outcome.buildId,
              result: outcome.result as Extract<FromWorker, { type: 'result' }>['result'],
            }
          : {
              v: 1,
              type: 'error',
              id,
              error: serializeError(outcome.error),
              generationLost: outcome.generationLost,
              ...reloadPath(outcome.error),
            },
      );
    });
  };

  scope.addEventListener('message', (event) => {
    const message = parseToWorker(event.data);
    if (message === undefined) {
      throw new TypeError('protocol violation: malformed message from the main thread');
    }
    if (message.type === 'init') {
      if (phase !== 'new') throw new TypeError('protocol violation: a second init message');
      phase = 'loading';
      void init(message);
      return;
    }
    if (phase !== 'ready' || host === undefined) {
      throw new TypeError(`protocol violation: ${message.type} before ready`);
    }
    run(message, host);
  });

  post({ v: 1, type: 'hello', protocol: PROTOCOL_VERSION, runtime: RUNTIME });
}

/**
 * The Worker executor (planning review sections 6.3 to 6.5 and 7.4; TD-28 M3-D6, M3-D8, T2,
 * and the clarifications approved during implementation). One Worker per load attempt.
 *
 * **Startup.** The factory may throw (fallback `'blocked'`) or return nothing (no Worker
 * support: `'unsupported'`). The Worker posts `hello`; a compatible one gets `init`, an
 * incompatible one is terminated (`'mismatch'`, init never sent). Readiness comes only from
 * a valid `ready` (V1). A coded `init` error is final and is not repeated on the main thread
 * (L5). Anything else that goes wrong before `ready` (an `error` event, `messageerror`, an
 * unexpected-origin error, a protocol violation) terminates the Worker and restarts the load
 * on the main thread with fallback `'failed'` (L4, L7, L12, L13, L15). There is no startup or
 * loading timeout (L3, T3).
 *
 * **After `ready`.** Requests are posted with increasing ids; `postMessage` structured-clones
 * them, and a request that cannot be cloned fails alone with `REQUEST_NOT_CLONEABLE`, never
 * reaching the Worker. Each id is tracked as dispatched → released → completed. A result or
 * error implies the release (section 6.2). A crash, `messageerror`, or protocol violation is
 * fatal: the Worker is terminated, the client is told (`onFailed`, `WORKER_FAILED`), and
 * every outstanding request settles with that error (L8, L12, L13, L16).
 *
 * **Validation (fail closed).** Every message is parsed by `parseFromWorker`; then the state
 * decides. `result` must match its request's kind, and its envelope and response `buildId`
 * must equal the generation's (V2, V3). A `reloadPath` must be a bare artifact file name
 * (checked by the parser) and may only accompany an `init` error or an error that ends the
 * generation. It is passed on as data and never used to build a URL here.
 *
 * **Ownership.** Closing removes all listeners before `terminate()`, and every handler first
 * checks that this connection is still open, so an event already queued is ignored (L9).
 */
import type { SearchResponse, SuggestResponse } from '@yoursearch/core';

import { deserializeError, SearchClientError } from '../errors.ts';
import { aborted } from '../host/http.ts';
import { parseFromWorker, PROTOCOL_VERSION, RUNTIME, type FromWorker } from '../protocol.ts';
import { cloneFailure, type RequestKind } from './clone.ts';
import type {
  AttemptConfig,
  CallerError,
  Fallback,
  Integrity,
  Launch,
  LaunchResult,
  RequestOutcome,
  Session,
} from './types.ts';

type WorkerEventType = 'message' | 'messageerror' | 'error';

/** The part of `Worker` the executor uses. */
export interface WorkerLike {
  postMessage(message: unknown): void;
  addEventListener(type: WorkerEventType, listener: (event: Event) => void): void;
  removeEventListener(type: WorkerEventType, listener: (event: Event) => void): void;
  terminate(): void;
}

/** Creates the Worker; `undefined` means the environment has no Worker support. */
export type WorkerFactory = () => WorkerLike | undefined;

type AnyResponse = SearchResponse | SuggestResponse;

type Started =
  | { readonly kind: 'done'; readonly result: LaunchResult }
  | { readonly kind: 'fallback'; readonly reason: Fallback };

/** A `Launch` that runs each generation in a new Worker, falling back to `fallback`. */
export function createWorkerLaunch(create: WorkerFactory, fallback: Launch): Launch {
  return async (config) => {
    const started = await start(create, config);
    if (started.kind === 'done') return started.result;
    if (config.signal.aborted) return { ok: false, error: aborted() };
    const result = await fallback(config);
    return result.ok ? { ok: true, session: withFallback(result.session, started.reason) } : result;
  };
}

function start(create: WorkerFactory, config: AttemptConfig): Promise<Started> {
  if (config.signal.aborted) {
    return Promise.resolve({ kind: 'done', result: { ok: false, error: aborted() } });
  }
  let worker: WorkerLike | undefined;
  try {
    worker = create();
  } catch {
    // CSP in engines that throw synchronously, or a cross-origin script URL.
    return Promise.resolve({ kind: 'fallback', reason: 'blocked' });
  }
  if (worker === undefined) return Promise.resolve({ kind: 'fallback', reason: 'unsupported' });
  const created = worker;
  return new Promise((resolve) => {
    WorkerSession.open(created, config, resolve);
  });
}

function withFallback(session: Session, fallback: Fallback): Session {
  return {
    buildId: session.buildId,
    execution: session.execution,
    integrity: session.integrity,
    fallback,
    search: (request, onReleased) => session.search(request, onReleased),
    suggest: (request, onReleased) => session.suggest(request, onReleased),
  };
}

interface Pending {
  readonly kind: RequestKind;
  readonly onReleased: () => void;
  readonly resolve: (outcome: RequestOutcome<AnyResponse>) => void;
  released: boolean;
}

class WorkerSession implements Session {
  readonly execution = 'worker';
  buildId = '';
  integrity: Integrity = 'verified';
  private phase: 'hello' | 'init' | 'ready' | 'closed' = 'hello';
  private readonly worker: WorkerLike;
  private readonly config: AttemptConfig;
  private readonly settle: (started: Started) => void;
  private readonly requests = new Map<number, Pending>();
  private nextId = 0;
  private loaded = 0;
  private total: number | null = null;
  private closedWith: CallerError | undefined;

  private readonly onMessage = (event: Event): void => {
    if (this.phase === 'closed') return;
    this.handle((event as Partial<MessageEvent>).data);
  };

  private readonly onMessageError = (): void => {
    if (this.phase === 'closed') return;
    this.fail('a message from the Worker could not be deserialized');
  };

  private readonly onError = (event: Event): void => {
    if (this.phase === 'closed') return;
    const message = (event as Partial<ErrorEvent>).message;
    this.fail(
      typeof message === 'string' && message !== ''
        ? `the Worker raised an uncaught error: ${message}`
        : 'the Worker raised an uncaught error',
    );
  };

  private readonly onAbort = (): void => {
    if (this.phase === 'closed') return;
    const before = this.phase;
    const error = aborted();
    this.close(error, false);
    if (before !== 'ready') this.settle({ kind: 'done', result: { ok: false, error } });
  };

  private constructor(
    worker: WorkerLike,
    config: AttemptConfig,
    settle: (started: Started) => void,
  ) {
    this.worker = worker;
    this.config = config;
    this.settle = settle;
  }

  static open(worker: WorkerLike, config: AttemptConfig, settle: (started: Started) => void): void {
    const session = new WorkerSession(worker, config, settle);
    worker.addEventListener('message', session.onMessage);
    worker.addEventListener('messageerror', session.onMessageError);
    worker.addEventListener('error', session.onError);
    config.signal.addEventListener('abort', session.onAbort, { once: true });
  }

  search(
    request: Parameters<Session['search']>[0],
    onReleased: () => void,
  ): Promise<RequestOutcome<SearchResponse>> {
    return this.request('search', request, onReleased) as Promise<RequestOutcome<SearchResponse>>;
  }

  suggest(
    request: Parameters<Session['suggest']>[0],
    onReleased: () => void,
  ): Promise<RequestOutcome<SuggestResponse>> {
    return this.request('suggest', request, onReleased) as Promise<RequestOutcome<SuggestResponse>>;
  }

  private request(
    kind: RequestKind,
    request: unknown,
    onReleased: () => void,
  ): Promise<RequestOutcome<AnyResponse>> {
    if (this.phase !== 'ready') {
      onReleased();
      return Promise.resolve({
        ok: false,
        generationLost: false,
        error: this.closedWith ?? aborted(),
      });
    }
    const id = ++this.nextId;
    return new Promise((resolve) => {
      const pending: Pending = { kind, onReleased, resolve, released: false };
      this.requests.set(id, pending);
      try {
        // Structured-clones the request (TD-28 clarification, 2026-12-10).
        this.worker.postMessage({ v: 1, type: kind, id, request });
      } catch (error) {
        this.requests.delete(id);
        pending.released = true;
        onReleased();
        resolve(cloneFailure(kind, error));
      }
    });
  }

  private handle(data: unknown): void {
    const message = parseFromWorker(data);
    if (message === undefined) {
      this.violation('a malformed message');
      return;
    }
    switch (message.type) {
      case 'hello':
        this.onHello(message);
        return;
      case 'progress':
        this.onProgress(message);
        return;
      case 'ready':
        this.onReady(message);
        return;
      case 'released':
        this.onReleased(message.id);
        return;
      case 'result':
        this.onResult(message);
        return;
      case 'error':
        this.onErrorMessage(message);
        return;
    }
  }

  private onHello(message: Extract<FromWorker, { type: 'hello' }>): void {
    if (this.phase !== 'hello') {
      this.violation('an unexpected hello');
      return;
    }
    if (message.protocol !== PROTOCOL_VERSION || message.runtime !== RUNTIME) {
      // L2: a stale or foreign Worker never receives init.
      this.close(aborted(), false);
      this.settle({ kind: 'fallback', reason: 'mismatch' });
      return;
    }
    this.phase = 'init';
    const { config } = this;
    try {
      this.worker.postMessage({
        v: 1,
        type: 'init',
        manifestUrl: config.manifestUrl.href,
        limits: {
          maxIndexRawBytes: config.maxIndexRawBytes,
          docStoreCacheBytes: config.docStoreCacheBytes,
        },
        reloadPaths: [...config.reloadPaths],
      });
    } catch {
      this.fail('the init message could not be sent');
    }
  }

  private onProgress(message: Extract<FromWorker, { type: 'progress' }>): void {
    const { loadedBytes, totalBytes } = message;
    if (this.phase !== 'init') {
      this.violation('progress outside loading');
      return;
    }
    if (loadedBytes < this.loaded || (this.total !== null && totalBytes !== this.total)) {
      this.violation('decreasing or inconsistent progress');
      return;
    }
    this.loaded = loadedBytes;
    this.total = totalBytes;
    // Progress never implies readiness (T-WL9); only `ready` does.
    if (totalBytes !== null) this.config.onProgress(loadedBytes, totalBytes);
  }

  private onReady(message: Extract<FromWorker, { type: 'ready' }>): void {
    if (this.phase !== 'init') {
      this.violation('an unexpected ready');
      return;
    }
    this.phase = 'ready';
    this.buildId = message.buildId;
    this.integrity = message.integrity;
    this.settle({ kind: 'done', result: { ok: true, session: this } });
  }

  private onReleased(id: number): void {
    const pending = this.running(id);
    if (pending === undefined || pending.released) {
      this.violation(`released for request ${id}, which is not running`);
      return;
    }
    pending.released = true;
    pending.onReleased();
  }

  private onResult(message: Extract<FromWorker, { type: 'result' }>): void {
    const { id, buildId, result } = message;
    const pending = this.running(id);
    if (pending === undefined) {
      this.violation(`a result for request ${id}, which is not running`);
      return;
    }
    const kindMatches =
      pending.kind === 'search'
        ? Array.isArray((result as Partial<SearchResponse>).results)
        : Array.isArray((result as Partial<SuggestResponse>).suggestions);
    if (!kindMatches) {
      this.violation(`a result of the wrong kind for ${pending.kind} request ${id}`);
      return;
    }
    if (buildId !== this.buildId || result.buildId !== buildId) {
      // V2, V3 (L16): the result never reaches a caller.
      this.violation(`a result whose buildId is not this generation's (${this.buildId})`);
      return;
    }
    this.complete(id, pending, { ok: true, buildId, result });
  }

  private onErrorMessage(message: Extract<FromWorker, { type: 'error' }>): void {
    const { id, reloadPath } = message;
    if (id === null) {
      if (this.phase !== 'init') {
        this.violation('an init error outside loading');
        return;
      }
      if (message.error.origin === 'unexpected') {
        // L4: an unexpected failure in the Worker; the main thread may succeed.
        this.close(aborted(), false);
        this.settle({ kind: 'fallback', reason: 'failed' });
        return;
      }
      // L5: a coded loading error is final; no main-thread attempt.
      const error = deserializeError(message.error);
      this.close(error, false);
      this.settle({
        kind: 'done',
        result: reloadPath === undefined ? { ok: false, error } : { ok: false, error, reloadPath },
      });
      return;
    }
    const pending = this.running(id);
    if (pending === undefined) {
      this.violation(`an error for request ${id}, which is not running`);
      return;
    }
    if (reloadPath !== undefined && !message.generationLost) {
      this.violation('a reload path on an error that does not end the generation');
      return;
    }
    const error = deserializeError(message.error);
    const { generationLost } = message;
    this.complete(
      id,
      pending,
      reloadPath === undefined
        ? { ok: false, error, generationLost }
        : { ok: false, error, generationLost, reloadPath },
    );
  }

  /** The request with `id`, if it is dispatched or released (not completed, not unknown). */
  private running(id: number): Pending | undefined {
    return this.phase === 'ready' ? this.requests.get(id) : undefined;
  }

  private complete(id: number, pending: Pending, outcome: RequestOutcome<AnyResponse>): void {
    this.requests.delete(id);
    // A result or error implies the release (section 6.2).
    if (!pending.released) {
      pending.released = true;
      pending.onReleased();
    }
    pending.resolve(outcome);
  }

  private violation(reason: string): void {
    this.fail(`the Worker broke the protocol: ${reason}`);
  }

  /** A crash or protocol violation: fallback before `ready`, fatal after it (T2). */
  private fail(reason: string): void {
    if (this.phase !== 'ready') {
      this.close(aborted(), false);
      this.settle({ kind: 'fallback', reason: 'failed' });
      return;
    }
    const error = new SearchClientError('WORKER_FAILED', reason, { retryable: true });
    this.close(error, true);
    this.config.onFailed(error);
  }

  /** Remove every listener, then terminate; settle outstanding requests with `error`. */
  private close(error: CallerError, generationLost: boolean): void {
    if (this.phase === 'closed') return;
    this.phase = 'closed';
    this.closedWith = error;
    this.worker.removeEventListener('message', this.onMessage);
    this.worker.removeEventListener('messageerror', this.onMessageError);
    this.worker.removeEventListener('error', this.onError);
    this.config.signal.removeEventListener('abort', this.onAbort);
    this.worker.terminate();
    const pending = [...this.requests.values()];
    this.requests.clear();
    for (const request of pending) {
      if (!request.released) {
        request.released = true;
        request.onReleased();
      }
      request.resolve({ ok: false, error, generationLost });
    }
  }
}

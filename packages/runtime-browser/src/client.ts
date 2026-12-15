/**
 * The search client: state machine, load attempts, preload strategies, subscriptions, and
 * disposal (planning review sections 3, 7.1 to 7.5; TD-28 M3-D5, M3-D10). It runs on the
 * main thread and drives an executor through the `Launch` contract, so it behaves the same
 * whether the host runs on the main thread or in a Worker.
 *
 * **States.** `idle` -> `loading` -> `ready`, or -> `error`. `ready` -> `error` when the
 * generation is lost (M3-D5) or its Worker fails (`WORKER_FAILED`, M3-D6). A retry (`preload()` in a retryable `error`) goes back to
 * `loading` with a new generation. `destroy()` freezes the state.
 *
 * **Generations.** Every load attempt is a new generation: a new executor session with its
 * own manifest, index, document store, and abort signal. Nothing from an earlier
 * generation is reused. When a generation is lost, the client stores the error `E`, the
 * scheduler rejects every outstanding and queued request with that same `E`, the attempt's
 * signal is aborted (in-flight fetches stop, the document store is dropped), and only then
 * is the `error` state published (sections 7.1 and 7.5).
 */
import type {
  ErrorCode,
  SearchRequest,
  SearchResponse,
  SuggestRequest,
  SuggestResponse,
} from '@yoursearch/core';

import { SearchClientError, toCallerError, type ClientErrorCode } from './errors.ts';
import type { CallerError, Launch, LaunchResult } from './executor/types.ts';
import { createWorkerLaunch, type WorkerFactory } from './executor/worker-executor.ts';
import { resolveManifestUrl } from './url-rules.ts';
import { Generation, Scheduler, type Lane, type Start } from './scheduler.ts';

const MiB = 1024 * 1024;
const DEFAULT_MAX_INDEX_RAW_BYTES = 25 * MiB;
const DEFAULT_DOC_STORE_CACHE_BYTES = 8 * MiB;
/** A `loading` update is published after this many new bytes, or 5 % of the total. */
const PROGRESS_STEP_BYTES = 256 * 1024;
const PROGRESS_STEP_FRACTION = 0.05;

export interface SearchClientOptions {
  /** Absolute, or relative to `document.baseURI`. http(s) only; anything else throws TypeError. */
  readonly manifestUrl: string | URL;
  /** Default: the bundled standalone Worker. false = main thread only. A factory allows custom construction. */
  readonly worker?: false | (() => Worker);
  /** Default 'none': load on preload() or on the first search/suggest. */
  readonly preload?: 'none' | 'eager' | 'idle';
  /** Default 25 MiB, uncompressed: the total of the index files, and the largest chunk. */
  readonly maxIndexRawBytes?: number;
  /** Default 8 MiB, raw chunk bytes. 0 keeps only pinned chunks. */
  readonly docStoreCacheBytes?: number;
}

export type ClientState =
  | { readonly status: 'idle' }
  | {
      readonly status: 'loading';
      readonly loadedBytes: number;
      /** `null` until the manifest is read. */
      readonly totalBytes: number | null;
    }
  | {
      readonly status: 'ready';
      readonly execution: 'worker' | 'main-thread';
      readonly integrity: 'verified' | 'unavailable';
      readonly fallback?: 'unsupported' | 'blocked' | 'failed' | 'mismatch';
    }
  | {
      readonly status: 'error';
      readonly error: {
        readonly code: ErrorCode | ClientErrorCode;
        readonly message: string;
        readonly retryable: boolean;
      };
    };

export interface SearchClient {
  search(request: SearchRequest, options?: { signal?: AbortSignal }): Promise<SearchResponse>;
  suggest(request: SuggestRequest, options?: { signal?: AbortSignal }): Promise<SuggestResponse>;
  /** Starts loading; in a retryable 'error' state it is the retry. Never rejects: read `state`. */
  preload(): Promise<void>;
  readonly state: ClientState;
  /** Called on every change after subscribing (not immediately). Returns the unsubscribe function. */
  subscribe(listener: (state: ClientState) => void): () => void;
  /** Idempotent. Aborts work, ends the executor, clears caches; later calls reject with ABORTED. */
  destroy(): void;
}

/**
 * The main-thread executor, loaded on demand: core and the host stay out of the client
 * entry (M3-D9). A failed import (for example, a missing chunk file) fails the load
 * attempt with a retryable `INTERNAL_ERROR`.
 */
export const launchMainThread: Launch = async (config) => {
  const { launchLocal } = await import('./executor/local-executor.ts');
  return launchLocal(config);
};

/**
 * Create a search client. By default the search runs in a Web Worker and falls back to the
 * main thread when a Worker cannot be used (M3-D6); `worker: false` runs it on the main
 * thread, and a factory constructs the Worker. Invalid options throw `TypeError`
 * synchronously.
 */
export function createSearchClient(options: SearchClientOptions): SearchClient {
  const parsed = parseOptions(options);
  const launch =
    parsed.worker === false
      ? launchMainThread
      : createWorkerLaunch(parsed.worker ?? createDefaultWorker, launchMainThread);
  return new Client(parsed, launch);
}

/** Create a client over the given executor (internal; tests and `createSearchClient`). */
export function createClient(options: SearchClientOptions, launch: Launch): SearchClient {
  return new Client(parseOptions(options), launch);
}

/**
 * The bundled standalone Worker, next to this module (M3-D9). `undefined` where the
 * environment has no `Worker` (fallback `'unsupported'`).
 */
function createDefaultWorker(): Worker | undefined {
  if (typeof Worker === 'undefined') return undefined;
  return new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
}

interface ParsedOptions {
  readonly manifestUrl: URL;
  readonly worker: false | WorkerFactory | undefined;
  readonly preload: 'none' | 'eager' | 'idle';
  readonly maxIndexRawBytes: number;
  readonly docStoreCacheBytes: number;
}

function parseOptions(options: SearchClientOptions): ParsedOptions {
  if (typeof options !== 'object' || (options as unknown) === null) {
    throw new TypeError('createSearchClient needs an options object');
  }
  const base = typeof document === 'undefined' ? undefined : document.baseURI;
  const manifestUrl = resolveManifestUrl(options.manifestUrl, base);
  const { worker } = options;
  if (worker !== undefined && worker !== false && typeof worker !== 'function') {
    throw new TypeError('worker must be false or a function that creates a Worker');
  }
  // Typed options can still receive anything from plain JavaScript callers.
  const preload = (options.preload as unknown) ?? 'none';
  if (preload !== 'none' && preload !== 'eager' && preload !== 'idle') {
    throw new TypeError("preload must be 'none', 'eager', or 'idle'");
  }
  return {
    manifestUrl,
    worker,
    preload,
    // A NaN or negative limit would silently disable a size check; refuse it.
    maxIndexRawBytes: byteCount(
      options.maxIndexRawBytes,
      DEFAULT_MAX_INDEX_RAW_BYTES,
      'maxIndexRawBytes',
      1,
    ),
    docStoreCacheBytes: byteCount(
      options.docStoreCacheBytes,
      DEFAULT_DOC_STORE_CACHE_BYTES,
      'docStoreCacheBytes',
      0,
    ),
  };
}

function byteCount(value: number | undefined, fallback: number, name: string, min: number): number {
  if (value === undefined) return fallback;
  if (!Number.isSafeInteger(value) || value < min) {
    throw new TypeError(`${name} must be an integer of at least ${min} bytes`);
  }
  return value;
}

interface Attempt {
  readonly controller: AbortController;
  /** Settles when the attempt reaches `ready` or `error`; never rejects. */
  done: Promise<void>;
  generation: Generation | undefined;
}

interface Subscription {
  readonly listener: (state: ClientState) => void;
  active: boolean;
}

type ErrorState = Extract<ClientState, { status: 'error' }>;

const IDLE: ClientState = Object.freeze({ status: 'idle' });

class Client implements SearchClient {
  private readonly options: ParsedOptions;
  private readonly launch: Launch;
  private readonly scheduler: Scheduler;
  private current: ClientState = IDLE;
  private attempt: Attempt | undefined;
  private generations = 0;
  /** The error that calls reject with in the `error` state (the load error, or `E`). */
  private stored: CallerError | undefined;
  /** Artifacts that failed verification in an earlier attempt (M3-D16). */
  private readonly reloadPaths = new Set<string>();
  private subscriptions: Subscription[] = [];
  private readonly notifications: ClientState[] = [];
  private notifying = false;
  private cancelIdle: (() => void) | undefined;
  private destroyed = false;
  private readonly destroyedError = new SearchClientError(
    'ABORTED',
    'the search client was destroyed',
    { retryable: false },
  );

  constructor(options: ParsedOptions, launch: Launch) {
    this.options = options;
    this.launch = launch;
    this.scheduler = new Scheduler({
      onGenerationLost: (generation, error, reloadPath) => {
        this.loseGeneration(generation, error, reloadPath);
      },
    });
    if (options.preload === 'eager') {
      // After the current task, so a listener subscribed right after creation sees `loading`.
      queueMicrotask(() => {
        this.startIfIdle();
      });
    } else if (options.preload === 'idle') {
      this.cancelIdle = whenIdle(() => {
        this.cancelIdle = undefined;
        this.startIfIdle();
      });
    }
  }

  get state(): ClientState {
    return this.current;
  }

  search(request: SearchRequest, options?: { signal?: AbortSignal }): Promise<SearchResponse> {
    return this.submit(
      'search',
      (session, onReleased) => session.search(request, onReleased),
      options,
    );
  }

  suggest(request: SuggestRequest, options?: { signal?: AbortSignal }): Promise<SuggestResponse> {
    return this.submit(
      'suggest',
      (session, onReleased) => session.suggest(request, onReleased),
      options,
    );
  }

  preload(): Promise<void> {
    if (this.destroyed) return Promise.resolve();
    const state = this.current;
    switch (state.status) {
      case 'idle':
        return this.startAttempt();
      case 'loading':
        return this.attempt?.done ?? Promise.resolve();
      case 'ready':
        return Promise.resolve();
      case 'error':
        return state.error.retryable ? this.startAttempt() : Promise.resolve();
    }
  }

  subscribe(listener: (state: ClientState) => void): () => void {
    if (this.destroyed) return noop;
    const subscription: Subscription = { listener, active: true };
    this.subscriptions.push(subscription);
    return () => {
      if (!subscription.active) return;
      subscription.active = false;
      this.subscriptions = this.subscriptions.filter((s) => s !== subscription);
    };
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.cancelIdle?.();
    this.cancelIdle = undefined;
    for (const subscription of this.subscriptions) subscription.active = false;
    this.subscriptions = [];
    this.notifications.length = 0;
    // Cancels loading, or ends the session: chunk fetches abort, the document store is dropped.
    this.attempt?.controller.abort();
    this.attempt = undefined;
    this.scheduler.failAll(this.destroyedError);
  }

  private submit<T extends SearchResponse | SuggestResponse>(
    lane: Lane,
    start: Start<T>,
    options: { signal?: AbortSignal } | undefined,
  ): Promise<T> {
    if (this.destroyed) return Promise.reject(this.destroyedError);
    const signal = options?.signal;
    // An aborted signal settles the call without starting anything, loading included.
    if (signal?.aborted === true) return this.scheduler.submit(lane, start, signal);
    const state = this.current;
    if (state.status === 'error') return Promise.reject(this.storedError());
    const pending = this.scheduler.submit(lane, start, signal);
    if (state.status === 'idle') void this.startAttempt();
    return pending;
  }

  private startIfIdle(): void {
    if (!this.destroyed && this.current.status === 'idle') void this.startAttempt();
  }

  private startAttempt(): Promise<void> {
    this.cancelIdle?.();
    this.cancelIdle = undefined;
    let finish: () => void = noop;
    const attempt: Attempt = {
      controller: new AbortController(),
      // Exists before `loading` is published: a listener calling preload() gets this promise.
      done: new Promise<void>((resolve) => {
        finish = resolve;
      }),
      generation: undefined,
    };
    this.attempt = attempt;
    this.stored = undefined;
    this.publish({ status: 'loading', loadedBytes: 0, totalBytes: null });
    void this.runAttempt(attempt).then(finish, finish);
    return attempt.done;
  }

  private async runAttempt(attempt: Attempt): Promise<void> {
    // A listener of the `loading` state may have destroyed the client already.
    if (attempt !== this.attempt) return;
    let result: LaunchResult;
    try {
      result = await this.launch({
        manifestUrl: this.options.manifestUrl,
        maxIndexRawBytes: this.options.maxIndexRawBytes,
        docStoreCacheBytes: this.options.docStoreCacheBytes,
        reloadPaths: new Set(this.reloadPaths),
        signal: attempt.controller.signal,
        onProgress: (loadedBytes, totalBytes) => {
          this.progress(attempt, loadedBytes, totalBytes);
        },
        onFailed: (error) => {
          // A Worker crash or protocol violation after ready (section 6.5 L8, L16).
          if (attempt === this.attempt && attempt.generation !== undefined) {
            this.loseGeneration(attempt.generation, error, undefined);
          }
        },
      });
    } catch (error) {
      // A launch never rejects by contract; a failed dynamic import of the executor does.
      result = { ok: false, error: toCallerError(error) };
    }
    if (attempt !== this.attempt) {
      // Destroyed meanwhile: make sure a session that loaded anyway is ended.
      attempt.controller.abort();
      return;
    }
    if (!result.ok) {
      if (result.reloadPath !== undefined) this.reloadPaths.add(result.reloadPath);
      this.stored = result.error;
      this.scheduler.failAll(result.error);
      attempt.controller.abort();
      this.publish(errorState(result.error, isRetryable(result.error)));
      return;
    }
    const { session } = result;
    const generation = new Generation(++this.generations, session);
    attempt.generation = generation;
    this.scheduler.attach(generation);
    this.publish({
      status: 'ready',
      execution: session.execution,
      integrity: session.integrity,
      ...(session.fallback === undefined ? {} : { fallback: session.fallback }),
    });
  }

  private progress(attempt: Attempt, loadedBytes: number, totalBytes: number): void {
    const state = this.current;
    if (attempt !== this.attempt || state.status !== 'loading') return;
    if (loadedBytes < state.loadedBytes) return;
    const changedTotal = state.totalBytes !== totalBytes;
    const complete = loadedBytes === totalBytes && loadedBytes !== state.loadedBytes;
    const step = Math.min(PROGRESS_STEP_BYTES, totalBytes * PROGRESS_STEP_FRACTION);
    if (changedTotal || complete || loadedBytes - state.loadedBytes >= Math.max(step, 1)) {
      this.publish({ status: 'loading', loadedBytes, totalBytes });
    }
  }

  /** Section 7.5, main side: the generation is lost with error `E`. */
  private loseGeneration(
    generation: Generation,
    error: CallerError,
    reloadPath: string | undefined,
  ): void {
    const attempt = this.attempt;
    // Only the first report for the current generation counts: E is never replaced.
    if (attempt?.generation !== generation || !generation.valid) return;
    // 1. Store E, so any call from here on rejects with it.
    this.stored = error;
    if (reloadPath !== undefined) this.reloadPaths.add(reloadPath);
    // 2, 3. Mark the generation invalid; reject every outstanding and queued request with E.
    this.scheduler.lose(generation, error);
    // 4. End the session: in-flight chunk fetches abort, the document store is dropped.
    attempt.controller.abort();
    // 5. Only then publish the state.
    this.publish(errorState(error, true));
  }

  private storedError(): CallerError {
    return (
      this.stored ?? new SearchClientError('INTERNAL_ERROR', 'no stored error', { retryable: true })
    );
  }

  /**
   * Publish a state. Listeners run synchronously in subscription order. A state published
   * by a listener is delivered after the current one has reached every listener, so all
   * listeners see the same order. A throwing listener does not stop the others; its error
   * is re-thrown asynchronously.
   */
  private publish(state: ClientState): void {
    this.current = Object.freeze(state);
    this.notifications.push(this.current);
    if (this.notifying) return;
    this.notifying = true;
    try {
      for (
        let next = this.notifications.shift();
        next !== undefined;
        next = this.notifications.shift()
      ) {
        // A snapshot: a listener subscribed during this notification gets later states only.
        for (const subscription of [...this.subscriptions]) {
          if (!subscription.active) continue;
          try {
            subscription.listener(next);
          } catch (error) {
            queueMicrotask(() => {
              throw error;
            });
          }
        }
      }
    } finally {
      this.notifying = false;
    }
  }
}

function errorState(error: CallerError, retryable: boolean): ErrorState {
  return {
    status: 'error',
    error: Object.freeze({ code: error.code, message: error.message, retryable }),
  };
}

/** Core-raised load errors (format, analyzer) are not retryable; client errors say so. */
function isRetryable(error: CallerError): boolean {
  return error instanceof SearchClientError ? error.retryable : false;
}

/** `requestIdleCallback`, or `setTimeout` where it is missing (WebKit). Returns a cancel function. */
function whenIdle(callback: () => void): () => void {
  const scope = globalThis as {
    requestIdleCallback?: (callback: () => void) => number;
    cancelIdleCallback?: (handle: number) => void;
  };
  if (
    typeof scope.requestIdleCallback === 'function' &&
    typeof scope.cancelIdleCallback === 'function'
  ) {
    const handle = scope.requestIdleCallback(callback);
    return () => {
      scope.cancelIdleCallback?.(handle);
    };
  }
  const handle = setTimeout(callback, 0);
  return () => {
    clearTimeout(handle);
  };
}

function noop(): void {
  // Nothing to undo.
}

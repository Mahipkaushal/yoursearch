/**
 * Test Workers.
 *
 * - `FakeWorker`: scriptable. The test emits every Worker message itself, synchronously,
 *   and inspects what the executor posted. `postMessage` structured-clones like a real
 *   Worker, so an uncloneable request throws `DataCloneError`.
 * - `ChannelWorker`: the real Worker runtime (`serveWorker`) in-process, connected over a
 *   `MessageChannel`, so every message really is structured-cloned and delivered
 *   asynchronously. An exception in the runtime's message handler is reported as an
 *   `error` event, as a real Worker reports an uncaught exception.
 */
import type { SuggestResponse } from '@yoursearch/core';

import type { SerializedError } from '../src/errors.ts';
import type { WorkerLike } from '../src/executor/worker-executor.ts';
import { PROTOCOL_VERSION, RUNTIME } from '../src/protocol.ts';
import { serveWorker, type WorkerEnvironment } from '../src/worker-runtime.ts';
import { BUILD_A, fakeResponse } from './fake-executor.ts';

type EventType = 'message' | 'messageerror' | 'error';
type Listener = (event: Event) => void;

interface Posted {
  readonly v: number;
  readonly type: string;
  readonly id?: number;
  readonly request?: { readonly q: string };
  readonly [key: string]: unknown;
}

export class FakeWorker implements WorkerLike {
  readonly posted: Posted[] = [];
  terminated = false;
  private readonly listeners = new Map<EventType, Set<Listener>>();
  /** Every listener ever added, to replay an event "already queued" before removal. */
  readonly everAdded = new Map<EventType, Listener[]>();

  postMessage(message: unknown): void {
    this.posted.push(structuredClone(message) as Posted);
  }

  addEventListener(type: EventType, listener: Listener): void {
    const set = this.listeners.get(type) ?? new Set();
    set.add(listener);
    this.listeners.set(type, set);
    this.everAdded.set(type, [...(this.everAdded.get(type) ?? []), listener]);
  }

  removeEventListener(type: EventType, listener: Listener): void {
    this.listeners.get(type)?.delete(listener);
  }

  terminate(): void {
    this.terminated = true;
  }

  get listenerCount(): number {
    let count = 0;
    for (const set of this.listeners.values()) count += set.size;
    return count;
  }

  /** Deliver a message from the Worker (synchronously). */
  emit(data: unknown): void {
    for (const listener of [...(this.listeners.get('message') ?? [])]) {
      listener({ data } as unknown as Event);
    }
  }

  crash(message = 'boom'): void {
    for (const listener of [...(this.listeners.get('error') ?? [])]) {
      listener({ message } as unknown as Event);
    }
  }

  messageError(): void {
    for (const listener of [...(this.listeners.get('messageerror') ?? [])]) {
      listener({} as Event);
    }
  }

  hello(overrides: Record<string, unknown> = {}): void {
    this.emit({ v: 1, type: 'hello', protocol: PROTOCOL_VERSION, runtime: RUNTIME, ...overrides });
  }

  ready(buildId: unknown = BUILD_A, integrity = 'verified'): void {
    this.emit({ v: 1, type: 'ready', integrity, buildId });
  }

  /** hello + ready. */
  start(buildId = BUILD_A): void {
    this.hello();
    this.ready(buildId);
  }

  progress(loadedBytes: number, totalBytes: number | null): void {
    this.emit({ v: 1, type: 'progress', loadedBytes, totalBytes });
  }

  released(id: number): void {
    this.emit({ v: 1, type: 'released', id });
  }

  result(id: number, buildId = BUILD_A, resultBuildId = buildId): void {
    const request = this.requestById(id);
    const kind = request.type === 'search' ? 'search' : 'suggest';
    this.emit({
      v: 1,
      type: 'result',
      id,
      buildId,
      result: fakeResponse(kind, resultBuildId, request.request?.q ?? ''),
    });
  }

  /** A suggest-shaped result regardless of the request's kind (wrong-kind tests). */
  suggestResult(id: number): void {
    const result: SuggestResponse = {
      buildId: BUILD_A,
      query: { q: 'x', terms: ['x'], truncated: false },
      suggestions: [],
    };
    this.emit({ v: 1, type: 'result', id, buildId: BUILD_A, result });
  }

  error(
    id: number | null,
    error: SerializedError,
    generationLost = false,
    reloadPath?: string,
  ): void {
    this.emit({
      v: 1,
      type: 'error',
      id,
      error,
      generationLost,
      ...(reloadPath === undefined ? {} : { reloadPath }),
    });
  }

  get inits(): Posted[] {
    return this.posted.filter((m) => m.type === 'init');
  }

  get requests(): Posted[] {
    return this.posted.filter((m) => m.type === 'search' || m.type === 'suggest');
  }

  /** The id of the most recent request with query text `q`. */
  idOf(q: string): number {
    for (let i = this.requests.length - 1; i >= 0; i--) {
      const m = this.requests[i];
      if (m?.request?.q === q && m.id !== undefined) return m.id;
    }
    throw new Error(`no request for ${q}`);
  }

  private requestById(id: number): Posted {
    const request = this.requests.find((m) => m.id === id);
    if (request === undefined) throw new Error(`no request ${id}`);
    return request;
  }
}

/** A factory handing out FakeWorkers and remembering them. */
export function fakeWorkers(): { readonly factory: () => FakeWorker; readonly all: FakeWorker[] } {
  const all: FakeWorker[] = [];
  return {
    all,
    factory: () => {
      const worker = new FakeWorker();
      all.push(worker);
      return worker;
    },
  };
}

export class ChannelWorker implements WorkerLike {
  terminated = false;
  private readonly channel = new MessageChannel();
  private readonly errorListeners = new Set<Listener>();

  constructor(environment: WorkerEnvironment) {
    const port = this.channel.port2;
    serveWorker(
      {
        postMessage: (message) => {
          port.postMessage(message);
        },
        addEventListener: (_type, listener) => {
          port.addEventListener('message', (event) => {
            try {
              listener(event);
            } catch (error) {
              this.raise(error);
            }
          });
          port.start();
        },
      },
      environment,
    );
  }

  postMessage(message: unknown): void {
    this.channel.port1.postMessage(message);
  }

  addEventListener(type: EventType, listener: Listener): void {
    if (type === 'error') {
      this.errorListeners.add(listener);
      return;
    }
    this.channel.port1.addEventListener(type, listener as (event: MessageEvent) => void);
    this.channel.port1.start();
  }

  removeEventListener(type: EventType, listener: Listener): void {
    if (type === 'error') {
      this.errorListeners.delete(listener);
      return;
    }
    this.channel.port1.removeEventListener(type, listener as (event: MessageEvent) => void);
  }

  terminate(): void {
    this.terminated = true;
    this.channel.port1.close();
    this.channel.port2.close();
  }

  /** Main-to-Worker message that bypasses the executor (bug injection, T-WL8). */
  inject(message: unknown): void {
    this.channel.port1.postMessage(message);
  }

  private raise(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    setTimeout(() => {
      for (const listener of [...this.errorListeners]) {
        listener({ message } as unknown as Event);
      }
    }, 0);
  }
}

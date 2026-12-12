/**
 * The document-store cache of one generation (planning review section 8; TD-28 M3-D5).
 *
 * - **Key:** the chunk's artifact path, resolved from the manifest (one partition in v0.1).
 * - **Accounting:** declared `FileRef.bytes`, known before fetching and deterministic.
 * - **Budget:** `budgetBytes` bounds unpinned entries only. After each insert or pin change,
 *   unpinned entries are evicted in least-recently-used order until the total is within
 *   budget or only pinned entries remain. A chunk larger than the budget is still served.
 * - **Pinning:** the chunks of the most recent search (by request order) that completed are
 *   pinned. They stay cached under pressure, even above the budget, until a later search
 *   completes. `pin` re-inserts a pinned chunk that was evicted while the search ran, from
 *   the contents recorded for that search.
 * - **Deduplication:** one shared load per chunk. A failed load is never cached: every waiter
 *   gets the same error, and the next request loads again.
 * - **Disposal:** aborts in-flight loads, rejects their waiters with the disposal error,
 *   clears everything, and rejects later requests with the same error.
 *
 * Eviction only decides whether a chunk is fetched again. Core keeps references to the chunk
 * arrays it receives, so it can never change a response.
 */
import type { DocStoreReader, FileRef, StoredDocument } from '@yoursearch/core';

import { SearchClientError } from '../errors.ts';
import { ArtifactError } from './fetch-artifact.ts';
import { ignore } from './http.ts';

export type Chunk = readonly StoredDocument[];

export interface DocStoreOptions {
  /** Retention budget for unpinned chunks, in declared bytes. `0` keeps only pinned chunks. */
  readonly budgetBytes: number;
  /** The manifest's reference for a chunk, or `undefined` if the manifest lists none. */
  readonly resolve: (partitionId: string, chunk: number) => FileRef | undefined;
  /** Fetch, verify, and parse one chunk. The signal is aborted when the store is disposed. */
  readonly load: (ref: FileRef, signal: AbortSignal) => Promise<Chunk>;
  /**
   * Called synchronously when a load fails, before any waiter can observe the failure. The
   * host uses it to invalidate the generation first (section 7.5, host rule 1).
   */
  readonly onLoadError?: (error: unknown) => void;
}

interface Entry {
  readonly ref: FileRef;
  readonly chunk: Chunk;
}

interface Flight {
  readonly promise: Promise<Chunk>;
  readonly reject: (error: SearchClientError) => void;
}

/** The chunks one search requested, with their contents once loaded. */
export class ChunkUsage {
  /** Request order; a usage only replaces the pins of an earlier request. */
  readonly seq: number;
  readonly loaded = new Map<string, Entry>();

  constructor(seq: number) {
    this.seq = seq;
  }
}

/** Snapshot of the cache, for tests and diagnostics. */
export interface DocStoreStats {
  /** Cached paths, least recently used first. */
  readonly cached: readonly string[];
  readonly cachedBytes: number;
  readonly pinned: readonly string[];
  readonly inFlight: readonly string[];
}

export class DocStore {
  /** The reader handed to core's `openIndex`. */
  readonly reader: DocStoreReader;
  private readonly options: DocStoreOptions;
  private readonly controller = new AbortController();
  /** Least recently used first (Map insertion order). */
  private readonly entries = new Map<string, Entry>();
  private readonly flights = new Map<string, Flight>();
  private pinned: ReadonlySet<string> = new Set();
  private pinnedSeq = 0;
  private cachedBytes = 0;
  private recording: ChunkUsage | undefined;
  private disposedWith: SearchClientError | undefined;

  constructor(options: DocStoreOptions) {
    this.options = options;
    this.reader = { getChunk: (partitionId, chunk) => this.getChunk(partitionId, chunk) };
  }

  getChunk(partitionId: string, chunk: number): Promise<Chunk> {
    if (this.disposedWith !== undefined) return Promise.reject(this.disposedWith);
    const ref = this.options.resolve(partitionId, chunk);
    if (ref === undefined) {
      // Unreachable for parsed artifacts: core validates chunk numbers against the manifest.
      return Promise.reject(
        new SearchClientError(
          'INTERNAL_ERROR',
          `the index references chunk ${chunk} of partition ${partitionId}, which the manifest does not list`,
          { retryable: true },
        ),
      );
    }
    const key = ref.path;
    const usage = this.recording;
    const entry = this.entries.get(key);
    if (entry !== undefined) {
      this.entries.delete(key);
      this.entries.set(key, entry); // most recently used
      usage?.loaded.set(key, entry);
      return Promise.resolve(entry.chunk);
    }
    const promise = (this.flights.get(key) ?? this.start(key, ref)).promise;
    // Registered before the caller's own reaction, so the usage is complete when it settles.
    if (usage !== undefined)
      void promise.then((loaded) => usage.loaded.set(key, { ref, chunk: loaded }), ignore);
    return promise;
  }

  /**
   * Run `request` while recording the chunks it requests synchronously. Core requests every
   * chunk of a search before its first `await` (the same structure the scheduler relies on,
   * section 6.2). A chunk requested later is simply not pinned.
   */
  capture<T>(seq: number, request: () => T): { readonly value: T; readonly usage: ChunkUsage } {
    const usage = new ChunkUsage(seq);
    const previous = this.recording;
    this.recording = usage;
    try {
      return { value: request(), usage };
    } finally {
      this.recording = previous;
    }
  }

  /** Pin the chunks of a completed search, unless a later search already set the pins. */
  pin(usage: ChunkUsage): void {
    if (this.disposedWith !== undefined || usage.seq <= this.pinnedSeq) return;
    this.pinnedSeq = usage.seq;
    this.pinned = new Set(usage.loaded.keys());
    for (const [key, entry] of usage.loaded) {
      const cached = this.entries.get(key);
      if (cached === undefined) this.cachedBytes += entry.ref.bytes;
      this.entries.delete(key);
      this.entries.set(key, cached ?? entry);
    }
    this.evict();
  }

  /** Abort in-flight loads and reject everything, now and later, with `error`. Idempotent. */
  dispose(error: SearchClientError): void {
    if (this.disposedWith !== undefined) return;
    this.disposedWith = error;
    const flights = [...this.flights.values()];
    this.flights.clear();
    this.entries.clear();
    this.pinned = new Set();
    this.cachedBytes = 0;
    this.controller.abort();
    for (const flight of flights) flight.reject(error);
  }

  stats(): DocStoreStats {
    return {
      cached: [...this.entries.keys()],
      cachedBytes: this.cachedBytes,
      pinned: [...this.pinned],
      inFlight: [...this.flights.keys()],
    };
  }

  private start(key: string, ref: FileRef): Flight {
    const loading = new Promise<Chunk>((resolve) => {
      resolve(this.options.load(ref, this.controller.signal));
    }).then(
      (chunk) => {
        if (this.flights.get(key) === flight) {
          this.flights.delete(key);
          this.retain(key, { ref, chunk });
        }
        return chunk;
      },
      (error: unknown) => {
        if (this.flights.get(key) === flight) {
          this.flights.delete(key);
          this.options.onLoadError?.(error);
        }
        throw error;
      },
    );
    let reject: (error: SearchClientError) => void = ignore;
    const promise = new Promise<Chunk>((resolvePromise, rejectPromise) => {
      reject = rejectPromise;
      loading.then(resolvePromise, rejectPromise);
    });
    const flight: Flight = { promise, reject };
    this.flights.set(key, flight);
    return flight;
  }

  private retain(key: string, entry: Entry): void {
    if (this.entries.has(key)) return; // re-inserted by pin() while loading
    this.entries.set(key, entry);
    this.cachedBytes += entry.ref.bytes;
    this.evict();
  }

  private evict(): void {
    for (const [key, entry] of this.entries) {
      if (this.cachedBytes <= this.options.budgetBytes) return;
      if (this.pinned.has(key)) continue;
      this.entries.delete(key);
      this.cachedBytes -= entry.ref.bytes;
    }
  }
}

/**
 * Parse a verified chunk's text: a JSON array of objects with a string `id`. Anything else is
 * not what a build writes (TD-28: `INDEX_INTEGRITY_FAILED`, which invalidates the generation).
 */
export function parseChunk(text: string, path: string): Chunk {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw malformed(path, 'is not valid JSON');
  }
  if (!Array.isArray(value)) throw malformed(path, 'is not a JSON array');
  for (const item of value as unknown[]) {
    if (
      typeof item !== 'object' ||
      item === null ||
      Array.isArray(item) ||
      typeof (item as { id?: unknown }).id !== 'string'
    ) {
      throw malformed(path, 'contains an entry that is not a document with a string id');
    }
  }
  return value as StoredDocument[];
}

function malformed(path: string, detail: string): ArtifactError {
  return new ArtifactError('INDEX_INTEGRITY_FAILED', `document-store chunk ${path} ${detail}`, {
    path,
    reason: 'malformed',
    retryable: true,
  });
}

/**
 * The executor host: one generation's load pipeline, index, and document store (planning
 * review sections 2.2, 7.1, 7.5, and 8; TD-28). The same code runs inside the Worker and on
 * the main thread; only the transport around it differs (steps S5 and S6).
 *
 * **Loading** (`loadHost`): manifest stage (`loadManifest`), then each index file streamed at
 * its exact declared size, verified, decoded, and parsed, then core's `openIndex`. Failures
 * are thrown as `SearchClientError` or core's `YourSearchError`; a failed artifact carries its
 * reload path (`reloadPathOf`). Nothing is cached across load attempts: every call builds a
 * new generation with its own document store and in-flight map.
 *
 * **Requests** never reject. They resolve to an outcome: a result with this generation's
 * `buildId`, or an error with `generationLost`. Caller signals are never passed to core
 * (TD-28 T1): cancellation belongs to the main-thread scheduler.
 *
 * **Generation invalidation** (section 7.5, host rules). A chunk HTTP 404 or 410, a size or
 * SHA-256 mismatch, invalid UTF-8, or malformed chunk JSON means this generation's files are
 * gone or wrong. At the moment the failure is detected, before the failing request settles,
 * the host records the error `E`, aborts every in-flight chunk fetch, and rejects every chunk
 * waiter with `E`. From then on it produces no results: every request, including one that
 * completes later and every new one, resolves to error `E` with `generationLost: true`. Any
 * other chunk failure (network, other HTTP statuses) fails only the requests that needed the
 * chunk; the generation stays valid.
 */
import {
  openIndex,
  parseSerializedPartition,
  type FileRef,
  type SearchIndex,
  type SearchRequest,
  type SearchResponse,
  type SerializedPartition,
  type SuggestRequest,
  type SuggestResponse,
} from '@yoursearch/core';

import { SearchClientError } from '../errors.ts';
import { DocStore, parseChunk, type Chunk, type ChunkUsage } from './docstore.ts';
import { ArtifactError, decodeArtifactText, fetchArtifact } from './fetch-artifact.ts';
import { throwIfAborted, type FetchLike } from './http.ts';
import type { Sha256Hex } from './integrity.ts';
import { loadManifest, type LoadedManifest } from './load-manifest.ts';
import { startPhase } from './timing.ts';

export type Integrity = 'verified' | 'unavailable';

export interface HostOptions {
  /** The configured manifest URL, already validated by `resolveManifestUrl`. */
  readonly manifestUrl: URL;
  /** Limit for the summed index files and for each chunk (declared bytes). */
  readonly maxIndexRawBytes: number;
  /** Retention budget of the document-store cache (declared bytes of unpinned chunks). */
  readonly docStoreCacheBytes: number;
  /** Paths that failed verification in an earlier attempt: fetched with `cache: 'reload'`. */
  readonly reloadPaths: ReadonlySet<string>;
  readonly fetch: FetchLike;
  /** `undefined` where `crypto.subtle` is missing: integrity is then `'unavailable'`. */
  readonly sha256: Sha256Hex | undefined;
  /** The load attempt's signal. Aborting it cancels loading, or disposes a loaded host. */
  readonly signal: AbortSignal;
  /** Index bytes received so far, of the declared total. Never decreases. */
  readonly onProgress?: (loadedBytes: number, totalBytes: number) => void;
  /**
   * Called once the manifest is validated, with every artifact path it declares (index
   * files and chunks). The Worker uses it to check reload paths before sending them.
   */
  readonly onManifest?: (artifactPaths: ReadonlySet<string>) => void;
}

export type HostOutcome<T> =
  | { readonly ok: true; readonly buildId: string; readonly result: T }
  | { readonly ok: false; readonly error: unknown; readonly generationLost: boolean };

type Failure = Extract<HostOutcome<never>, { ok: false }>;

export interface Host {
  /** The `buildId` of this generation's manifest (validated by `parseManifest`). */
  readonly buildId: string;
  readonly integrity: Integrity;
  /**
   * Run a search. `onReleased` is called once the engine phase is over (or skipped), before
   * the outcome resolves; the next request may then start (section 6.2).
   */
  search(request: SearchRequest, onReleased?: () => void): Promise<HostOutcome<SearchResponse>>;
  /** Run a suggestion request; `onReleased` as for `search`. */
  suggest(request: SuggestRequest, onReleased?: () => void): Promise<HostOutcome<SuggestResponse>>;
  /** Abort chunk fetches and end the generation. Later requests resolve to `ABORTED`. */
  dispose(): void;
}

/** Load one generation. Rejects with `SearchClientError` or core's `YourSearchError`. */
export async function loadHost(options: HostOptions): Promise<Host> {
  const { signal } = options;
  const endManifest = startPhase('manifest');
  const loaded = await loadManifest({
    manifestUrl: options.manifestUrl,
    maxIndexRawBytes: options.maxIndexRawBytes,
    fetch: options.fetch,
    signal,
  });
  endManifest();
  options.onManifest?.(
    new Set(
      loaded.manifest.partitions.flatMap((p) => [
        p.index.path,
        ...p.docStore.chunks.map((c) => c.path),
      ]),
    ),
  );
  const total = loaded.indexBytes;
  options.onProgress?.(0, total);

  const partitions = new Map<string, SerializedPartition>();
  let done = 0;
  for (const partition of loaded.manifest.partitions) {
    const ref = partition.index;
    const base = done;
    const endFetch = startPhase('index-fetch');
    // An object, not a let: TypeScript does not track assignments made in callbacks.
    const verify: { end?: () => void } = {};
    const artifact = await fetchArtifact({
      ref,
      url: loaded.artifactUrl(ref),
      origin: loaded.origin,
      maxBytes: options.maxIndexRawBytes,
      reloadPaths: options.reloadPaths,
      sha256: options.sha256,
      fetch: options.fetch,
      signal,
      onProgress: (received) => options.onProgress?.(base + received, total),
      onBodyRead: () => {
        endFetch();
        if (options.sha256 !== undefined) verify.end = startPhase('verify');
      },
    });
    verify.end?.();
    done += ref.bytes;
    const endParse = startPhase('parse');
    // The buffer is dropped here; only the parsed partition is kept until openIndex.
    partitions.set(
      partition.id,
      parseSerializedPartition(decodeArtifactText(artifact.bytes, ref.path)),
    );
    endParse();
  }
  throwIfAborted(signal);
  const endOpen = startPhase('open');
  const host = new GenerationHost(loaded, partitions, options);
  endOpen();
  return host;
}

/**
 * Chunk failures that mean this generation's files are gone or are not what the build wrote
 * (TD-28 M3-D5). Transient failures (network, other HTTP statuses) are not among them.
 */
export function isGenerationLoss(error: unknown): error is ArtifactError {
  if (!(error instanceof ArtifactError)) return false;
  switch (error.reason) {
    case 'http-status':
      return error.status === 404 || error.status === 410;
    case 'size':
    case 'sha256':
    case 'encoding':
    case 'malformed':
      return true;
    default:
      return false;
  }
}

interface Started<T> {
  readonly value: Promise<T>;
  readonly usage?: ChunkUsage;
}

class GenerationHost implements Host {
  readonly buildId: string;
  readonly integrity: Integrity;
  private readonly index: SearchIndex;
  private readonly store: DocStore;
  private readonly signal: AbortSignal;
  private readonly onAbort = (): void => {
    this.dispose();
  };
  /** Set once: generation lost (invalidated) or disposed. */
  private stopped: Failure | undefined;
  private seq = 0;

  constructor(
    loaded: LoadedManifest,
    partitions: ReadonlyMap<string, SerializedPartition>,
    options: HostOptions,
  ) {
    const { manifest } = loaded;
    this.buildId = manifest.buildId;
    this.integrity = options.sha256 === undefined ? 'unavailable' : 'verified';
    this.signal = options.signal;
    const chunks = new Map(manifest.partitions.map((p) => [p.id, p.docStore.chunks]));
    const loadChunk = async (ref: FileRef, signal: AbortSignal): Promise<Chunk> => {
      const artifact = await fetchArtifact({
        ref,
        url: loaded.artifactUrl(ref),
        origin: loaded.origin,
        maxBytes: options.maxIndexRawBytes,
        reloadPaths: options.reloadPaths,
        sha256: options.sha256,
        fetch: options.fetch,
        signal,
      });
      return parseChunk(decodeArtifactText(artifact.bytes, ref.path), ref.path);
    };
    this.store = new DocStore({
      budgetBytes: options.docStoreCacheBytes,
      resolve: (partitionId, chunk) => chunks.get(partitionId)?.[chunk],
      load: loadChunk,
      onLoadError: (error) => {
        if (isGenerationLoss(error)) this.stop({ ok: false, error, generationLost: true });
      },
    });
    try {
      // Throws INDEX_FORMAT_UNSUPPORTED (for example, more than one partition: T-M9) or
      // ANALYZER_MISMATCH. The runtime adds no pre-check of its own (section 7.0).
      this.index = openIndex({ manifest, partitions, docStore: this.store.reader });
    } catch (error) {
      this.store.dispose(disposedError());
      throw error;
    }
    this.signal.addEventListener('abort', this.onAbort, { once: true });
  }

  search(request: SearchRequest, onReleased?: () => void): Promise<HostOutcome<SearchResponse>> {
    const seq = ++this.seq;
    return this.run(() => this.store.capture(seq, () => this.index.search(request)), onReleased);
  }

  suggest(request: SuggestRequest, onReleased?: () => void): Promise<HostOutcome<SuggestResponse>> {
    return this.run(() => ({ value: this.index.suggest(request) }), onReleased);
  }

  dispose(): void {
    this.signal.removeEventListener('abort', this.onAbort);
    this.stop({ ok: false, error: disposedError(), generationLost: false });
  }

  private async run<T>(
    start: () => Started<T>,
    onReleased: (() => void) | undefined,
  ): Promise<HostOutcome<T>> {
    const before = this.failure();
    if (before !== undefined) {
      onReleased?.();
      return before;
    }
    let started: Started<T>;
    try {
      // Core runs the engine phase synchronously and returns at its first await.
      started = start();
    } catch (error) {
      onReleased?.();
      return this.failure() ?? { ok: false, error, generationLost: false };
    }
    onReleased?.();
    try {
      const result = await started.value;
      const after = this.failure();
      if (after !== undefined) return after;
      if (started.usage !== undefined) this.store.pin(started.usage);
      return { ok: true, buildId: this.buildId, result };
    } catch (error) {
      return this.failure() ?? { ok: false, error, generationLost: false };
    }
  }

  /** The failure every request now resolves to, if the generation is lost or disposed. */
  private failure(): Failure | undefined {
    return this.stopped;
  }

  private stop(failure: Failure & { readonly error: SearchClientError }): void {
    if (this.stopped !== undefined) return;
    // Recorded before the store rejects any waiter (section 7.5, host rule 1).
    this.stopped = failure;
    this.store.dispose(failure.error);
  }
}

function disposedError(): SearchClientError {
  return new SearchClientError('ABORTED', 'the search host was disposed', { retryable: false });
}

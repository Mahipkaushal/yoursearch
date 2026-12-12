/**
 * The contract between the main-thread client and an executor (planning review sections
 * 2.2, 6.2, and 7.5; TD-28). An executor runs the host: on the main thread (the local
 * executor) or in a Worker (step S6). The scheduler, the state machine, and generation
 * tracking stay on the main thread and see only this contract, so both execution modes
 * behave identically.
 *
 * - `Launch` starts one load attempt (one generation) and never rejects.
 * - A `Session` is a loaded generation. Its requests never reject either: they resolve to
 *   an outcome whose errors are already re-created as the caller's error classes (section
 *   7.0), so an outcome can be handed to a caller as is.
 * - Aborting the attempt's signal cancels loading or, once loaded, ends the session: its
 *   in-flight chunk fetches are aborted and its document store is dropped.
 */
import type {
  SearchRequest,
  SearchResponse,
  SuggestRequest,
  SuggestResponse,
  YourSearchError,
} from '@yoursearch/core';

import type { SearchClientError } from '../errors.ts';
import type { Integrity } from '../host/host.ts';

export type { Integrity };

/** What a caller's promise can reject with (TD-28 M3-D2). */
export type CallerError = YourSearchError | SearchClientError;

/** Why a Worker was not used (section 7.4). */
export type Fallback = 'unsupported' | 'blocked' | 'failed' | 'mismatch';

export interface AttemptConfig {
  /** Absolute, validated http(s) URL of the manifest. */
  readonly manifestUrl: URL;
  readonly maxIndexRawBytes: number;
  readonly docStoreCacheBytes: number;
  /** Artifact paths that failed verification in an earlier attempt (M3-D16). */
  readonly reloadPaths: ReadonlySet<string>;
  /** Aborted when the attempt ends: destroy, invalidation, or a failed load. */
  readonly signal: AbortSignal;
  /** Index bytes received so far, of the declared total. Never decreases. */
  readonly onProgress: (loadedBytes: number, totalBytes: number) => void;
  /**
   * The executor failed after delivering its session (a Worker crash or protocol violation,
   * section 6.5 L8, L16): the generation is lost with `error` (`WORKER_FAILED`).
   */
  readonly onFailed: (error: CallerError) => void;
}

/** A load failure, or a request failure; `reloadPath` names an artifact to refetch. */
interface Failure {
  readonly error: CallerError;
  /** Artifact-relative path of the artifact that failed verification (M3-D16). */
  readonly reloadPath?: string;
}

export type LaunchResult =
  { readonly ok: true; readonly session: Session } | ({ readonly ok: false } & Failure);

export type Launch = (config: AttemptConfig) => Promise<LaunchResult>;

export type RequestOutcome<T> =
  | { readonly ok: true; readonly buildId: string; readonly result: T }
  | ({ readonly ok: false; readonly generationLost: boolean } & Failure);

export interface Session {
  /** The manifest `buildId` of this generation. */
  readonly buildId: string;
  readonly execution: 'worker' | 'main-thread';
  readonly integrity: Integrity;
  /** Why the main thread runs the search instead of a Worker (M3-D6); absent by choice. */
  readonly fallback?: Fallback;
  /**
   * Run a request. `onReleased` is called once the engine phase is over, at the latest
   * when the outcome is known; the scheduler may then start the next request (section 6.2).
   */
  search(request: SearchRequest, onReleased: () => void): Promise<RequestOutcome<SearchResponse>>;
  suggest(
    request: SuggestRequest,
    onReleased: () => void,
  ): Promise<RequestOutcome<SuggestResponse>>;
}

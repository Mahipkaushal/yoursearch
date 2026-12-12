/**
 * The local executor: runs the host on the main thread (planning review sections 2.2 and
 * 6.4; TD-28 M3-D9). The client loads this module with a dynamic `import()`, so that core
 * and the host stay out of the client entry and are fetched only when the main thread
 * actually runs the search.
 *
 * Errors are re-created at this boundary exactly as on the Worker path (section 7.0): core
 * errors as the caller's `YourSearchError`, client errors as `SearchClientError`, anything
 * else as `SearchClientError('INTERNAL_ERROR')`, which here also keeps the original
 * exception as its `cause`. Callers therefore see the same classes, codes, and messages in
 * both execution modes.
 */
import type {
  SearchRequest,
  SearchResponse,
  SuggestRequest,
  SuggestResponse,
} from '@yoursearch/core';

import { toCallerError } from '../errors.ts';
import { reloadPathOf } from '../host/fetch-artifact.ts';
import { loadHost, type Host, type HostOutcome, type Integrity } from '../host/host.ts';
import type { FetchLike } from '../host/http.ts';
import { subtleSha256, type Sha256Hex } from '../host/integrity.ts';
import { cloneFailure, type RequestKind } from './clone.ts';
import type { AttemptConfig, CallerError, Launch, RequestOutcome, Session } from './types.ts';

export interface LocalEnvironment {
  /** Default: the global `fetch`, looked up at call time. */
  readonly fetch?: FetchLike;
  /** Default: `crypto.subtle` of the global scope, or `undefined` where it is missing. */
  readonly sha256?: Sha256Hex | undefined;
}

/** A `Launch` that runs each generation on the main thread. */
export function createLocalLaunch(environment: LocalEnvironment = {}): Launch {
  return (config) => launch(config, environment);
}

/** The local executor with the global `fetch` and `crypto`. */
export const launchLocal: Launch = createLocalLaunch();

async function launch(config: AttemptConfig, environment: LocalEnvironment) {
  try {
    const host = await loadHost({
      manifestUrl: config.manifestUrl,
      maxIndexRawBytes: config.maxIndexRawBytes,
      docStoreCacheBytes: config.docStoreCacheBytes,
      reloadPaths: config.reloadPaths,
      fetch: environment.fetch ?? ((input, init) => fetch(input, init)),
      sha256: 'sha256' in environment ? environment.sha256 : subtleSha256(globalThis.crypto),
      // Aborting the attempt cancels loading, or disposes the loaded host.
      signal: config.signal,
      onProgress: config.onProgress,
    });
    return { ok: true as const, session: new LocalSession(host) };
  } catch (error) {
    return { ok: false as const, ...failure(error) };
  }
}

class LocalSession implements Session {
  readonly buildId: string;
  readonly execution = 'main-thread';
  readonly integrity: Integrity;
  private readonly host: Host;

  constructor(host: Host) {
    this.host = host;
    this.buildId = host.buildId;
    this.integrity = host.integrity;
  }

  // Requests are structured-cloned at dispatch, as postMessage does on the Worker path: the
  // host never sees the caller's object, and an uncloneable request fails the same way.
  search(request: SearchRequest, onReleased: () => void): Promise<RequestOutcome<SearchResponse>> {
    return this.run('search', request, onReleased, (copy) => this.host.search(copy, onReleased));
  }

  suggest(
    request: SuggestRequest,
    onReleased: () => void,
  ): Promise<RequestOutcome<SuggestResponse>> {
    return this.run('suggest', request, onReleased, (copy) => this.host.suggest(copy, onReleased));
  }

  private run<R, T>(
    kind: RequestKind,
    request: R,
    onReleased: () => void,
    call: (copy: R) => Promise<HostOutcome<T>>,
  ): Promise<RequestOutcome<T>> {
    let copy: R;
    try {
      copy = structuredClone(request);
    } catch (error) {
      onReleased();
      return Promise.resolve(cloneFailure(kind, error));
    }
    return settle(call(copy));
  }
}

/** Convert a host outcome; host requests never reject, but a defect must not escape. */
async function settle<T>(pending: Promise<HostOutcome<T>>): Promise<RequestOutcome<T>> {
  let outcome: HostOutcome<T>;
  try {
    outcome = await pending;
  } catch (error) {
    return { ok: false, generationLost: false, ...failure(error) };
  }
  if (outcome.ok) return outcome;
  return { ok: false, generationLost: outcome.generationLost, ...failure(outcome.error) };
}

function failure(error: unknown): { error: CallerError; reloadPath?: string } {
  const reloadPath = reloadPathOf(error);
  const converted = toCallerError(error);
  return reloadPath === undefined ? { error: converted } : { error: converted, reloadPath };
}

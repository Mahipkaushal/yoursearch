/**
 * A scriptable executor for scheduler and lifecycle tests. Every launch and every request
 * waits until the test settles it, and the engine slot is released only when the test says
 * so (or, with `release: 'sync'`, during the call, as the local executor does).
 */
import type {
  SearchRequest,
  SearchResponse,
  SuggestRequest,
  SuggestResponse,
} from '@yoursearch/core';

import type {
  AttemptConfig,
  CallerError,
  Launch,
  LaunchResult,
  RequestOutcome,
  Session,
} from '../src/executor/types.ts';
import { deferred, type Deferred } from './helpers.ts';

export const BUILD_A = 'a'.repeat(64);
export const BUILD_B = 'b'.repeat(64);

type Kind = 'search' | 'suggest';
type AnyResponse = SearchResponse | SuggestResponse;

/** A minimal response of the right kind; `tag` lets tests tell responses apart. */
export function fakeResponse(kind: Kind, buildId: string, q: string): AnyResponse {
  return kind === 'search'
    ? ({
        buildId,
        query: { q, terms: [q], relaxed: false, truncated: false },
        total: 0,
        results: [],
        page: { limit: 10, offset: 0 },
        facets: {},
      } as unknown as SearchResponse)
    : { buildId, query: { q, terms: [q], truncated: false }, suggestions: [] };
}

export class FakeRun {
  readonly kind: Kind;
  readonly q: string;
  readonly session: FakeSession;
  released = false;
  private readonly outcome = deferred<RequestOutcome<AnyResponse>>();
  private readonly onReleased: () => void;

  constructor(kind: Kind, q: string, session: FakeSession, onReleased: () => void) {
    this.kind = kind;
    this.q = q;
    this.session = session;
    this.onReleased = onReleased;
  }

  get promise(): Promise<RequestOutcome<AnyResponse>> {
    return this.outcome.promise;
  }

  /** Report the end of the engine phase. */
  release(): void {
    this.released = true;
    this.onReleased();
  }

  /** Complete with a response carrying `buildId` (default: the session's). */
  ok(buildId = this.session.buildId, resultBuildId = buildId): void {
    this.outcome.resolve({
      ok: true,
      buildId,
      result: fakeResponse(this.kind, resultBuildId, this.q),
    });
  }

  fail(error: CallerError, generationLost = false, reloadPath?: string): void {
    this.outcome.resolve(
      reloadPath === undefined
        ? { ok: false, error, generationLost }
        : { ok: false, error, generationLost, reloadPath },
    );
  }

  /** Break the contract: the outcome promise rejects. */
  reject(error: Error): void {
    this.outcome.reject(error);
  }
}

export class FakeSession implements Session {
  readonly buildId: string;
  readonly execution: 'worker' | 'main-thread';
  readonly integrity: 'verified' | 'unavailable';
  readonly runs: FakeRun[] = [];
  private readonly releaseMode: 'sync' | 'manual';

  constructor(options: {
    buildId: string;
    execution: 'worker' | 'main-thread';
    integrity: 'verified' | 'unavailable';
    release: 'sync' | 'manual';
  }) {
    this.buildId = options.buildId;
    this.execution = options.execution;
    this.integrity = options.integrity;
    this.releaseMode = options.release;
  }

  search(request: SearchRequest, onReleased: () => void): Promise<RequestOutcome<SearchResponse>> {
    return this.run('search', request.q, onReleased) as Promise<RequestOutcome<SearchResponse>>;
  }

  suggest(
    request: SuggestRequest,
    onReleased: () => void,
  ): Promise<RequestOutcome<SuggestResponse>> {
    return this.run('suggest', request.q, onReleased) as Promise<RequestOutcome<SuggestResponse>>;
  }

  /** The most recent run with query text `q`. */
  runFor(q: string): FakeRun {
    for (let i = this.runs.length - 1; i >= 0; i--) {
      const run = this.runs[i];
      if (run?.q === q) return run;
    }
    throw new Error(`no run for ${q}`);
  }

  get queries(): string[] {
    return this.runs.map((r) => r.q);
  }

  private run(kind: Kind, q: string, onReleased: () => void): Promise<RequestOutcome<AnyResponse>> {
    const run = new FakeRun(kind, q, this, onReleased);
    this.runs.push(run);
    if (this.releaseMode === 'sync') run.release();
    return run.promise;
  }
}

export class FakeLaunch {
  readonly config: AttemptConfig;
  session: FakeSession | undefined;
  private readonly result: Deferred<LaunchResult> = deferred();

  constructor(config: AttemptConfig) {
    this.config = config;
  }

  get promise(): Promise<LaunchResult> {
    return this.result.promise;
  }

  succeed(
    options: {
      buildId?: string;
      execution?: 'worker' | 'main-thread';
      integrity?: 'verified' | 'unavailable';
      release?: 'sync' | 'manual';
    } = {},
  ): FakeSession {
    const session = new FakeSession({
      buildId: options.buildId ?? BUILD_A,
      execution: options.execution ?? 'main-thread',
      integrity: options.integrity ?? 'verified',
      release: options.release ?? 'manual',
    });
    this.session = session;
    this.result.resolve({ ok: true, session });
    return session;
  }

  fail(error: CallerError, reloadPath?: string): void {
    this.result.resolve(
      reloadPath === undefined ? { ok: false, error } : { ok: false, error, reloadPath },
    );
  }

  /** Break the contract: the launch promise rejects (as a failed dynamic import does). */
  reject(error: Error): void {
    this.result.reject(error);
  }

  progress(loadedBytes: number, totalBytes: number): void {
    this.config.onProgress(loadedBytes, totalBytes);
  }
}

export class FakeExecutor {
  readonly launches: FakeLaunch[] = [];

  readonly launch: Launch = (config) => {
    const launch = new FakeLaunch(config);
    this.launches.push(launch);
    return launch.promise;
  };

  /** The most recent launch. */
  get last(): FakeLaunch {
    const launch = this.launches.at(-1);
    if (launch === undefined) throw new Error('nothing was launched');
    return launch;
  }
}

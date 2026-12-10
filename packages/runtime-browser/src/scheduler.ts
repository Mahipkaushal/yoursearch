/**
 * The main-thread request scheduler (planning review sections 6.1, 6.2, and 7.5; TD-28
 * M3-D5, M3-D7, T1, and T6). It is the same in both execution modes.
 *
 * - **One engine slot.** One request runs the engine at a time. The slot is taken when a
 *   request is dispatched and freed when the executor releases it (the engine phase is
 *   over), or at the latest when its outcome arrives.
 * - **Two lanes**, `search` and `suggest`, each with **strict latest-wins**. A new request
 *   supersedes every earlier unsettled request in its lane: a queued one is dropped and a
 *   dispatched one has its result discarded. Both settle at once with `ABORTED`. A lane
 *   therefore never delivers results out of order. When the slot is free, the oldest queued
 *   request across both lanes is dispatched.
 * - **Caller cancellation.** An aborted signal settles its request at once with `ABORTED`.
 *   A queued request is never dispatched; a dispatched one runs on, and its result is
 *   discarded. Signals never reach the executor or core (T1).
 * - **Generations.** Requests are dispatched only to the attached generation and are tagged
 *   with it. `lose` ends a generation: it is marked invalid, and every unsettled request,
 *   dispatched or queued, in either lane, is rejected with the same error object (T6).
 * - **One delivery point** (`deliver`). A caller's promise resolves only there, and only if
 *   the request is still unsettled, its generation is the attached, valid one, and the
 *   response carries that generation's `buildId` (V2 to V4). Late outcomes for settled
 *   requests are dropped.
 */
import type { SearchResponse, SuggestResponse } from '@yoursearch/core';

import { SearchClientError, toCallerError } from './errors.ts';
import type { CallerError, RequestOutcome, Session } from './executor/types.ts';

export type Lane = 'search' | 'suggest';

type AnyResponse = SearchResponse | SuggestResponse;

/** Starts a request on a session; the lane decides which session method it calls. */
export type Start<T extends AnyResponse> = (
  session: Session,
  onReleased: () => void,
) => Promise<RequestOutcome<T>>;

/** One generation (load attempt) as the scheduler sees it. */
export class Generation {
  readonly id: number;
  readonly session: Session;
  /** False once the generation is lost or its client destroyed. */
  valid = true;

  constructor(id: number, session: Session) {
    this.id = id;
    this.session = session;
  }
}

export interface SchedulerHooks {
  /**
   * An outcome reported generation loss for a generation that was still valid. The
   * handler is expected to call `lose`; requests the handler leaves unsettled are rejected
   * with `error` afterwards.
   */
  readonly onGenerationLost: (
    generation: Generation,
    error: CallerError,
    reloadPath: string | undefined,
  ) => void;
}

interface Job {
  readonly lane: Lane;
  readonly start: Start<AnyResponse>;
  readonly resolve: (value: AnyResponse) => void;
  readonly reject: (error: CallerError) => void;
  readonly cleanup: () => void;
  settled: boolean;
  released: boolean;
  generation: Generation | undefined;
}

const LANE_NAMES: Readonly<Record<Lane, string>> = {
  search: 'search',
  suggest: 'suggestion request',
};

export class Scheduler {
  private readonly hooks: SchedulerHooks;
  private generation: Generation | undefined;
  /** Queued (not dispatched) requests, oldest first; at most one per lane. */
  private readonly queue: Job[] = [];
  /** Dispatched requests whose caller is still waiting. */
  private readonly dispatched = new Set<Job>();
  /** The dispatched request holding the engine slot. */
  private busy: Job | undefined;
  private pumping = false;

  constructor(hooks: SchedulerHooks) {
    this.hooks = hooks;
  }

  /**
   * Queue a request. It is dispatched once a generation is attached and the slot is free.
   * The caller is expected to have checked the signal; an already aborted one still
   * rejects without dispatching.
   */
  submit<T extends AnyResponse>(lane: Lane, start: Start<T>, signal?: AbortSignal): Promise<T> {
    if (signal?.aborted === true) return Promise.reject(callerAborted(lane));
    return new Promise<T>((resolve, reject) => {
      const onAbort = (): void => {
        this.settle(job, () => {
          reject(callerAborted(lane));
        });
        this.unqueue(job);
      };
      const job: Job = {
        lane,
        start,
        resolve: resolve as (value: AnyResponse) => void,
        reject,
        cleanup: () => signal?.removeEventListener('abort', onAbort),
        settled: false,
        released: false,
        generation: undefined,
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      this.supersede(lane);
      this.queue.push(job);
      this.pump();
    });
  }

  /** Start dispatching to `generation` (a freshly loaded one). */
  attach(generation: Generation): void {
    this.generation = generation;
    this.busy = undefined;
    this.pump();
  }

  /**
   * End `generation` because it was lost: mark it invalid, detach it, and reject every
   * unsettled request with `error`. Returns false, doing nothing, when `generation` is not
   * the attached, valid one (it was already lost, or replaced).
   */
  lose(generation: Generation, error: CallerError): boolean {
    if (generation !== this.generation || !generation.valid) return false;
    generation.valid = false;
    this.generation = undefined;
    this.busy = undefined;
    this.failAll(error);
    return true;
  }

  /**
   * Reject every unsettled request, dispatched or queued, with the same `error`, and stop
   * dispatching: a load that failed, or the client destroyed.
   */
  failAll(error: CallerError): void {
    if (this.generation !== undefined) this.generation.valid = false;
    this.generation = undefined;
    this.busy = undefined;
    const jobs = [...this.dispatched, ...this.queue];
    this.dispatched.clear();
    this.queue.length = 0;
    for (const job of jobs) {
      this.settle(job, () => {
        job.reject(error);
      });
    }
  }

  private supersede(lane: Lane): void {
    for (const job of [...this.dispatched, ...this.queue]) {
      if (job.lane !== lane) continue;
      this.settle(job, () => {
        job.reject(
          new SearchClientError(
            'ABORTED',
            `the ${LANE_NAMES[lane]} was superseded by a newer one`,
            { retryable: false },
          ),
        );
      });
      this.dispatched.delete(job);
      this.unqueue(job);
    }
  }

  /**
   * Dispatch while a generation is attached and the slot is free. Re-entrant calls (an
   * executor that releases the slot synchronously, as the local one does) return at once;
   * the running loop picks up the change.
   */
  private pump(): void {
    if (this.pumping) return;
    this.pumping = true;
    try {
      for (;;) {
        const generation = this.generation;
        if (generation === undefined || this.busy !== undefined) return;
        const job = this.queue.shift();
        if (job === undefined) return;
        this.dispatch(job, generation);
      }
    } finally {
      this.pumping = false;
    }
  }

  private dispatch(job: Job, generation: Generation): void {
    job.generation = generation;
    this.busy = job;
    this.dispatched.add(job);
    let pending: Promise<RequestOutcome<AnyResponse>>;
    try {
      pending = job.start(generation.session, () => {
        this.release(job);
      });
    } catch (error) {
      pending = Promise.resolve(unexpected(error));
    }
    pending.then(
      (outcome) => {
        this.deliver(job, outcome);
      },
      (error: unknown) => {
        this.deliver(job, unexpected(error));
      },
    );
  }

  private release(job: Job): void {
    if (job.released) return;
    job.released = true;
    if (this.busy !== job) return;
    this.busy = undefined;
    this.pump();
  }

  /** The single place where a caller's promise can resolve (section 7.5). */
  private deliver(job: Job, outcome: RequestOutcome<AnyResponse>): void {
    this.dispatched.delete(job);
    try {
      this.accept(job, outcome);
    } finally {
      // An outcome implies the release, if the executor has not reported it (section 6.2).
      // Released only now: after a loss nothing queued may be dispatched to that generation.
      this.release(job);
    }
  }

  private accept(job: Job, outcome: RequestOutcome<AnyResponse>): void {
    // Superseded, aborted, or settled by generation loss or destroy: the outcome is late.
    if (job.settled) return;
    const generation = job.generation;
    if (generation === undefined || generation !== this.generation || !generation.valid) {
      // Unreachable: ending a generation settles all of its requests.
      this.settle(job, () => {
        job.reject(internal('an outcome arrived for a request of an ended generation'));
      });
      return;
    }
    if (outcome.ok) {
      const { buildId } = generation.session;
      if (outcome.buildId !== buildId || outcome.result.buildId !== buildId) {
        // V2/V3. On the main-thread path a mismatch can only be a defect (T-WL13).
        this.settle(job, () => {
          job.reject(internal(`a response carried a buildId other than ${buildId}`));
        });
        return;
      }
      this.settle(job, () => {
        job.resolve(outcome.result);
      });
      return;
    }
    if (outcome.generationLost) {
      this.hooks.onGenerationLost(generation, outcome.error, outcome.reloadPath);
    }
    this.settle(job, () => {
      job.reject(outcome.error);
    });
  }

  private settle(job: Job, action: () => void): void {
    if (job.settled) return;
    job.settled = true;
    job.cleanup();
    action();
  }

  private unqueue(job: Job): void {
    const at = this.queue.indexOf(job);
    if (at !== -1) this.queue.splice(at, 1);
  }
}

function callerAborted(lane: Lane): SearchClientError {
  return new SearchClientError('ABORTED', `the ${LANE_NAMES[lane]} was aborted by its caller`, {
    retryable: false,
  });
}

function internal(message: string): SearchClientError {
  return new SearchClientError('INTERNAL_ERROR', message, { retryable: true });
}

/** An executor broke its contract by throwing or rejecting (a defect). */
function unexpected(error: unknown): RequestOutcome<never> {
  return { ok: false, generationLost: false, error: toCallerError(error) };
}

/**
 * Worker protocol v1 (planning review sections 6.3 and 6.5; TD-28 M3-D8, revision 3, and
 * the clarifications approved during implementation).
 *
 * Main -> Worker: `init`, `search`, `suggest` (sent only after a compatible `hello`).
 * Worker -> main: `hello`, `progress`, `ready`, `released`, `result`, `error`.
 *
 * Both sides validate what they receive. The validators below check shape and types and
 * return a fresh message, or `undefined` for anything malformed, which the receiver treats
 * as a protocol violation (fail closed, TD-28 T2). State-dependent rules (which message may
 * arrive when, `buildId` equality V2/V3, request kinds) are checked by the executor.
 * Unknown extra fields are ignored.
 */
import type {
  SearchRequest,
  SearchResponse,
  SuggestRequest,
  SuggestResponse,
} from '@yoursearch/core';

import { parseSerializedError, type SerializedError } from './errors.ts';
import { isArtifactName } from './url-rules.ts';

export const PROTOCOL_VERSION = 1;

/**
 * Identifies the runtime build: `<package name>@<version>`, generated from package.json at
 * build time. A Worker whose `hello` reports another value (for example a stale cached
 * `worker.js` next to a newer client) is not used (fallback `'mismatch'`).
 */
export { RUNTIME } from './runtime-version.ts';

export interface InitMessage {
  readonly v: 1;
  readonly type: 'init';
  /** Absolute http(s) URL, resolved on the main thread. */
  readonly manifestUrl: string;
  readonly limits: { readonly maxIndexRawBytes: number; readonly docStoreCacheBytes: number };
  /** Artifact paths to fetch with `cache: 'reload'` (M3-D16). */
  readonly reloadPaths: readonly string[];
}

export interface RequestMessage<K extends 'search' | 'suggest' = 'search' | 'suggest'> {
  readonly v: 1;
  readonly type: K;
  readonly id: number;
  readonly request: K extends 'search' ? SearchRequest : SuggestRequest;
}

export type ToWorker = InitMessage | RequestMessage<'search'> | RequestMessage<'suggest'>;

export type FromWorker =
  | { readonly v: 1; readonly type: 'hello'; readonly protocol: number; readonly runtime: string }
  | {
      readonly v: 1;
      readonly type: 'progress';
      readonly loadedBytes: number;
      readonly totalBytes: number | null;
    }
  | {
      readonly v: 1;
      readonly type: 'ready';
      readonly integrity: 'verified' | 'unavailable';
      /** The manifest `buildId` of this generation (V1: 64 lowercase hex characters). */
      readonly buildId: string;
    }
  | { readonly v: 1; readonly type: 'released'; readonly id: number }
  | {
      readonly v: 1;
      readonly type: 'result';
      readonly id: number;
      readonly buildId: string;
      readonly result: SearchResponse | SuggestResponse;
    }
  | {
      readonly v: 1;
      readonly type: 'error';
      /** `null`: the error is for `init`. */
      readonly id: number | null;
      readonly error: SerializedError;
      readonly generationLost: boolean;
      /** An artifact of this generation that failed verification (bare file name). */
      readonly reloadPath?: string;
    };

const BUILD_ID = /^[0-9a-f]{64}$/;

/** Validate a message received from the Worker. */
export function parseFromWorker(data: unknown): FromWorker | undefined {
  const m = envelope(data);
  if (m === undefined) return undefined;
  switch (m.type) {
    case 'hello':
      return Number.isSafeInteger(m.protocol) && typeof m.runtime === 'string'
        ? { v: 1, type: 'hello', protocol: m.protocol as number, runtime: m.runtime }
        : undefined;
    case 'progress': {
      const { loadedBytes, totalBytes } = m;
      if (!isCount(loadedBytes)) return undefined;
      if (totalBytes !== null && !(isCount(totalBytes) && totalBytes >= loadedBytes)) {
        return undefined;
      }
      return { v: 1, type: 'progress', loadedBytes, totalBytes };
    }
    case 'ready':
      return (m.integrity === 'verified' || m.integrity === 'unavailable') && isBuildId(m.buildId)
        ? { v: 1, type: 'ready', integrity: m.integrity, buildId: m.buildId }
        : undefined;
    case 'released':
      return isId(m.id) ? { v: 1, type: 'released', id: m.id } : undefined;
    case 'result':
      return isId(m.id) && typeof m.buildId === 'string' && isResponse(m.result)
        ? { v: 1, type: 'result', id: m.id, buildId: m.buildId, result: m.result }
        : undefined;
    case 'error': {
      const error = parseSerializedError(m.error);
      if (error === undefined || (m.id !== null && !isId(m.id))) return undefined;
      if (typeof m.generationLost !== 'boolean') return undefined;
      const base = { v: 1, type: 'error', id: m.id, error, generationLost: m.generationLost };
      if (!('reloadPath' in m) || m.reloadPath === undefined) return base as FromWorker;
      return isArtifactName(m.reloadPath)
        ? ({ ...base, reloadPath: m.reloadPath } as FromWorker)
        : undefined;
    }
    default:
      return undefined;
  }
}

/** Validate a message received from the main thread (inside the Worker). */
export function parseToWorker(data: unknown): ToWorker | undefined {
  const m = envelope(data);
  if (m === undefined) return undefined;
  switch (m.type) {
    case 'init': {
      const limits = record(m.limits);
      if (typeof m.manifestUrl !== 'string' || !isHttpUrl(m.manifestUrl)) return undefined;
      if (limits === undefined) return undefined;
      const { maxIndexRawBytes, docStoreCacheBytes } = limits;
      if (!isCount(maxIndexRawBytes) || maxIndexRawBytes < 1 || !isCount(docStoreCacheBytes)) {
        return undefined;
      }
      if (!Array.isArray(m.reloadPaths) || !m.reloadPaths.every(isArtifactName)) return undefined;
      return {
        v: 1,
        type: 'init',
        manifestUrl: m.manifestUrl,
        limits: { maxIndexRawBytes, docStoreCacheBytes },
        reloadPaths: [...m.reloadPaths],
      };
    }
    case 'search':
    case 'suggest':
      // The request's content is validated by core (QUERY_INVALID).
      return isId(m.id) && record(m.request) !== undefined
        ? ({ v: 1, type: m.type, id: m.id, request: m.request } as ToWorker)
        : undefined;
    default:
      return undefined;
  }
}

/** V1: the format `parseManifest` enforces for `buildId`. */
export function isBuildId(value: unknown): value is string {
  return typeof value === 'string' && BUILD_ID.test(value);
}

function envelope(data: unknown): (Record<string, unknown> & { type: unknown }) | undefined {
  const m = record(data);
  return m?.v === PROTOCOL_VERSION && typeof m.type === 'string'
    ? (m as Record<string, unknown> & { type: unknown })
    : undefined;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function isCount(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

function isId(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 1;
}

/** A search or suggest response; which one is checked against the request's kind. */
function isResponse(value: unknown): value is SearchResponse | SuggestResponse {
  const r = record(value);
  return (
    r !== undefined &&
    typeof r.buildId === 'string' &&
    (Array.isArray(r.results) || Array.isArray(r.suggestions))
  );
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

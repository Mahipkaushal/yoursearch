/**
 * Protocol v1 message validation (planning review sections 6.3 and 6.5 L13, L15; TD-28
 * clarifications for `reloadPath`): shapes and types only. State rules are tested with the
 * executor.
 */
import { describe, expect, it } from 'vitest';

import { isArtifactName } from '../src/host/urls.ts';
import { isBuildId, parseFromWorker, parseToWorker, PROTOCOL_VERSION } from '../src/protocol.ts';
import { BUILD_A, fakeResponse } from './fake-executor.ts';

const clientError = { origin: 'client', code: 'INDEX_FETCH_FAILED', message: 'x', retryable: true };

describe('messages from the Worker', () => {
  const valid: Array<[string, Record<string, unknown>]> = [
    ['hello', { v: 1, type: 'hello', protocol: 1, runtime: 'r' }],
    ['progress without a total', { v: 1, type: 'progress', loadedBytes: 0, totalBytes: null }],
    ['progress', { v: 1, type: 'progress', loadedBytes: 5, totalBytes: 5 }],
    ['ready', { v: 1, type: 'ready', integrity: 'unavailable', buildId: BUILD_A }],
    ['released', { v: 1, type: 'released', id: 1 }],
    [
      'search result',
      {
        v: 1,
        type: 'result',
        id: 2,
        buildId: BUILD_A,
        result: fakeResponse('search', BUILD_A, 'q'),
      },
    ],
    [
      'suggest result',
      {
        v: 1,
        type: 'result',
        id: 2,
        buildId: BUILD_A,
        result: fakeResponse('suggest', BUILD_A, 'q'),
      },
    ],
    ['init error', { v: 1, type: 'error', id: null, error: clientError, generationLost: false }],
    [
      'request error with a reload path',
      {
        v: 1,
        type: 'error',
        id: 3,
        error: clientError,
        generationLost: true,
        reloadPath: 'p.docs.0001.abc.json',
      },
    ],
    [
      'unexpected-origin error',
      {
        v: 1,
        type: 'error',
        id: 3,
        error: { origin: 'unexpected', name: 'TypeError', message: 'x' },
        generationLost: false,
      },
    ],
    ['extra fields', { v: 1, type: 'released', id: 1, extra: true }],
  ];

  it.each(valid)('accepts %s', (_name, message) => {
    const parsed = parseFromWorker(message);
    expect(parsed).toBeDefined();
    expect(parsed).not.toBe(message); // a fresh object
    expect(parsed).not.toHaveProperty('extra');
  });

  const invalid: Array<[string, unknown]> = [
    ['null', null],
    ['a string', 'hello'],
    ['an array', [1]],
    ['v: 2', { v: 2, type: 'released', id: 1 }],
    ['a missing v', { type: 'released', id: 1 }],
    ['an unknown type', { v: 1, type: 'cancel', id: 1 }],
    ['a non-string type', { v: 1, type: 7 }],
    ['hello without runtime', { v: 1, type: 'hello', protocol: 1 }],
    ['hello with a fractional protocol', { v: 1, type: 'hello', protocol: 1.5, runtime: 'r' }],
    ['negative progress', { v: 1, type: 'progress', loadedBytes: -1, totalBytes: null }],
    ['progress above its total', { v: 1, type: 'progress', loadedBytes: 6, totalBytes: 5 }],
    ['progress without totalBytes', { v: 1, type: 'progress', loadedBytes: 1 }],
    ['ready without buildId (V1)', { v: 1, type: 'ready', integrity: 'verified' }],
    ['ready with a numeric buildId', { v: 1, type: 'ready', integrity: 'verified', buildId: 7 }],
    [
      'ready with an uppercase buildId',
      { v: 1, type: 'ready', integrity: 'verified', buildId: 'A'.repeat(64) },
    ],
    [
      'ready with a short buildId',
      { v: 1, type: 'ready', integrity: 'verified', buildId: 'a'.repeat(63) },
    ],
    [
      'ready with an unknown integrity',
      { v: 1, type: 'ready', integrity: 'skip', buildId: BUILD_A },
    ],
    ['released with id 0', { v: 1, type: 'released', id: 0 }],
    ['released with a string id', { v: 1, type: 'released', id: '1' }],
    ['released without id', { v: 1, type: 'released' }],
    [
      'result without buildId',
      { v: 1, type: 'result', id: 1, result: fakeResponse('search', BUILD_A, 'q') },
    ],
    ['result without a response', { v: 1, type: 'result', id: 1, buildId: BUILD_A }],
    [
      'result whose response has no list',
      { v: 1, type: 'result', id: 1, buildId: BUILD_A, result: { buildId: BUILD_A } },
    ],
    [
      'error with an unknown code',
      {
        v: 1,
        type: 'error',
        id: 1,
        error: { ...clientError, code: 'NOPE' },
        generationLost: false,
      },
    ],
    ['error without generationLost', { v: 1, type: 'error', id: 1, error: clientError }],
    [
      'error with a fractional id',
      { v: 1, type: 'error', id: 1.5, error: clientError, generationLost: false },
    ],
  ];

  it.each(invalid)('rejects %s', (_name, message) => {
    expect(parseFromWorker(message)).toBeUndefined();
  });

  const badPaths = [
    'https://evil.test/p.json',
    '//evil.test/p.json',
    '/abs/p.json',
    '../p.json',
    'a/../p.json',
    'dir/p.json',
    'dir\\p.json',
    'p.json?x=1',
    'p.json#frag',
    'p%2Fq.json',
    '%2e%2e',
    '..',
    '.',
    '.hidden',
    '',
    ' p.json',
    'p json',
    'a'.repeat(300),
  ];

  it.each(badPaths)('rejects the reload path %j', (reloadPath) => {
    expect(isArtifactName(reloadPath)).toBe(false);
    expect(
      parseFromWorker({
        v: 1,
        type: 'error',
        id: 1,
        error: clientError,
        generationLost: true,
        reloadPath,
      }),
    ).toBeUndefined();
  });

  it('rejects a non-string reload path', () => {
    expect(
      parseFromWorker({
        v: 1,
        type: 'error',
        id: 1,
        error: clientError,
        generationLost: true,
        reloadPath: 5,
      }),
    ).toBeUndefined();
  });

  it('accepts the file names a build writes', () => {
    for (const path of ['p0.index.0123456789abcdef.json', 'p0.docs.0001.0123456789abcdef.json']) {
      expect(isArtifactName(path)).toBe(true);
    }
  });

  it('isBuildId follows the manifest format', () => {
    expect(isBuildId(BUILD_A)).toBe(true);
    expect(isBuildId(`${BUILD_A}0`)).toBe(false);
  });
});

describe('messages from the main thread', () => {
  const init = {
    v: PROTOCOL_VERSION,
    type: 'init',
    manifestUrl: 'https://site.test/search/manifest.json',
    limits: { maxIndexRawBytes: 100, docStoreCacheBytes: 0 },
    reloadPaths: ['p.index.json'],
  };

  it('accepts init, search, and suggest', () => {
    expect(parseToWorker(init)).toEqual(init);
    expect(parseToWorker({ v: 1, type: 'search', id: 1, request: { q: 'x' } })).toBeDefined();
    expect(parseToWorker({ v: 1, type: 'suggest', id: 2, request: { q: 'x' } })).toBeDefined();
  });

  const invalid: Array<[string, unknown]> = [
    ['a non-object', 'init'],
    ['v: 2', { ...init, v: 2 }],
    ['an unknown type', { ...init, type: 'preload' }],
    ['a relative manifest URL', { ...init, manifestUrl: 'manifest.json' }],
    ['a non-http manifest URL', { ...init, manifestUrl: 'file:///manifest.json' }],
    ['missing limits', { ...init, limits: undefined }],
    ['a zero size limit', { ...init, limits: { maxIndexRawBytes: 0, docStoreCacheBytes: 0 } }],
    ['a NaN budget', { ...init, limits: { maxIndexRawBytes: 1, docStoreCacheBytes: Number.NaN } }],
    ['a traversing reload path', { ...init, reloadPaths: ['../x'] }],
    ['non-array reload paths', { ...init, reloadPaths: 'x' }],
    ['a request without id', { v: 1, type: 'search', request: { q: 'x' } }],
    ['a request with id 0', { v: 1, type: 'search', id: 0, request: { q: 'x' } }],
    ['a non-object request', { v: 1, type: 'suggest', id: 1, request: 'x' }],
  ];

  it.each(invalid)('rejects %s', (_name, message) => {
    expect(parseToWorker(message)).toBeUndefined();
  });
});

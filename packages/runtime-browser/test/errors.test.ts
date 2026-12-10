import { YourSearchError } from '@yoursearch/core';
import { describe, expect, it } from 'vitest';

import {
  CLIENT_ERROR_CODES,
  CORE_ERROR_CODES,
  deserializeError,
  parseSerializedError,
  SearchClientError,
  serializeError,
  type SerializedError,
} from '../src/errors.ts';
import * as publicApi from '../src/index.ts';

/** Simulate crossing a Worker boundary: serialize, structured-clone, validate, re-create. */
const roundTrip = (error: unknown): YourSearchError | SearchClientError => {
  const parsed = parseSerializedError(structuredClone(serializeError(error)));
  if (parsed === undefined) throw new Error('round trip produced an invalid serialized error');
  return deserializeError(parsed);
};

describe('SearchClientError (T-ER3)', () => {
  it('carries name, code, retryable, and a code-prefixed message', () => {
    const error = new SearchClientError('INDEX_FETCH_FAILED', 'manifest returned 404', {
      retryable: true,
    });
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('SearchClientError');
    expect(error.code).toBe('INDEX_FETCH_FAILED');
    expect(error.retryable).toBe(true);
    expect(error.message).toBe('INDEX_FETCH_FAILED: manifest returned 404');
    expect(new SearchClientError('INDEX_TOO_LARGE', 'x', { retryable: false }).retryable).toBe(
      false,
    );
  });

  it('is not a YourSearchError: core errors keep their own class (TD-28, M3-D2)', () => {
    const error = new SearchClientError('WORKER_FAILED', 'crashed', { retryable: true });
    expect(error).not.toBeInstanceOf(YourSearchError);
  });

  it('keeps a cause only when one is given', () => {
    const cause = new TypeError('underlying');
    expect(new SearchClientError('INTERNAL_ERROR', 'x', { retryable: true, cause }).cause).toBe(
      cause,
    );
    expect('cause' in new SearchClientError('ABORTED', 'x', { retryable: false })).toBe(false);
  });
});

describe('error round trip across the executor boundary (T-ER5)', () => {
  it('re-creates core errors as the caller YourSearchError without doubling the prefix', () => {
    const original = new YourSearchError('INDEX_FORMAT_UNSUPPORTED', 'formatVersion 2');
    expect(serializeError(original)).toEqual({
      origin: 'core',
      code: 'INDEX_FORMAT_UNSUPPORTED',
      message: 'formatVersion 2',
    });
    const recreated = roundTrip(original);
    expect(recreated).toBeInstanceOf(YourSearchError);
    expect(recreated.code).toBe('INDEX_FORMAT_UNSUPPORTED');
    expect(recreated.message).toBe(original.message);
  });

  it.each([true, false])('re-creates client errors with retryable=%s', (retryable) => {
    const original = new SearchClientError('INDEX_INTEGRITY_FAILED', 'hash mismatch', {
      retryable,
    });
    const recreated = roundTrip(original);
    expect(recreated).toBeInstanceOf(SearchClientError);
    expect(recreated.code).toBe('INDEX_INTEGRITY_FAILED');
    expect((recreated as SearchClientError).retryable).toBe(retryable);
    expect(recreated.message).toBe(original.message);
  });

  it('recognizes a YourSearchError from another copy of core by shape', () => {
    // The Worker bundle and the fallback chunk may carry their own copy of core.
    class ForeignYourSearchError extends Error {
      override readonly name = 'YourSearchError';
      readonly code: string;
      constructor(code: string, message: string) {
        super(`${code}: ${message}`);
        this.code = code;
      }
    }
    const recreated = roundTrip(new ForeignYourSearchError('QUERY_INVALID', 'limit too large'));
    expect(recreated).toBeInstanceOf(YourSearchError);
    expect(recreated.code).toBe('QUERY_INVALID');
    expect(recreated.message).toBe('QUERY_INVALID: limit too large');
  });

  it('treats a lookalike with an unknown code as unexpected', () => {
    const fake = Object.assign(new Error('NOPE: x'), { name: 'YourSearchError', code: 'NOPE' });
    expect(serializeError(fake).origin).toBe('unexpected');
  });

  it('maps unexpected exceptions to INTERNAL_ERROR with the original name', () => {
    const recreated = roundTrip(new TypeError('boom'));
    expect(recreated).toBeInstanceOf(SearchClientError);
    expect(recreated.code).toBe('INTERNAL_ERROR');
    expect((recreated as SearchClientError).retryable).toBe(true);
    expect(recreated.message).toBe('INTERNAL_ERROR: TypeError: boom');
  });

  it('serializes thrown non-Error values without throwing', () => {
    expect(serializeError('plain string')).toEqual({
      origin: 'unexpected',
      name: 'string',
      message: 'plain string',
    });
    const hostile = {
      toString(): string {
        throw new Error('no');
      },
    };
    expect(serializeError(hostile)).toEqual({
      origin: 'unexpected',
      name: 'object',
      message: 'unprintable thrown value',
    });
  });
});

describe('parseSerializedError', () => {
  it('accepts every listed code for its origin', () => {
    for (const code of CORE_ERROR_CODES) {
      expect(parseSerializedError({ origin: 'core', code, message: 'm' })).toEqual({
        origin: 'core',
        code,
        message: 'm',
      });
    }
    for (const code of CLIENT_ERROR_CODES) {
      expect(
        parseSerializedError({ origin: 'client', code, message: 'm', retryable: false }),
      ).toEqual({ origin: 'client', code, message: 'm', retryable: false });
    }
  });

  const malformed: ReadonlyArray<[string, unknown]> = [
    ['null', null],
    ['array', []],
    ['string', 'error'],
    ['unknown origin', { origin: 'other', code: 'ABORTED', message: 'm' }],
    [
      'core origin with a client-only code',
      { origin: 'core', code: 'WORKER_FAILED', message: 'm' },
    ],
    [
      'client origin with a core-only code',
      { origin: 'client', code: 'QUERY_INVALID', message: 'm', retryable: true },
    ],
    ['client error without retryable', { origin: 'client', code: 'ABORTED', message: 'm' }],
    [
      'client error with non-boolean retryable',
      { origin: 'client', code: 'ABORTED', message: 'm', retryable: 'yes' },
    ],
    ['non-string message', { origin: 'core', code: 'QUERY_INVALID', message: 1 }],
    ['unexpected without name', { origin: 'unexpected', message: 'm' }],
  ];

  it.each(malformed)('rejects: %s', (_name, value) => {
    expect(parseSerializedError(value)).toBeUndefined();
  });

  it('returns a fresh object without extra properties', () => {
    const input = { origin: 'core', code: 'QUERY_INVALID', message: 'm', extra: true };
    const parsed = parseSerializedError(input) as SerializedError;
    expect(parsed).not.toBe(input);
    expect(parsed).toEqual({ origin: 'core', code: 'QUERY_INVALID', message: 'm' });
  });
});

describe('public API', () => {
  it('exports createSearchClient and SearchClientError at runtime, nothing else', () => {
    expect(Object.keys(publicApi).sort()).toEqual(['SearchClientError', 'createSearchClient']);
  });
});

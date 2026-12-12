/**
 * Error classification by shape (M4 planning review section 5.10). The real error classes
 * come from core and the runtime; copies with the same shape (another bundle's class) must
 * be recognized the same way.
 */
import { YourSearchError } from '@yoursearch/core';
import { SearchClientError } from '@yoursearch/runtime-browser';
import { describe, expect, it } from 'vitest';

import { classifyError } from '../src/controller/errors.ts';

/** A class with the same shape as the runtime's, as another bundle would define it. */
class CopiedClientError extends Error {
  override readonly name = 'SearchClientError';
  readonly code: string;
  readonly retryable: boolean;

  constructor(code: string, message: string, retryable: boolean) {
    super(message);
    this.code = code;
    this.retryable = retryable;
  }
}

describe('classifyError', () => {
  it('classifies client errors with their own retryable flag', () => {
    const retryable = new SearchClientError('INDEX_FETCH_FAILED', 'offline', { retryable: true });
    expect(classifyError(retryable)).toEqual({
      kind: 'client',
      code: 'INDEX_FETCH_FAILED',
      message: retryable.message,
      retryable: true,
    });
    const fatal = new SearchClientError('INDEX_TOO_LARGE', 'too big', { retryable: false });
    expect(classifyError(fatal)).toMatchObject({ kind: 'client', retryable: false });
  });

  it('classifies core errors as not retryable', () => {
    const error = new YourSearchError('QUERY_INVALID', 'limit must be an integer');
    expect(classifyError(error)).toEqual({
      kind: 'core',
      code: 'QUERY_INVALID',
      message: error.message,
      retryable: false,
    });
    expect(classifyError(new YourSearchError('DOCSTORE_INVALID', 'x'))).toMatchObject({
      kind: 'core',
      code: 'DOCSTORE_INVALID',
    });
  });

  it('classifies ABORTED from either class as a cancellation', () => {
    const client = new SearchClientError('ABORTED', 'superseded', { retryable: false });
    const core = new YourSearchError('ABORTED', 'signal');
    expect(classifyError(client)).toMatchObject({ kind: 'aborted', code: 'ABORTED' });
    expect(classifyError(core)).toMatchObject({ kind: 'aborted', code: 'ABORTED' });
  });

  it('recognizes errors by shape, not by class identity', () => {
    expect(classifyError(new CopiedClientError('WORKER_FAILED', 'crashed', true))).toMatchObject({
      kind: 'client',
      code: 'WORKER_FAILED',
      retryable: true,
    });
    expect(
      classifyError({ name: 'YourSearchError', code: 'ANALYZER_MISMATCH', message: 'v1 vs v2' }),
    ).toMatchObject({ kind: 'core', code: 'ANALYZER_MISMATCH', message: 'v1 vs v2' });
  });

  it('treats anything else as an unexpected, retryable INTERNAL_ERROR', () => {
    const cases: unknown[] = [
      new TypeError('boom'),
      'a string',
      null,
      undefined,
      42,
      // Right name, unknown code.
      { name: 'SearchClientError', code: 'NOT_A_CODE', message: 'x', retryable: true },
      // A client error without a boolean retryable flag.
      { name: 'SearchClientError', code: 'INDEX_FETCH_FAILED', message: 'x' },
      // A core code under the client class name, and the reverse.
      { name: 'SearchClientError', code: 'QUERY_INVALID', message: 'x', retryable: false },
      { name: 'YourSearchError', code: 'WORKER_FAILED', message: 'x' },
      // A plain object with a known code but no class name.
      { code: 'QUERY_INVALID', message: 'x' },
    ];
    for (const error of cases) {
      expect(classifyError(error)).toMatchObject({
        kind: 'unexpected',
        code: 'INTERNAL_ERROR',
        retryable: true,
      });
    }
    expect(classifyError(new TypeError('boom')).message).toBe('boom');
    expect(classifyError('a string').message).toBe('a string');
    expect(classifyError(null).message).toContain('null');
  });
});

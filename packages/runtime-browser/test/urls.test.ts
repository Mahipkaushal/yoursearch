import { describe, expect, it } from 'vitest';

import { SearchClientError } from '../src/errors.ts';
import { assertSameOrigin, finalResponseUrl, resolveArtifactUrl } from '../src/host/urls.ts';
import { resolveManifestUrl } from '../src/url-rules.ts';
import { MANIFEST_URL, respond, SITE } from './helpers.ts';

const clientError = (fn: () => unknown): SearchClientError => {
  try {
    fn();
  } catch (error) {
    if (error instanceof SearchClientError) return error;
    throw error;
  }
  throw new Error('expected a SearchClientError');
};

describe('resolveManifestUrl (T-O7)', () => {
  it('accepts absolute http(s) URLs and URL objects', () => {
    expect(resolveManifestUrl('https://site.test/a/manifest.json', undefined).href).toBe(
      'https://site.test/a/manifest.json',
    );
    expect(resolveManifestUrl('http://localhost:8080/manifest.json', undefined).href).toBe(
      'http://localhost:8080/manifest.json',
    );
    expect(resolveManifestUrl(new URL('https://site.test/m.json'), undefined).href).toBe(
      'https://site.test/m.json',
    );
  });

  it('resolves relative URLs against the page base URL', () => {
    expect(resolveManifestUrl('search/manifest.json', `${SITE}/docs/page.html`).href).toBe(
      `${SITE}/docs/search/manifest.json`,
    );
    expect(resolveManifestUrl('/yoursearch/manifest.json', `${SITE}/docs/page.html`).href).toBe(
      `${SITE}/yoursearch/manifest.json`,
    );
  });

  it('keeps the query and drops the fragment', () => {
    expect(resolveManifestUrl(`${SITE}/manifest.json?v=2#top`, undefined).href).toBe(
      `${SITE}/manifest.json?v=2`,
    );
  });

  it('does not mutate a URL object passed in', () => {
    const input = new URL(`${SITE}/manifest.json#x`);
    resolveManifestUrl(input, undefined);
    expect(input.hash).toBe('#x');
  });

  const rejected: ReadonlyArray<[string, string, string | undefined]> = [
    ['relative without a base', 'manifest.json', undefined],
    ['unparseable', 'http://', undefined],
    ['data:', 'data:application/json,{}', undefined],
    ['javascript:', 'javascript:alert(1)', undefined],
    ['file:', 'file:///etc/manifest.json', undefined],
    ['blob:', 'blob:https://site.test/1234', undefined],
    ['ftp:', 'ftp://site.test/manifest.json', undefined],
    ['credentials', 'https://user:secret@site.test/manifest.json', undefined],
    ['username only', 'https://user@site.test/manifest.json', undefined],
  ];

  it.each(rejected)('throws TypeError: %s', (_name, input, base) => {
    expect(() => resolveManifestUrl(input, base)).toThrow(TypeError);
  });

  it('never echoes credentials in the error message', () => {
    expect(() =>
      resolveManifestUrl('https://user:secret@site.test/manifest.json', undefined),
    ).toThrow(/^manifestUrl must not contain credentials$/);
  });
});

describe('finalResponseUrl', () => {
  it('uses the response URL after redirects', () => {
    const response = respond('{}', { url: `${SITE}/v2/manifest.json` });
    expect(finalResponseUrl(response, MANIFEST_URL).href).toBe(`${SITE}/v2/manifest.json`);
  });

  it('falls back to the requested URL for synthetic responses without a URL', () => {
    expect(finalResponseUrl(new Response('{}'), MANIFEST_URL)).toBe(MANIFEST_URL);
  });
});

describe('assertSameOrigin', () => {
  it('accepts the expected origin and rejects others as non-retryable fetch failures', () => {
    expect(() => {
      assertSameOrigin(new URL(`${SITE}/x`), SITE, 'x');
    }).not.toThrow();
    const error = clientError(() => {
      assertSameOrigin(new URL('https://cdn.example/x'), SITE, 'the manifest');
    });
    expect(error.code).toBe('INDEX_FETCH_FAILED');
    expect(error.retryable).toBe(false);
    expect(error.message).toContain('https://cdn.example');
  });
});

describe('resolveArtifactUrl (T-O2, defence in depth)', () => {
  it('resolves a bare file name next to the manifest', () => {
    expect(resolveArtifactUrl('default.index.0123456789abcdef.json', MANIFEST_URL, SITE).href).toBe(
      `${SITE}/search/default.index.0123456789abcdef.json`,
    );
  });

  it('resolves against the final manifest URL, ignoring its query', () => {
    const final = new URL(`${SITE}/v2/search/manifest.json?v=7`);
    expect(resolveArtifactUrl('a.json', final, SITE).href).toBe(`${SITE}/v2/search/a.json`);
  });

  const unsafe = [
    'a/b.json',
    '../secret.json',
    'a..json',
    './a.json',
    '.hidden.json',
    'https://evil.example/x.json',
    '//evil.example/x.json',
    'a.json?x=1',
    'a.json#frag',
    'a\\b.json',
    '',
  ];

  it.each(unsafe)('rejects %j as a non-retryable fetch failure', (path) => {
    const error = clientError(() => resolveArtifactUrl(path, MANIFEST_URL, SITE));
    expect(error.code).toBe('INDEX_FETCH_FAILED');
    expect(error.retryable).toBe(false);
  });

  it('rejects resolution when the manifest itself is on another origin', () => {
    const elsewhere = new URL('https://cdn.example/search/manifest.json');
    const error = clientError(() => resolveArtifactUrl('a.json', elsewhere, SITE));
    expect(error.code).toBe('INDEX_FETCH_FAILED');
    expect(error.retryable).toBe(false);
  });
});

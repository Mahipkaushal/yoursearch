/** C-U2: safeHref and resultHref (M4 planning review sections 5.13 and 11.1). */
import type { SearchResult, StoredDocument } from '@yoursearch/core';
import { describe, expect, it } from 'vitest';

import { resultHref, safeHref } from '../src/controller/href.ts';

const NUL = String.fromCharCode(0);
const SPACE_AND_CONTROLS = ` ${String.fromCharCode(1)}${String.fromCharCode(31)}`;

describe('safeHref (C-U2)', () => {
  it('allows http and https URLs', () => {
    expect(safeHref('https://example.com/docs#intro')).toBe('https://example.com/docs#intro');
    expect(safeHref('http://example.com/')).toBe('http://example.com/');
    expect(safeHref('HTTPS://EXAMPLE.COM/')).toBe('HTTPS://EXAMPLE.COM/');
  });

  it('allows relative URLs, which is how artifacts store document URLs', () => {
    for (const url of ['/docs/architecture', '/docs/architecture#execution-modes', 'page', '#a']) {
      expect(safeHref(url)).toBe(url);
    }
    expect(safeHref('?q=worker')).toBe('?q=worker');
  });

  it('allows protocol-relative URLs, which resolve to https', () => {
    expect(safeHref('//example.com/x')).toBe('//example.com/x');
  });

  it('rejects other schemes, whatever their case', () => {
    for (const url of [
      'javascript:alert(1)',
      'JavaScript:alert(1)',
      'JAVASCRIPT:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:msgbox(1)',
      'file:///etc/passwd',
      'mailto:someone@example.com',
      'ftp://example.com/',
      'blob:https://example.com/0',
    ]) {
      expect(safeHref(url), url).toBeUndefined();
    }
  });

  it('rejects javascript: URLs hidden by characters that browsers strip', () => {
    for (const url of [
      'java\tscript:alert(1)',
      'java\nscript:alert(1)',
      'java\rscript:alert(1)',
      `${SPACE_AND_CONTROLS}javascript:alert(1)`,
      ' javascript:alert(1)',
    ]) {
      expect(safeHref(url), JSON.stringify(url)).toBeUndefined();
    }
  });

  it('treats text that is not a scheme as a harmless relative path', () => {
    // A space cannot appear in a scheme, so browsers resolve this as a relative path too.
    expect(safeHref('javascript :alert(1)')).toBe('javascript :alert(1)');
  });

  it('rejects URLs with credentials', () => {
    expect(safeHref('https://user:secret@example.com/')).toBeUndefined();
    expect(safeHref('https://trusted.example@evil.example/')).toBeUndefined();
  });

  it('rejects empty, whitespace-only, unparsable, and non-string values', () => {
    expect(safeHref('')).toBeUndefined();
    expect(safeHref('   ')).toBeUndefined();
    expect(safeHref('http://[::1')).toBeUndefined();
    expect(safeHref(`https://exa${NUL}mple.com/`)).toBeUndefined();
    expect(safeHref(42 as unknown as string)).toBeUndefined();
  });
});

function result(url: string, headingUrl?: string): SearchResult {
  const document: StoredDocument = {
    id: 'd1',
    type: 'doc',
    title: 'Title',
    url,
    tags: [],
    headings: [],
    authors: [],
    source: 'docs',
  };
  return {
    id: 'd1',
    score: 1,
    document,
    snippet: { text: '', highlights: [] },
    titleHighlights: [],
    matchedTerms: [],
    ...(headingUrl === undefined ? {} : { bestHeading: { text: 'Heading', url: headingUrl } }),
  };
}

describe('resultHref (C-U2)', () => {
  it('prefers the best heading URL', () => {
    expect(resultHref(result('/docs/a', '/docs/a#usage'))).toBe('/docs/a#usage');
  });

  it('falls back to the document URL', () => {
    expect(resultHref(result('/docs/a'))).toBe('/docs/a');
  });

  it('applies the same rule to both', () => {
    expect(resultHref(result('javascript:alert(1)'))).toBeUndefined();
    expect(resultHref(result('/docs/a', 'javascript:alert(1)'))).toBeUndefined();
  });
});

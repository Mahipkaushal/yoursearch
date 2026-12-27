/**
 * The base path of the site (src/base.ts): links get it, and routes never have it. The browser
 * suite runs on a build with a base too (playwright.pages.config.ts).
 */
import { describe, expect, it } from 'vitest';

import { withBase, withoutBase } from '../src/base.ts';

describe('base path', () => {
  it('adds the base to paths of the site only', () => {
    expect(withBase('/docs/a#b', '/yoursearch/')).toBe('/yoursearch/docs/a#b');
    expect(withBase('/', '/yoursearch/')).toBe('/yoursearch/');
    expect(withBase('/docs/a', '/')).toBe('/docs/a');
    for (const href of ['#b', 'https://example.com/docs']) {
      expect(withBase(href, '/yoursearch/')).toBe(href);
    }
  });

  it('removes it again, and knows paths outside the site', () => {
    expect(withoutBase('/yoursearch/docs/a', '/yoursearch/')).toBe('/docs/a');
    expect(withoutBase('/yoursearch/', '/yoursearch/')).toBe('/');
    expect(withoutBase('/yoursearch', '/yoursearch/')).toBe('/');
    expect(withoutBase('/docs/a', '/')).toBe('/docs/a');
    for (const path of ['/', '/docs/a', '/yoursearch-old/docs/a']) {
      expect(withoutBase(path, '/yoursearch/')).toBeUndefined();
    }
  });
});

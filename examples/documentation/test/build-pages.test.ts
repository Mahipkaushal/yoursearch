/**
 * DOC-2 (M4 planning review section 11.7) on the real content: the prepared repository
 * documents (user guide included), the MDX page, and the JSON error reference. Every page has github-slugger
 * anchors equal to the ones the index stores, only the closed node set, and only
 * allowlisted components; and every document of the index has a page at its URL.
 *
 * Writes the gitignored content/generated/ and public/search/ of the example, as its build
 * does. Needs `pnpm build` first (the CLI and @yoursearch/ui).
 */
import { join } from 'node:path';

import { beforeAll, describe, expect, it } from 'vitest';

import { buildSite, ERRORS_ROUTE, type BuiltSite } from '../scripts/build-pages.ts';
import { prepareContent } from '../scripts/prepare-content.ts';
import {
  cliBuild,
  headingIds,
  openNodes,
  renderBody,
  startTags,
  type StoredDocument,
} from './helpers.ts';

const exampleDir = join(import.meta.dirname, '..');
let site: BuiltSite;
let documents: StoredDocument[];

// The CLI build takes a few seconds, longer under the full suite: the test timeout applies.
beforeAll(() => {
  prepareContent();
  documents = cliBuild(exampleDir, 'public/search');
  site = buildSite();
}, 60_000);

describe('DOC-2 page data', () => {
  it('builds a page for every document, plus the error overview', () => {
    expect(site.pages.map((p) => p.route).sort()).toEqual(
      [...documents.map((d) => d.url), ERRORS_ROUTE].sort(),
    );
    expect(documents).toHaveLength(41);
  });

  it('every document: same title, and every stored heading anchor exists on its page', () => {
    const problems: string[] = [];
    let anchors = 0;
    for (const doc of documents) {
      const page = site.pages.find((p) => p.route === doc.url);
      if (page === undefined) {
        problems.push(`no page for ${doc.url}`);
        continue;
      }
      if (page.title !== doc.title)
        problems.push(`${doc.url}: title ${page.title} != ${doc.title}`);
      const ids = new Set(headingIds(page.body));
      for (const heading of doc.headings ?? []) {
        if (heading.anchor === undefined) continue;
        anchors++;
        if (!ids.has(heading.anchor)) problems.push(`${doc.url}#${heading.anchor} missing`);
      }
    }
    expect(problems).toEqual([]);
    expect(anchors).toBeGreaterThan(150);
  });

  it('anchors are unique on every page', () => {
    for (const page of site.pages) {
      const ids = headingIds(page.body);
      expect(new Set(ids).size, page.route).toBe(ids.length);
    }
  });

  it('pages hold only the closed node set; the MDX page renders its Callout and nothing else', () => {
    for (const page of site.pages) expect(openNodes(page.body), page.route).toEqual([]);
    const about = site.pages.filter((p) => p.section === 'about');
    expect(about.map((p) => p.route)).toEqual(['/about/this-site']);
    expect(about[0]?.body.filter((b) => b.type === 'callout')).toHaveLength(1);
  });

  it('lists the user guide first, in reading order', () => {
    const guide = site.pages.filter((p) => p.section === 'guide').map((p) => p.route);
    expect(guide.slice(0, 3)).toEqual([
      '/guide/overview',
      '/guide/getting-started',
      '/guide/installation',
    ]);
    expect(site.pages[0]?.route).toBe('/guide/overview');
  });

  it('rendered pages contain no element or attribute from the source', () => {
    const allowed =
      /^<(?:h[1-6]|p|blockquote|ul|ol|li|span|div|table|thead|tbody|tr|th|td|pre|code|hr|em|strong|del|br|a)\b/;
    for (const page of site.pages) {
      for (const tag of startTags(renderBody(page))) {
        expect(tag, page.route).toMatch(allowed);
        expect(tag, page.route).not.toMatch(/\son\w+=|\sstyle=|javascript:|data:/i);
      }
    }
  });

  it('the only fallbacks are links to the planning records, which the site does not include', () => {
    expect(site.warnings.length).toBeGreaterThan(0);
    for (const warning of site.warnings) {
      expect(warning.message, `${warning.file}:${String(warning.line)}`).toMatch(
        /^link to ".*reviews\/[A-Z0-9_]+\.md" cannot be linked: shown as text$/,
      );
    }
  });

  it('relative links between documents become routes with their anchors', () => {
    const architecture = site.pages.find((p) => p.route === '/docs/architecture');
    const links = JSON.stringify(architecture?.body);
    expect(links).toMatch(
      /"href":"\/docs\/security-and-performance(#[a-z0-9-]+)?","internal":true/,
    );
    const ui = site.pages.find((p) => p.route === '/packages/ui');
    expect(JSON.stringify(ui?.body)).toContain('"href":"/docs/architecture","internal":true');
  });

  // M5 S2: the package READMEs link with absolute GitHub URLs (they are published to npm).
  // On this site, links to prepared documents stay internal routes.
  it('repository links in the package READMEs become routes; other links stay external', () => {
    const hrefs = (route: string): Array<{ href: string; internal: boolean }> => {
      const body = JSON.stringify(site.pages.find((p) => p.route === route)?.body ?? null);
      return [...body.matchAll(/"href":"([^"]*)","internal":(true|false)/g)].map((m) => ({
        href: m[1] ?? '',
        internal: m[2] === 'true',
      }));
    };
    const packages = site.pages.filter((p) => p.route.startsWith('/packages/'));
    expect(packages).toHaveLength(7);
    for (const page of packages) {
      for (const link of hrefs(page.route)) {
        // No link to a prepared document or package leaves the site.
        expect(link.href, page.route).not.toMatch(
          /^https:\/\/github\.com\/Mahipkaushal\/yoursearch\/(?:blob\/main\/docs\/[A-Z_]+\.md|tree\/main\/packages\/)/,
        );
        if (link.internal && !link.href.startsWith('#')) {
          const route = link.href.split('#')[0] ?? '';
          expect(
            site.pages.map((p) => p.route),
            `${page.route} -> ${link.href}`,
          ).toContain(route);
        }
      }
    }
    expect(hrefs('/packages/cli')).toEqual(
      expect.arrayContaining([
        { href: '/packages/runtime-browser', internal: true },
        { href: '/docs/content-model', internal: true },
        { href: 'https://github.com/Mahipkaushal/yoursearch', internal: false },
      ]),
    );
  });
});

import { describe, expect, it } from 'vitest';

import type { Heading, SearchResult } from '../src/index.ts';
import { buildAndOpen, doc } from './helpers.ts';

// bestHeading selection (ARCHITECTURE section 7.3). Each case is its own document.
const h = (depth: Heading['depth'], text: string, anchor?: string): Heading =>
  anchor === undefined ? { depth, text } : { depth, text, anchor };

const docs = [
  doc({
    id: 'title-only',
    title: 'Kubernetes probes',
    content: 'Liveness and readiness checks.',
    headings: [h(2, 'Liveness', 'liveness'), h(2, 'Readiness', 'readiness')],
  }),
  doc({
    id: 'heading-only',
    title: 'Deployment guide',
    content: 'Ship the application to production.',
    headings: [
      h(2, 'Prerequisites', 'prerequisites'),
      h(2, 'Rollback strategy', 'rollback-strategy'),
    ],
  }),
  doc({
    id: 'body-only',
    title: 'Caching basics',
    content: 'Use an etag header to validate cached responses.',
    headings: [h(2, 'Overview', 'overview')],
  }),
  doc({
    id: 'body-and-heading',
    title: 'Error handling',
    content: 'Wrap calls in try and catch. A retry loop helps with transient failures.',
    headings: [h(2, 'Exceptions', 'exceptions'), h(2, 'Retry loops', 'retry-loops')],
  }),
  doc({
    id: 'multiple',
    title: 'Authentication',
    content: 'Tokens and sessions.',
    headings: [
      h(2, 'Session cookies', 'session-cookies'),
      h(2, 'Token refresh', 'token-refresh'),
      h(2, 'Session token refresh flow', 'session-token-refresh-flow'),
    ],
  }),
  doc({
    id: 'duplicates',
    title: 'CLI reference',
    content: 'Commands for the tool.',
    headings: [h(2, 'Usage', 'usage'), h(2, 'Install', 'install'), h(2, 'Usage', 'usage-1')],
  }),
  doc({
    id: 'prefix-vs-exact',
    title: 'Formatting',
    content: 'Code style.',
    headings: [h(2, 'Formatters', 'formatters'), h(2, 'Format on save', 'format-on-save')],
  }),
  doc({
    id: 'code-subtoken',
    title: 'Hooks',
    content: 'React hooks.',
    headings: [
      h(2, 'useState basics', 'usestate-basics'),
      h(2, 'useEffect cleanup', 'useeffect-cleanup'),
    ],
  }),
  doc({
    id: 'no-anchor',
    title: 'Glossary',
    content: 'Terms.',
    headings: [h(2, 'Idempotency')],
  }),
];

const index = buildAndOpen(docs);

async function resultFor(
  q: string,
  id: string,
  extra: { prefix?: boolean; fuzzy?: boolean } = {},
): Promise<SearchResult> {
  const response = await index.search({ q, limit: 50, ...extra });
  const result = response.results.find((r) => r.id === id);
  if (result === undefined) throw new Error(`${id} not found for "${q}"`);
  return result;
}

describe('bestHeading', () => {
  it('title-only match: no bestHeading, URL stays the document URL', async () => {
    const result = await resultFor('kubernetes', 'title-only');
    expect(result.bestHeading).toBeUndefined();
  });

  it('heading-only match: that heading, with its anchor', async () => {
    const result = await resultFor('rollback', 'heading-only');
    expect(result.bestHeading).toEqual({
      text: 'Rollback strategy',
      anchor: 'rollback-strategy',
      url: '/heading-only#rollback-strategy',
    });
  });

  it('body-only match: no bestHeading', async () => {
    const result = await resultFor('etag', 'body-only');
    expect(result.bestHeading).toBeUndefined();
  });

  it('body and heading match: the heading is chosen, the snippet still comes from the body', async () => {
    const result = await resultFor('retry', 'body-and-heading');
    expect(result.bestHeading?.anchor).toBe('retry-loops');
    expect(result.snippet.text).toContain('retry loop');
    expect(result.snippet.highlights.length).toBeGreaterThan(0);
  });

  it('multiple matching headings: the one covering the most query terms wins', async () => {
    const result = await resultFor('session token refresh', 'multiple');
    expect(result.bestHeading?.anchor).toBe('session-token-refresh-flow');
  });

  it('multiple matching headings with equal coverage: the earliest wins', async () => {
    const result = await resultFor('session', 'multiple');
    expect(result.bestHeading?.anchor).toBe('session-cookies');
  });

  it('duplicate heading text with different anchors: the first occurrence, anchors preserved', async () => {
    const result = await resultFor('usage', 'duplicates');
    expect(result.bestHeading).toEqual({
      text: 'Usage',
      anchor: 'usage',
      url: '/duplicates#usage',
    });
    expect(result.document.headings.map((x) => x.anchor)).toEqual(['usage', 'install', 'usage-1']);
  });

  it('an exact match beats a prefix match in another heading', async () => {
    // "format" exactly matches "Format on save" and prefix-matches "Formatters".
    const result = await resultFor('format', 'prefix-vs-exact');
    expect(result.bestHeading?.anchor).toBe('format-on-save');
  });

  it('a prefix-only heading match is still found', async () => {
    const result = await resultFor('formatt', 'prefix-vs-exact');
    expect(result.bestHeading?.anchor).toBe('formatters');
  });

  it('a fuzzy-only heading match is still found', async () => {
    const result = await resultFor('rolback', 'heading-only', { prefix: false });
    expect(result.bestHeading?.anchor).toBe('rollback-strategy');
  });

  it('code sub-tokens match headings (`effect` -> "useEffect cleanup")', async () => {
    const result = await resultFor('effect', 'code-subtoken');
    expect(result.bestHeading?.anchor).toBe('useeffect-cleanup');
  });

  it('a heading without an anchor links to the document URL', async () => {
    const result = await resultFor('idempotency', 'no-anchor');
    expect(result.bestHeading).toEqual({ text: 'Idempotency', url: '/no-anchor' });
  });

  it('explains heading candidates', async () => {
    const response = await index.search({ q: 'session token', limit: 50 }, { explain: true });
    const candidates = response.results.find((r) => r.id === 'multiple')?.explain
      ?.headingCandidates;
    expect(candidates?.map((c) => [c.position, c.coveredTerms])).toEqual([
      [2, 2],
      [0, 1],
      [1, 1],
    ]);
  });
});

describe('bestHeading: truncated headings', () => {
  it('does not match terms that were cut from an over-long heading', async () => {
    // The pipeline (M2) applies heading limits once, before both indexing and storing.
    // Original heading: "Install guide for telemetry exporters"; after truncation: "Install guide".
    const index2 = buildAndOpen([
      doc({
        id: 't',
        title: 'Settings',
        content: 'Configure telemetry exporters.',
        headings: [h(2, 'Install guide', 'install-guide')],
      }),
    ]);
    const response = await index2.search({ q: 'exporters' }, { explain: true });
    expect(response.results[0]?.id).toBe('t');
    expect(response.results[0]?.bestHeading).toBeUndefined();
    expect(response.results[0]?.explain?.fieldMatches).toEqual({ exporters: ['content'] });
  });
});

import { describe, expect, it } from 'vitest';

import type { Snippet } from '../src/index.ts';
import { buildAndOpen, doc } from './helpers.ts';

const highlighted = (s: Snippet): string[] => s.highlights.map(([a, b]) => s.text.slice(a, b));

const filler = (n: number): string => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');

describe('snippets', () => {
  it('returns short content whole, with highlights at the right offsets', async () => {
    const index = buildAndOpen([doc({ id: 'a', content: 'Configure the cache.\nThen deploy.' })]);
    const result = (await index.search({ q: 'cache deploy' })).results[0];
    expect(result?.snippet.text).toBe('Configure the cache. Then deploy.'); // newlines flattened 1:1
    expect(highlighted(result?.snippet ?? { text: '', highlights: [] })).toEqual([
      'cache',
      'deploy',
    ]);
  });

  it('chooses the window covering the most distinct query terms', async () => {
    const content = `${filler(40)} alpha ${filler(40)} alpha beta gamma ${filler(40)}`;
    const index = buildAndOpen([doc({ id: 'a', content })]);
    const snippet = (await index.search({ q: 'alpha beta gamma' })).results[0]?.snippet;
    expect(snippet).toBeDefined();
    expect(highlighted(snippet as Snippet)).toEqual(['alpha', 'beta', 'gamma']);
    expect(snippet?.text.startsWith('…')).toBe(true);
    expect(snippet?.text.endsWith('…')).toBe(true);
    expect((snippet?.text.length ?? 0) <= 162).toBe(true);
  });

  it('highlights only the matching part of a compound token', async () => {
    const index = buildAndOpen([doc({ id: 'a', content: 'Call useEffect after mount.' })]);
    const snippet = (await index.search({ q: 'effect' })).results[0]?.snippet as Snippet;
    expect(highlighted(snippet)).toEqual(['Effect']);
  });

  it('highlights prefix and fuzzy matches', async () => {
    const index = buildAndOpen([doc({ id: 'a', content: 'Streaming responses improve latency.' })]);
    expect(
      highlighted((await index.search({ q: 'stream' })).results[0]?.snippet as Snippet),
    ).toEqual(['Streaming']);
    expect(
      highlighted((await index.search({ q: 'latncy' })).results[0]?.snippet as Snippet),
    ).toEqual(['latency']);
  });

  it('falls back to the description, then to the start of the content', async () => {
    const index = buildAndOpen([
      doc({
        id: 'desc',
        title: 'Kafka',
        description: 'Event streaming with Kafka.',
        content: filler(60),
      }),
      doc({ id: 'lead', title: 'Kafka basics', content: filler(60) }),
    ]);
    const response = await index.search({ q: 'kafka' });
    const desc = response.results.find((r) => r.id === 'desc')?.snippet as Snippet;
    expect(desc.text).toBe('Event streaming with Kafka.');
    expect(highlighted(desc)).toEqual(['Kafka']);
    const lead = response.results.find((r) => r.id === 'lead')?.snippet as Snippet;
    expect(lead.highlights).toEqual([]);
    expect(lead.text.startsWith('word0 word1')).toBe(true);
    expect(lead.text.endsWith('…')).toBe(true);
  });

  it('uses the description when content is not stored', async () => {
    const index = buildAndOpen(
      [doc({ id: 'a', description: 'About Redis.', content: 'Redis caching in depth.' })],
      {
        store: { content: 'none' },
      },
    );
    const result = (await index.search({ q: 'redis' })).results[0];
    expect(result?.document.content).toBeUndefined();
    expect(result?.snippet.text).toBe('About Redis.');
  });

  it('never splits surrogate pairs at window edges', async () => {
    const content = `${'😀 '.repeat(80)}target ${'😀 '.repeat(80)}`;
    const index = buildAndOpen([doc({ id: 'a', content })]);
    const text = (await index.search({ q: 'target' })).results[0]?.snippet.text ?? '';
    expect(text).not.toMatch(
      /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/,
    );
  });

  it('highlights title matches', async () => {
    const index = buildAndOpen([doc({ id: 'a', title: 'Using useEffect safely', content: 'x' })]);
    const result = (await index.search({ q: 'useeffect' })).results[0];
    expect(result?.titleHighlights).toEqual([[6, 15]]);
  });
});

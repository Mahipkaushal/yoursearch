import { describe, expect, it } from 'vitest';

import { sampleDocuments } from '../src/corpus.ts';
import { highlight } from '../src/format.ts';
import { loadPlayground } from '../src/load.ts';
import { samples } from '../src/samples.ts';
import { createSession } from '../src/session.ts';

const loaded = loadPlayground(sampleDocuments, { filters: ['type', 'tags'] });
const { index } = loaded;

describe('m1 playground', () => {
  it('opens the published index through the public API', () => {
    expect(index.manifest.stats.documentCount).toBe(sampleDocuments.length);
    expect(index.manifest.buildId).toMatch(/^[0-9a-f]{64}$/);
  });

  it('finds the expected document for the headline sample queries', async () => {
    const first = async (q: string) => (await index.search({ q })).results[0];
    expect((await first('react server state'))?.id).toBe('guides/react-query');
    const effect = await first('useEffect cleanup');
    expect(effect?.id).toBe('guides/use-effect');
    expect(effect?.bestHeading?.anchor).toBe('cleanup-functions');
    expect((await first('vite.config.ts'))?.id).toBe('tooling/vite-config');
  });

  it('suggests "react query" first for "react que"', async () => {
    const { suggestions } = await index.suggest({ q: 'react que' });
    expect(suggestions[0]?.text).toBe('react query');
  });

  it('returns something for every sample input', async () => {
    for (const sample of samples) {
      if (sample.input.startsWith('/s ')) {
        const { suggestions } = await index.suggest({ q: sample.input.slice(3) });
        expect(suggestions.length, sample.input).toBeGreaterThan(0);
      } else {
        const { total } = await index.search({ q: sample.input });
        expect(total, sample.input).toBeGreaterThan(0);
      }
    }
  });

  it('reports relaxation to OR', async () => {
    const response = await index.search({ q: 'squash rebase kubernetes' });
    expect(response.query.relaxed).toBe(true);
  });

  it('handles commands, filters, errors, and exit like the prompt does', async () => {
    const session = createSession(loaded, { color: false });
    expect(await session.run('/filter tags=react')).toBe('Filters: tags=react');
    expect(session.prompt()).toBe('[tags=react] ys> ');
    const filtered = await session.run('state');
    expect(filtered).toContain('guides/use-state');
    expect(filtered).not.toContain('blog/');
    expect(await session.run('/filter nope=1')).toMatch(/Unknown filter field/);
    expect(await session.run('/filter')).toBe('Filters cleared.');
    expect(await session.run('/limit 0')).toMatch(/Usage/);
    expect(await session.run('/s react que')).toMatch(/1\. react query/);
    expect(await session.run('/exit')).toBeNull();
    expect(await session.run('quit')).toBeNull();
  });

  it('marks highlights with ANSI colour or plain markers', () => {
    expect(highlight({ color: false }, 'use useEffect', [[4, 13]])).toBe('use **useEffect**');
    // Adjacent compound parts are drawn as one mark.
    expect(
      highlight({ color: false }, 'useEffect now', [
        [0, 3],
        [3, 9],
      ]),
    ).toBe('**useEffect** now');
    expect(highlight({ color: true }, 'ab', [[0, 1]])).toBe('\x1b[1m\x1b[33ma\x1b[0m\x1b[0mb');
  });

  it('explains empty suggestions', async () => {
    const session = createSession(loaded, { color: false });
    // "qz" is not an indexed term, and two characters are never expanded.
    expect(await session.run('/s qz')).toMatch(/shorter than 3 characters/);
    // "go" is indexed ("can go stale"), so the exact term is still suggested.
    expect(await session.run('/s go')).toMatch(/1\. go /);
    expect(await session.run('/s zzz')).toMatch(/no indexed term starts with "zzz"/);
  });

  it('runs the demo without errors', async () => {
    const output = await createSession(loaded, { color: false }).demo();
    expect(output).not.toMatch(/Error /);
    expect(output).toContain('relaxed to OR');
  });
});

/**
 * examples/documentation: the page-data side of the diagram step (scripts/render-diagrams.ts).
 * Rendering itself needs Chromium and is covered by e2e/diagrams.spec.ts.
 */
import { describe, expect, it } from 'vitest';

import type { BuiltSite } from '../scripts/build-pages.ts';
import { attachDiagrams, diagramKey, mermaidSources } from '../scripts/render-diagrams.ts';
import type { BlockNode } from '../src/page-data.ts';

const flow = 'flowchart LR\n  A --> B';
const state = 'stateDiagram-v2\n  [*] --> idle';

const site: BuiltSite = {
  warnings: [],
  pages: [
    {
      route: '/docs/a',
      title: 'A',
      section: 'docs',
      source: 'docs/A.md',
      listed: true,
      body: [
        { type: 'code', lang: 'mermaid', value: flow },
        { type: 'code', lang: 'ts', value: 'const a = 1;' },
        {
          type: 'list',
          ordered: false,
          items: [{ children: [{ type: 'code', lang: 'mermaid', value: state }] }],
        },
      ],
    },
  ],
};

const rendered = {
  light: '/diagrams/0123456789abcdef-light.svg',
  dark: '/diagrams/0123456789abcdef-dark.svg',
  width: 300,
  height: 120,
};

describe('diagrams in page data', () => {
  it('finds every Mermaid block, also nested, with its file', () => {
    expect(mermaidSources(site)).toEqual([
      { code: flow, file: 'docs/A.md' },
      { code: state, file: 'docs/A.md' },
    ]);
  });

  it('replaces rendered blocks with diagram nodes; others stay code', () => {
    const body = attachDiagrams(site, new Map([[flow, rendered]])).pages[0]?.body ?? [];
    expect(body[0]).toEqual({ type: 'diagram', code: flow, ...rendered });
    expect(body[1]).toEqual({ type: 'code', lang: 'ts', value: 'const a = 1;' });
    const nested = (body[2] as Extract<BlockNode, { type: 'list' }>).items[0]?.children[0];
    expect(nested).toEqual({ type: 'code', lang: 'mermaid', value: state });
    // The input is not changed.
    expect(site.pages[0]?.body[0]?.type).toBe('code');
  });

  it('keys the cache by source', () => {
    expect(diagramKey(flow)).toMatch(/^[0-9a-f]{16}$/);
    expect(diagramKey(flow)).toBe(diagramKey(flow));
    expect(diagramKey(flow)).not.toBe(diagramKey(state));
  });
});

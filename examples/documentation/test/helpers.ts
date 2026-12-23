/**
 * Helpers for the page-data tests: a check that page data has only the node types of
 * src/page-data.ts, the CLI run on a folder, and server-side rendering of a page body.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { PageBody } from '../src/DocPage.tsx';
import type { BlockNode, InlineNode, PageData } from '../src/page-data.ts';

const INLINE = new Set(['text', 'inlineCode', 'emphasis', 'strong', 'delete', 'break', 'link']);
const BLOCK = new Set([
  'heading',
  'paragraph',
  'blockquote',
  'list',
  'table',
  'code',
  'thematicBreak',
  'callout',
  'diagram',
]);

/** Paths of nodes whose type is outside the closed set (empty when the data is closed). */
export function openNodes(body: readonly BlockNode[]): string[] {
  const problems: string[] = [];
  const inline = (nodes: readonly InlineNode[], at: string): void => {
    nodes.forEach((node, i) => {
      if (!INLINE.has(node.type)) problems.push(`${at}/${String(i)}:${node.type}`);
      if ('children' in node) inline(node.children, `${at}/${String(i)}`);
    });
  };
  const blocks = (nodes: readonly BlockNode[], at: string): void => {
    nodes.forEach((node, i) => {
      const here = `${at}/${String(i)}`;
      if (!BLOCK.has(node.type)) problems.push(`${here}:${node.type}`);
      if (node.type === 'heading' || node.type === 'paragraph') inline(node.children, here);
      if (node.type === 'blockquote' || node.type === 'callout') blocks(node.children, here);
      if (node.type === 'list') {
        node.items.forEach((item, j) => {
          blocks(item.children, `${here}/${String(j)}`);
        });
      }
      if (node.type === 'table') {
        for (const row of node.rows) for (const cell of row) inline(cell, here);
      }
    });
  };
  blocks(body, '');
  return problems;
}

/** The heading anchors of page data, in document order. */
export function headingIds(body: readonly BlockNode[]): string[] {
  const out: string[] = [];
  const visit = (nodes: readonly BlockNode[]): void => {
    for (const node of nodes) {
      if (node.type === 'heading' && node.id !== undefined) out.push(node.id);
      if (node.type === 'blockquote' || node.type === 'callout') visit(node.children);
      if (node.type === 'list') for (const item of node.items) visit(item.children);
    }
  };
  visit(body);
  return out;
}

export interface StoredDocument {
  readonly id: string;
  readonly url: string;
  readonly title: string;
  readonly headings?: ReadonlyArray<{
    readonly depth: number;
    readonly text: string;
    readonly anchor?: string;
  }>;
}

const require = createRequire(import.meta.url);

interface Manifest {
  readonly partitions: ReadonlyArray<{
    readonly docStore: { readonly chunks: ReadonlyArray<{ readonly path: string }> };
  }>;
}

/**
 * Run `yoursearch build` in `dir` (its yoursearch.config.json) and read the document store
 * the new manifest names. The CLI keeps the files of earlier builds next to it (a deploy in
 * progress may still need them), so the folder is never read as a whole.
 */
export function cliBuild(dir: string, outDir: string): StoredDocument[] {
  const cli = join(dirname(require.resolve('yoursearch/package.json')), 'dist', 'bin.js');
  const run = spawnSync(process.execPath, [cli, 'build'], { cwd: dir, encoding: 'utf8' });
  if (run.status !== 0) throw new Error(`yoursearch build failed:\n${run.stdout}\n${run.stderr}`);
  const manifest = JSON.parse(readFileSync(join(dir, outDir, 'manifest.json'), 'utf8')) as Manifest;
  return manifest.partitions
    .flatMap((partition) => partition.docStore.chunks)
    .flatMap(
      (chunk) =>
        JSON.parse(readFileSync(join(dir, outDir, chunk.path), 'utf8')) as StoredDocument[],
    );
}

/** The page body as static HTML, as React renders it. */
export function renderBody(page: Pick<PageData, 'body'>): string {
  return renderToStaticMarkup(
    createElement(PageBody, {
      page: { route: '/test', title: '', section: 'docs', source: '', listed: true, ...page },
    }),
  );
}

/** Every start tag in rendered markup (text is escaped, so it holds no `<`). */
export function startTags(markup: string): string[] {
  return [...markup.matchAll(/<[a-zA-Z][^>]*>/g)].map((m) => m[0]);
}

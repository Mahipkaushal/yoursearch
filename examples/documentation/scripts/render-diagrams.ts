/**
 * Renders the site's Mermaid diagrams at build time into static SVG images, one for the
 * light and one for the dark scheme, in public/diagrams/ (gitignored).
 *
 * Why at build time: Mermaid in the page would insert its SVG as an HTML string and needs
 * inline styles, which the site's rules (no HTML strings) and the strict CSP forbid. An SVG
 * shown with <img> is its own document: its internal styles apply, its scripts never run,
 * and the page's policy needs only `img-src 'self'`.
 *
 * How: Mermaid's browser build runs in a blank page of Playwright's headless Chromium (the
 * browser the end-to-end tests already use). Images are cached by a hash of the source and
 * the settings, so a rebuild renders only new or changed diagrams. Without Chromium
 * (`pnpm exec playwright install chromium`), the diagrams that are not cached stay code
 * blocks, with a warning.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from '@playwright/test';

import type { BlockNode, PageData } from '../src/page-data.ts';
import type { BuiltSite } from './build-pages.ts';

const exampleDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const DIAGRAM_DIR = join(exampleDir, 'public', 'diagrams');
/** Where public/diagrams/ is served. */
const DIAGRAM_ROUTE = '/diagrams/';

const require = createRequire(import.meta.url);
const MERMAID_JS = join(dirname(require.resolve('mermaid/package.json')), 'dist', 'mermaid.min.js');
const MERMAID_VERSION = (
  JSON.parse(readFileSync(require.resolve('mermaid/package.json'), 'utf8')) as { version: string }
).version;

/** The site's colors (src/site.css), for Mermaid's `base` theme. */
const THEMES = {
  light: {
    darkMode: false,
    background: '#ffffff',
    primaryColor: '#f3eefc',
    primaryBorderColor: '#6639ba',
    primaryTextColor: '#1f2328',
    secondaryColor: '#f6f8fa',
    secondaryBorderColor: '#d1d9e0',
    secondaryTextColor: '#1f2328',
    tertiaryColor: '#ffffff',
    tertiaryBorderColor: '#d1d9e0',
    tertiaryTextColor: '#1f2328',
    lineColor: '#59636e',
    textColor: '#1f2328',
    clusterBkg: '#f6f8fa',
    clusterBorder: '#d1d9e0',
    edgeLabelBackground: '#ffffff',
    actorBkg: '#f3eefc',
    actorBorder: '#6639ba',
    actorTextColor: '#1f2328',
    signalColor: '#1f2328',
    signalTextColor: '#1f2328',
    noteBkgColor: '#fff8c5',
    noteTextColor: '#1f2328',
    noteBorderColor: '#d4a72c',
  },
  dark: {
    darkMode: true,
    background: '#0d1117',
    primaryColor: '#231c33',
    primaryBorderColor: '#b392f0',
    primaryTextColor: '#f0f6fc',
    secondaryColor: '#151b23',
    secondaryBorderColor: '#3d444d',
    secondaryTextColor: '#f0f6fc',
    tertiaryColor: '#0d1117',
    tertiaryBorderColor: '#3d444d',
    tertiaryTextColor: '#f0f6fc',
    lineColor: '#9198a1',
    textColor: '#f0f6fc',
    clusterBkg: '#151b23',
    clusterBorder: '#3d444d',
    edgeLabelBackground: '#0d1117',
    actorBkg: '#231c33',
    actorBorder: '#b392f0',
    actorTextColor: '#f0f6fc',
    signalColor: '#f0f6fc',
    signalTextColor: '#f0f6fc',
    noteBkgColor: '#3a2e05',
    noteTextColor: '#f0f6fc',
    noteBorderColor: '#d4a72c',
  },
} as const;

type Scheme = keyof typeof THEMES;
const SCHEMES = Object.keys(THEMES) as Scheme[];

/** Labels as SVG text (no foreignObject HTML), so the images draw the same in every engine. */
const config = (scheme: Scheme): Record<string, unknown> => ({
  startOnLoad: false,
  securityLevel: 'strict',
  theme: 'base',
  themeVariables: THEMES[scheme],
  fontFamily: '"trebuchet ms", verdana, arial, sans-serif',
  htmlLabels: false,
  flowchart: { htmlLabels: false, curve: 'basis', wrappingWidth: 280 },
});

export interface RenderedDiagram {
  /** The served paths of the two images. */
  readonly light: string;
  readonly dark: string;
  readonly width: number;
  readonly height: number;
}

/** The cache key: the source and everything that changes the drawing. */
export function diagramKey(code: string): string {
  return createHash('sha256')
    .update(JSON.stringify([MERMAID_VERSION, config('light'), config('dark'), code]))
    .digest('hex')
    .slice(0, 16);
}

const fileOf = (dir: string, key: string, scheme: Scheme): string =>
  join(dir, `${key}-${scheme}.svg`);

/** The size the renderer wrote on the image's root element. */
function sizeOf(svg: string): { width: number; height: number } | undefined {
  const root = /<svg\b[^>]*>/.exec(svg)?.[0] ?? '';
  const width = Number(/\swidth="(\d+)"/.exec(root)?.[1]);
  const height = Number(/\sheight="(\d+)"/.exec(root)?.[1]);
  return width > 0 && height > 0 ? { width, height } : undefined;
}

function cached(dir: string, key: string): RenderedDiagram | undefined {
  const files = SCHEMES.map((scheme) => fileOf(dir, key, scheme));
  if (!files.every((file) => existsSync(file))) return undefined;
  const size = sizeOf(readFileSync(files[0] ?? '', 'utf8'));
  if (size === undefined) return undefined;
  return {
    light: `${DIAGRAM_ROUTE}${key}-light.svg`,
    dark: `${DIAGRAM_ROUTE}${key}-dark.svg`,
    ...size,
  };
}

/** A Mermaid source, and the repository file it comes from (for warnings). */
export interface DiagramSource {
  readonly code: string;
  readonly file: string;
}

export interface RenderResult {
  /** By source; a source that could not be rendered is absent. */
  readonly diagrams: ReadonlyMap<string, RenderedDiagram>;
  readonly warnings: readonly string[];
}

/** Render every source that is not cached yet; return all that have images. */
export async function renderDiagrams(
  sources: readonly DiagramSource[],
  dir: string = DIAGRAM_DIR,
): Promise<RenderResult> {
  const diagrams = new Map<string, RenderedDiagram>();
  const warnings: string[] = [];
  const files = new Map(sources.map(({ code, file }) => [code, file]));
  const missing = [...files.keys()].filter((code) => {
    const hit = cached(dir, diagramKey(code));
    if (hit !== undefined) diagrams.set(code, hit);
    return hit === undefined;
  });
  if (missing.length === 0) return { diagrams, warnings };

  let browser;
  try {
    browser = await chromium.launch();
  } catch (error) {
    warnings.push(
      `${String(missing.length)} Mermaid diagrams shown as code: Chromium is not available ` +
        `(pnpm exec playwright install chromium). ${error instanceof Error ? error.message.split('\n')[0] : ''}`,
    );
    return { diagrams, warnings };
  }
  try {
    const page = await browser.newPage();
    await page.setContent('<!doctype html><html><body></body></html>');
    await page.addScriptTag({ path: MERMAID_JS });
    mkdirSync(dir, { recursive: true });
    for (const [index, code] of missing.entries()) {
      const key = diagramKey(code);
      try {
        for (const scheme of SCHEMES) {
          const svg = await page.evaluate(
            async ({ id, source, settings }) => {
              const mermaid = (globalThis as unknown as { mermaid: MermaidApi }).mermaid;
              mermaid.initialize(settings);
              const { svg: text } = await mermaid.render(id, source);
              // A fixed size from the viewBox, so <img> has its real intrinsic size.
              const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
              const root = doc.documentElement as unknown as SVGSVGElement;
              const box = root.viewBox.baseVal;
              root.setAttribute('width', String(Math.ceil(box.width)));
              root.setAttribute('height', String(Math.ceil(box.height)));
              root.removeAttribute('style');
              return new XMLSerializer().serializeToString(root);
            },
            { id: `d${String(index)}${scheme}`, source: code, settings: config(scheme) },
          );
          writeFileSync(fileOf(dir, key, scheme), `${svg}\n`);
        }
        const hit = cached(dir, key);
        if (hit === undefined) throw new Error('the rendered image has no size');
        diagrams.set(code, hit);
      } catch (error) {
        const first = code.split('\n')[0] ?? '';
        warnings.push(
          `${files.get(code) ?? ''}: Mermaid diagram "${first}" shown as code:${error instanceof Error ? error.message.split('\n')[0] : String(error)}`,
        );
      }
    }
  } finally {
    await browser.close();
  }
  return { diagrams, warnings };
}

interface MermaidApi {
  initialize(config: Record<string, unknown>): void;
  render(id: string, source: string): Promise<{ svg: string }>;
}

function mapBlocks(
  nodes: readonly BlockNode[],
  replace: (node: BlockNode) => BlockNode,
): BlockNode[] {
  return nodes.map((node) => {
    const next = replace(node);
    switch (next.type) {
      case 'blockquote':
      case 'callout':
        return { ...next, children: mapBlocks(next.children, replace) };
      case 'list':
        return {
          ...next,
          items: next.items.map((item) => ({
            ...item,
            children: mapBlocks(item.children, replace),
          })),
        };
      default:
        return next;
    }
  });
}

const isMermaid = (node: BlockNode): node is Extract<BlockNode, { type: 'code' }> =>
  node.type === 'code' && node.lang === 'mermaid';

/** Every Mermaid source on the site's pages. */
export function mermaidSources(site: BuiltSite): DiagramSource[] {
  const sources: DiagramSource[] = [];
  for (const page of site.pages) {
    mapBlocks(page.body, (node) => {
      if (isMermaid(node)) sources.push({ code: node.value, file: page.source });
      return node;
    });
  }
  return sources;
}

/** Replace each Mermaid code block that has images with a diagram node; keep the others. */
export function attachDiagrams(
  site: BuiltSite,
  diagrams: ReadonlyMap<string, RenderedDiagram>,
): BuiltSite {
  const pages: PageData[] = site.pages.map((page) => ({
    ...page,
    body: mapBlocks(page.body, (node) => {
      const rendered = isMermaid(node) ? diagrams.get(node.value) : undefined;
      return rendered === undefined || !isMermaid(node)
        ? node
        : { type: 'diagram', code: node.value, ...rendered };
    }),
  }));
  return { ...site, pages };
}

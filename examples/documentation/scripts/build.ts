/**
 * Builds examples/documentation into dist/, a static site any static server can serve
 * (M4 planning review section 9.4):
 *
 *   1. prepare-content.ts   copy the repository docs into content/generated/
 *   2. yoursearch build     the index, into public/search/
 *   3. build-pages.ts       the page data, into public/pages/
 *   4. render-diagrams.ts   the Mermaid diagrams as SVG images, into public/diagrams/
 *                           (headless Chromium; without it, diagrams stay code)
 *   5. vite build           the site, into dist/ (public/ is copied in), or for a base path
 *                           into dist-pages/<name>/ (DOCS_BASE, scripts/site-base.ts)
 *   6. route shells         dist/<route>/index.html for every page, so deep links work
 *                           without rewrite rules, and dist/404.html for every other path
 *
 * Needs the workspace packages built first (`pnpm build` at the repository root).
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { build as viteBuild } from 'vite';

import { buildSite, writeSite, type BuiltSite } from './build-pages.ts';
import { prepareContent } from './prepare-content.ts';
import { attachDiagrams, mermaidSources, renderDiagrams } from './render-diagrams.ts';
import { siteBase } from './site-base.ts';

const exampleDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { distDir: DIST_DIR } = siteBase();
const require = createRequire(import.meta.url);

function cliPath(): string {
  const cli = join(dirname(require.resolve('yoursearch/package.json')), 'dist', 'bin.js');
  if (!existsSync(cli)) {
    throw new Error(`${cli} is missing: run \`pnpm build\` at the repository root first.`);
  }
  return cli;
}

/**
 * Write dist/<route>/index.html for every page (dist/index.html serves `/`), and dist/404.html,
 * which GitHub Pages sends for every other path: the site then shows its own "Page not found".
 */
export function writeRouteShells(routes: readonly string[], dist: string = DIST_DIR): void {
  const shell = join(dist, 'index.html');
  copyFileSync(shell, join(dist, '404.html'));
  for (const route of routes) {
    const target = join(dist, ...route.split('/').filter((part) => part !== ''), 'index.html');
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(shell, target);
  }
}

export async function buildExample(): Promise<BuiltSite> {
  prepareContent();
  const index = spawnSync(process.execPath, [cliPath(), 'build'], {
    cwd: exampleDir,
    encoding: 'utf8',
  });
  if (index.status !== 0)
    throw new Error(`yoursearch build failed:\n${index.stdout}\n${index.stderr}`);
  const built = buildSite();
  const rendered = await renderDiagrams(mermaidSources(built));
  const site = attachDiagrams(built, rendered.diagrams);
  writeSite(site);
  for (const w of site.warnings) {
    console.warn(
      `warning: ${w.file}${w.line === undefined ? '' : `:${String(w.line)}`}: ${w.message}`,
    );
  }
  for (const message of rendered.warnings) console.warn(`warning: ${message}`);
  await viteBuild({
    root: exampleDir,
    configFile: join(exampleDir, 'vite.config.ts'),
    logLevel: 'warn',
  });
  writeRouteShells(site.pages.map((page) => page.route));
  return site;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const site = await buildExample();
  console.log(
    `examples/documentation built into ${DIST_DIR}: ${String(site.pages.length)} pages, ` +
      `${String(site.warnings.length)} warnings`,
  );
}

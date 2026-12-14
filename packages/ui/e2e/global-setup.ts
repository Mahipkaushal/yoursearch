/**
 * Playwright global setup for the ui suites: build the test pages once per run, before any
 * test starts (bundling inside a test would count against its timeout, and every worker
 * would repeat it).
 *
 * - `harness-19.js`: e2e/page/harness.tsx with React 19.
 * - `harness-18.js`: the same with React 18.3 from the test-only project e2e/react-18 (R-15,
 *   TD-29 M4-D4). An esbuild plugin resolves react and react-dom there, also when react-dom
 *   imports react. Each bundle is checked to contain exactly one React version.
 * - `ssr.html`: the hydration test's tree rendered in Node with React 19 (S-3).
 * - `base.css` and `styles.css`: src/styles/base.css, and base.css followed by theme.css, as
 *   the package's styles.css is (M4 planning review section 7.1).
 *
 * Both bundles use development React, because StrictMode replays effects only there. The
 * directory is `YOURSEARCH_UI_E2E_PAGES`; the returned function removes it. Needs `pnpm build`
 * first (the harness imports dist/), which `pnpm test:e2e` does.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as esbuild from 'esbuild';

const here = dirname(fileURLToPath(import.meta.url));
const react18Dir = join(here, 'react-18');
const DEVELOPMENT = { 'process.env.NODE_ENV': '"development"' };

const react18: esbuild.Plugin = {
  name: 'react-18-lane',
  setup(build) {
    build.onResolve({ filter: /^react(-dom)?(\/.*)?$/ }, async (args) => {
      if (args.pluginData === 'react-18-lane') return undefined;
      const resolved = await build.resolve(args.path, {
        kind: args.kind,
        resolveDir: react18Dir,
        pluginData: 'react-18-lane',
      });
      return resolved.errors.length > 0 ? { errors: resolved.errors } : { path: resolved.path };
    });
  },
};

async function bundle(lane: '18' | '19', outfile: string): Promise<void> {
  const result = await esbuild.build({
    entryPoints: [join(here, 'page', 'harness.tsx')],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    jsx: 'automatic',
    define: DEVELOPMENT,
    plugins: lane === '18' ? [react18] : [],
    metafile: true,
    outfile,
    logLevel: 'silent',
  });
  const reactInputs = Object.keys(result.metafile.inputs).filter((path) =>
    /[\\/]react(-dom)?@/.test(path),
  );
  const wanted = lane === '18' ? /@18\.3\.1[\\/_]/ : /@19\.\d+\.\d+[\\/_]/;
  const foreign = reactInputs.filter((path) => !wanted.test(path));
  if (reactInputs.length === 0 || foreign.length > 0) {
    throw new Error(`the React ${lane} bundle mixes React versions: ${foreign.join(', ')}`);
  }
}

async function serverRender(dir: string): Promise<string> {
  // CommonJS: react-dom/server is CommonJS and requires Node built-ins.
  const file = join(dir, 'ssr.cjs');
  await esbuild.build({
    entryPoints: [join(here, 'page', 'ssr.tsx')],
    bundle: true,
    format: 'cjs',
    platform: 'node',
    target: 'node22',
    jsx: 'automatic',
    define: DEVELOPMENT,
    outfile: file,
    logLevel: 'silent',
  });
  const module = createRequire(import.meta.url)(file) as { render(): string };
  return module.render();
}

export default async function globalSetup(): Promise<() => void> {
  const dist = join(here, '..', 'dist', 'react', 'index.js');
  if (!existsSync(dist)) {
    throw new Error(`${dist} is missing: run \`pnpm build\` first (or \`pnpm test:e2e\`).`);
  }
  const dir = mkdtempSync(join(tmpdir(), 'yoursearch-ui-e2e-'));
  try {
    const [, , ssr] = await Promise.all([
      bundle('19', join(dir, 'harness-19.js')),
      bundle('18', join(dir, 'harness-18.js')),
      serverRender(dir),
    ]);
    writeFileSync(join(dir, 'ssr.html'), ssr);
    const styles = join(here, '..', 'src', 'styles');
    const base = readFileSync(join(styles, 'base.css'), 'utf8');
    const theme = readFileSync(join(styles, 'theme.css'), 'utf8');
    writeFileSync(join(dir, 'base.css'), base);
    writeFileSync(join(dir, 'styles.css'), `${base}\n${theme}`);
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
  process.env.YOURSEARCH_UI_E2E_PAGES = dir;
  return () => {
    rmSync(dir, { recursive: true, force: true });
  };
}

/**
 * Builds the stylesheets of @yoursearch/ui, scans its built JavaScript, and measures its size
 * (M4 planning review sections 7.1, 10.4, and 10.7; TD-29 M4-D20). Run after tsc
 * (`pnpm build` does both):
 *
 *   node scripts/build-ui.ts           build the CSS, scan, measure, report
 *   node scripts/build-ui.ts --check   the same (`pnpm bundle-size`)
 *
 * Either way a scan finding exits 1. **No size budget exists** for @yoursearch/ui (M4-D20):
 * the sizes are reported, never gated, until budgets are approved separately.
 *
 * Outputs, in packages/ui/dist:
 *   base.css                 src/styles/base.css
 *   styles.css               src/styles/base.css followed by src/styles/theme.css
 *   bundle-size-report.json
 *
 * Measured in memory, never written, with the M3 settings (BUNDLE_SETTINGS and GZIP_LEVEL of
 * scripts/build-runtime-browser.ts: esbuild bundle, minify, esm, es2022, browser; gzip level
 * 9), raw (minified) and gzip bytes for every file:
 *   ui/controller   dist/controller/index.js bundled
 *   ui/react        dist/react/index.js bundled, React external (it includes the controller)
 *   first load      what a React page using the components loads before React: ui/react and
 *                   the runtime's dist/index.js bundled together, code-split as a bundler
 *                   consumer would (the runtime's main-thread fallback stays a lazy chunk)
 *   CSS             styles.css and base.css
 *
 * Scans (B-2): the tsc output in dist/ and every bundle for eval, new Function, Function(,
 * node: specifiers, dangerouslySetInnerHTML, and HTML-string DOM APIs; and the bundles'
 * import graphs: ui/controller imports nothing outside dist/controller, ui/react nothing but
 * react, react/jsx-runtime, dist/react, and dist/controller, and nothing imports
 * @yoursearch/core or @yoursearch/runtime-browser at run time.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

import * as esbuild from 'esbuild';

import {
  BUNDLE_SETTINGS,
  classifyClient,
  DIST_DIR as RUNTIME_DIST_DIR,
  GZIP_LEVEL,
  importSpecifiers,
} from './build-runtime-browser.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkgDir = join(root, 'packages', 'ui');
export const UI_DIST_DIR = join(pkgDir, 'dist');
const STYLES_DIR = join(pkgDir, 'src', 'styles');

/** Recorded in every report: there is nothing to compare the sizes with yet. */
export const UI_BUDGET_POLICY =
  'No @yoursearch/ui budget is approved (TD-29 M4-D20): sizes are measured and reported only. ' +
  'Budgets need a separate approval; calibration of all budgets is M5.';

/** The modules the React bindings may import from outside the package (M4 section 10.4). */
export const REACT_EXTERNALS = ['react', 'react/jsx-runtime'] as const;

const toPosix = (path: string): string => path.split(sep).join('/');

/** The two stylesheets, as written to `outDir`. */
export function buildStyles(outDir: string = UI_DIST_DIR): { base: string; styles: string } {
  const base = readFileSync(join(STYLES_DIR, 'base.css'), 'utf8');
  const theme = readFileSync(join(STYLES_DIR, 'theme.css'), 'utf8');
  const styles = `${base}\n${theme}`;
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'base.css'), base);
  writeFileSync(join(outDir, 'styles.css'), styles);
  return { base, styles };
}

/** One in-memory bundle: its metafile and its output files (path relative to root -> bytes). */
export interface Bundle {
  readonly meta: esbuild.Metafile;
  readonly files: ReadonlyMap<string, Uint8Array>;
}

export interface UiBundles {
  readonly controller: Bundle;
  readonly react: Bundle;
  readonly firstLoad: Bundle;
}

/** Bundle in memory with the M3 settings plus `options` (which never write or drop the metafile). */
export async function bundle(options: esbuild.BuildOptions): Promise<Bundle> {
  const { metafile, outputFiles } = await esbuild.build({
    ...BUNDLE_SETTINGS,
    absWorkingDir: root,
    logLevel: 'silent',
    ...options,
    metafile: true,
    write: false,
  });
  return {
    meta: metafile,
    files: new Map(outputFiles.map((f) => [toPosix(relative(root, f.path)), f.contents])),
  };
}

/** Bundle the built entries (needs `tsc -b`, which `pnpm build` runs first). */
export async function bundleUi(): Promise<UiBundles> {
  // Where the outputs would go; nothing is written.
  const out = join(UI_DIST_DIR, 'measure');
  const [controller, react, firstLoad] = await Promise.all([
    bundle({
      entryPoints: { controller: join(UI_DIST_DIR, 'controller', 'index.js') },
      outdir: out,
    }),
    bundle({
      entryPoints: { react: join(UI_DIST_DIR, 'react', 'index.js') },
      outdir: out,
      external: [...REACT_EXTERNALS],
    }),
    bundle({
      stdin: {
        contents: [
          `export * from ${JSON.stringify(toPosix(join(UI_DIST_DIR, 'react', 'index.js')))};`,
          `export { createSearchClient } from ${JSON.stringify(toPosix(join(RUNTIME_DIST_DIR, 'index.js')))};`,
        ].join('\n'),
        resolveDir: root,
        sourcefile: 'first-load.js',
      },
      outdir: join(out, 'first-load'),
      splitting: true,
      chunkNames: '[name]-[hash]',
      external: [...REACT_EXTERNALS],
    }),
  ]);
  return { controller, react, firstLoad };
}

export interface FileSize {
  readonly file: string;
  readonly raw: number;
  readonly gzip: number;
}

export interface UiGroup {
  readonly name: string;
  readonly files: readonly FileSize[];
  readonly raw: number;
  readonly gzip: number;
  /** Diagnostics: the largest contributors, minified bytes before gzip. */
  readonly contributors: ReadonlyArray<{ readonly input: string; readonly bytes: number }>;
}

export interface UiReport {
  readonly versions: { readonly esbuild: string; readonly node: string; readonly zlib: string };
  readonly settings: typeof BUNDLE_SETTINGS & { readonly gzipLevel: number };
  readonly budgetPolicy: string;
  readonly budgets: null;
  readonly groups: readonly UiGroup[];
}

const gzip = (bytes: Uint8Array): number => gzipSync(bytes, { level: GZIP_LEVEL }).length;

/** A readable input name: the package and its file, without store paths. */
function contributorName(input: string): string {
  const posix = toPosix(input);
  const store = /node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?((?:@[^/]+\/)?[^/]+)\/(.*)$/.exec(
    posix,
  );
  if (store !== null) return `${store[1] ?? ''}/${store[2] ?? ''}`;
  return posix.replace(/^packages\//, '');
}

function group(name: string, from: Bundle, outputs: readonly string[]): UiGroup {
  const files = outputs.map((output) => {
    const bytes = from.files.get(output);
    if (bytes === undefined) throw new Error(`no bytes for ${output}`);
    return { file: toPosix(relative(toPosix(relative(root, UI_DIST_DIR)), output)), bytes };
  });
  const contributions = new Map<string, number>();
  for (const output of outputs) {
    for (const [input, info] of Object.entries(from.meta.outputs[output]?.inputs ?? {})) {
      const key = contributorName(input);
      contributions.set(key, (contributions.get(key) ?? 0) + info.bytesInOutput);
    }
  }
  const sizes = files.map(({ file, bytes }) => ({ file, raw: bytes.length, gzip: gzip(bytes) }));
  return {
    name,
    files: sizes,
    raw: sizes.reduce((sum, f) => sum + f.raw, 0),
    gzip: sizes.reduce((sum, f) => sum + f.gzip, 0),
    contributors: [...contributions]
      .map(([input, bytes]) => ({ input, bytes }))
      .sort((a, b) => b.bytes - a.bytes || a.input.localeCompare(b.input))
      .slice(0, 12),
  };
}

const jsOutputs = (from: Bundle): string[] =>
  Object.keys(from.meta.outputs)
    .filter((o) => o.endsWith('.js'))
    .sort();

function cssGroup(name: string, file: string, text: string): UiGroup {
  const bytes = new TextEncoder().encode(text);
  return {
    name,
    files: [{ file, raw: bytes.length, gzip: gzip(bytes) }],
    raw: bytes.length,
    gzip: gzip(bytes),
    contributors: [],
  };
}

/** Measure the bundles and the stylesheets. */
export function measureUi(
  bundles: UiBundles,
  styles: { readonly base: string; readonly styles: string },
): UiReport {
  const split = classifyClient(bundles.firstLoad.meta, 'first-load.js');
  return {
    versions: { esbuild: esbuild.version, node: process.version, zlib: process.versions.zlib },
    settings: { ...BUNDLE_SETTINGS, gzipLevel: GZIP_LEVEL },
    budgetPolicy: UI_BUDGET_POLICY,
    budgets: null,
    groups: [
      group('ui/controller (bundled)', bundles.controller, jsOutputs(bundles.controller)),
      group('ui/react (bundled, React external)', bundles.react, jsOutputs(bundles.react)),
      group(
        'first load: ui/react + runtime initial (React external)',
        bundles.firstLoad,
        split.initial,
      ),
      group('first load: runtime fallback (lazy, information)', bundles.firstLoad, split.fallback),
      cssGroup('styles.css', 'styles.css', styles.styles),
      cssGroup('base.css', 'base.css', styles.base),
    ],
  };
}

export interface Finding {
  readonly file: string;
  readonly problem: string;
}

/** Forbidden in every built file (sections 6.5 and 10.4). */
const FORBIDDEN: ReadonlyArray<readonly [string, RegExp]> = [
  ['eval(', /\beval\s*\(/],
  ['new Function', /\bnew\s+Function\b/],
  ['Function(', /(?<![\w$.])Function\s*\(/],
  ['node: specifier', /["'`]node:/],
  ['dangerouslySetInnerHTML', /dangerouslySetInnerHTML/],
  ['HTML-string DOM API', /\b(?:innerHTML|outerHTML|insertAdjacentHTML|document\.write)\b/],
];

/** Forbidden constructs in one file's code. */
export function scanCode(file: string, code: string): Finding[] {
  return FORBIDDEN.filter(([, pattern]) => pattern.test(code)).map(([problem]) => ({
    file,
    problem,
  }));
}

/** Every .js file of the tsc output in `dir`, relative to it, with forward slashes. */
export function distJsFiles(dir: string = UI_DIST_DIR): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .map(toPosix)
    .filter((f) => f.endsWith('.js'))
    .sort();
}

/** Where a metafile input lives: dist/controller, dist/react, or somewhere else. */
function inputArea(input: string): string {
  const posix = toPosix(input);
  const dist = `${toPosix(relative(root, UI_DIST_DIR))}/`;
  if (posix.startsWith(`${dist}controller/`)) return 'controller';
  if (posix.startsWith(`${dist}react/`)) return 'react';
  return posix;
}

/**
 * The import-graph rules of section 10.4 over one bundle's inputs (`areas`: where its inputs
 * may come from; null: anywhere) and its external imports, plus the content scan.
 */
export function scanGraph(
  name: string,
  from: Bundle,
  areas: readonly string[] | null,
  externals: readonly string[],
): Finding[] {
  const findings: Finding[] = [];
  for (const [input, info] of Object.entries(from.meta.inputs)) {
    if (areas !== null && !areas.includes(inputArea(input))) {
      findings.push({ file: name, problem: `bundles ${toPosix(input)}` });
    }
    for (const imported of info.imports) {
      if (imported.external && !externals.includes(imported.path)) {
        findings.push({ file: name, problem: `imports ${imported.path}` });
      }
    }
  }
  for (const [output, bytes] of from.files) {
    if (!output.endsWith('.js')) continue;
    const code = new TextDecoder().decode(bytes);
    findings.push(...scanCode(`${name} ${output}`, code));
    for (const specifier of importSpecifiers(code)) {
      const relativeSpecifier = specifier.startsWith('./') || specifier.startsWith('../');
      if (!relativeSpecifier && !externals.includes(specifier)) {
        findings.push({ file: name, problem: `import specifier ${JSON.stringify(specifier)}` });
      }
    }
  }
  return findings;
}

/** B-2: every finding in the tsc output and the bundles (empty when the build is clean). */
export function scanUi(bundles: UiBundles, dir: string = UI_DIST_DIR): Finding[] {
  const tscOutput = distJsFiles(dir).flatMap((file) =>
    scanCode(`dist/${file}`, readFileSync(join(dir, file), 'utf8')),
  );
  return [
    ...tscOutput,
    ...scanGraph('ui/controller', bundles.controller, ['controller'], []),
    ...scanGraph('ui/react', bundles.react, ['react', 'controller'], REACT_EXTERNALS),
    // The first load also holds the runtime and its own dependencies: externals and content only.
    ...scanGraph('first load', bundles.firstLoad, null, REACT_EXTERNALS),
  ];
}

function formatReport(report: UiReport): string {
  const lines = [
    `esbuild ${report.versions.esbuild}, Node ${report.versions.node}, zlib ${report.versions.zlib}; ` +
      `minify, esm, ${report.settings.target}, ${report.settings.platform}; gzip level ${report.settings.gzipLevel}`,
    report.budgetPolicy,
    '',
    `${'group / file'.padEnd(60)}${'raw'.padStart(9)}${'gzip'.padStart(9)}`,
  ];
  for (const g of report.groups) {
    lines.push(`${g.name.padEnd(60)}${String(g.raw).padStart(9)}${String(g.gzip).padStart(9)}`);
    if (g.files.length > 1) {
      for (const f of g.files) {
        lines.push(
          `  ${f.file.padEnd(58)}${String(f.raw).padStart(9)}${String(f.gzip).padStart(9)}`,
        );
      }
    }
  }
  return lines.join('\n');
}

async function main(): Promise<void> {
  const styles = buildStyles();
  const bundles = await bundleUi();
  const findings = scanUi(bundles);
  const report = measureUi(bundles, styles);
  writeFileSync(
    join(UI_DIST_DIR, 'bundle-size-report.json'),
    `${JSON.stringify(report, null, 2)}\n`,
  );
  console.log(formatReport(report));
  if (findings.length > 0) {
    console.error('\nForbidden content or imports in @yoursearch/ui:');
    for (const f of findings) console.error(`  ${f.file}: ${f.problem}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}

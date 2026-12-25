/**
 * Bundles @yoursearch/runtime-browser and reports its sizes (planning review sections 6.4
 * and 10.1; TD-28 M3-D9, M3-D11, T4, T5). Run after tsc (`pnpm build` does both):
 *
 *   node scripts/build-runtime-browser.ts           build, scan, report
 *   node scripts/build-runtime-browser.ts --check   ... and exit 1 if a budget is exceeded
 *
 * Outputs, in packages/runtime-browser/dist:
 *   worker.js              the self-contained Worker (no imports at all)
 *   standalone/client.js   the client for pages without a bundler, code-split: the
 *                          main-thread fallback is a chunk loaded by dynamic import()
 *   standalone/worker.js   a copy of worker.js, where the standalone client looks for it
 *   bundle-size-report.json
 *
 * Every output that contains MiniSearch code (MIT) starts with a one-line copyright notice
 * that points to the package's THIRD_PARTY_NOTICES.md (M5 S2); budgets measure it too.
 *
 * Also measured, never written: the bundler-consumer build. A project with a bundler
 * imports the package's `dist/index.js` (the tsc output) and bundles it itself. That build
 * is reproduced in memory with the same fixed settings (splitting on, so the fallback stays
 * a lazy chunk), its initial load is held to the same client budget, and its outputs are
 * scanned like the shipped bundles. A consumer's own bundler and settings will differ
 * somewhat; this is the same code under the measurement settings, not a promise about
 * every bundler (planning review section 10.1, the S11 gate).
 *
 * Fixed settings (identical locally and in CI): esbuild (exact pinned version), bundle,
 * minify, format esm, target es2022, platform browser; gzip through node:zlib at level 9.
 * Raw (minified) and gzip bytes are reported separately for every file.
 *
 * Accounting (T4): the client's initial load is its entry plus every chunk the entry imports
 * statically (shared chunks); the fallback is every chunk reachable only through the
 * dynamic import. Every build output is scanned for eval, new Function, Function(, node:
 * specifiers, and bare import specifiers (T-B2, T-B3); a finding always fails the script.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

import * as esbuild from 'esbuild';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkgDir = join(root, 'packages', 'runtime-browser');
export const DIST_DIR = join(pkgDir, 'dist');

/** The settings TD-28 M3-D11 fixes for every measured bundle. */
export const BUNDLE_SETTINGS = {
  bundle: true,
  minify: true,
  format: 'esm',
  target: 'es2022',
  platform: 'browser',
} as const satisfies esbuild.BuildOptions;
export const GZIP_LEVEL = 9;

/**
 * M3 budgets in gzip bytes (TD-28 M3-D11, amended 2026-12-11 after the S7 measurement;
 * first approved as 20,000 / 20,000 / 6,000). Reviewed again at M5. Never raised to absorb
 * an overrun: an overrun needs a separate review and approval.
 */
export const BUDGETS = { worker: 22_000, fallback: 21_500, clientInitial: 6_750 } as const;

/** Recorded in every report next to the budgets. */
export const BUDGET_POLICY =
  'M3 budgets (TD-28 M3-D11, amended 2026-12-11), reviewed again at M5. ' +
  'An overrun needs a separate review and approval; budgets are never raised to absorb one.';

export interface Built {
  readonly outDir: string;
  readonly worker: esbuild.Metafile;
  readonly client: esbuild.Metafile;
}

/** The bundler-consumer build of `dist/index.js`, in memory (output path -> bytes). */
export interface ConsumerBuild {
  readonly meta: esbuild.Metafile;
  readonly files: ReadonlyMap<string, Uint8Array>;
}

/** Where the consumer build's outputs would go; nothing is written there. */
const CONSUMER_DIR = join(DIST_DIR, 'bundler-consumer');

/** Build the Worker and the standalone client into `outDir`. */
export async function bundleRuntimeBrowser(outDir: string = DIST_DIR): Promise<Built> {
  const standalone = join(outDir, 'standalone');
  // Chunk names carry content hashes: stale chunks of an earlier build must not linger.
  rmSync(standalone, { recursive: true, force: true });
  mkdirSync(standalone, { recursive: true });
  const common = {
    ...BUNDLE_SETTINGS,
    absWorkingDir: root,
    metafile: true,
    logLevel: 'silent',
  } as const;
  const worker = await esbuild.build({
    ...common,
    entryPoints: [join(pkgDir, 'src', 'worker.ts')],
    outfile: join(outDir, 'worker.js'),
  });
  const client = await esbuild.build({
    ...common,
    entryPoints: { client: join(pkgDir, 'src', 'index.ts') },
    outdir: standalone,
    splitting: true,
    chunkNames: '[name]-[hash]',
  });
  // MiniSearch is MIT licensed: every published file that contains its code starts with its
  // copyright notice (M5 S2). The banner is added before measuring, so budgets count it.
  const banner = miniSearchBanner();
  for (const meta of [worker.metafile, client.metafile]) {
    for (const output of Object.keys(meta.outputs)) {
      if (!output.endsWith('.js') || !containsMiniSearch(meta, output)) continue;
      const path = resolve(root, output);
      writeFileSync(path, banner + readFileSync(path, 'utf8'));
    }
  }
  copyFileSync(join(outDir, 'worker.js'), join(standalone, 'worker.js'));
  return { outDir, worker: worker.metafile, client: client.metafile };
}

/** The installed MiniSearch package (resolved from core, which depends on it): version, licence. */
export function miniSearchPackage(): { readonly version: string; readonly license: string } {
  const require = createRequire(join(root, 'packages', 'core', 'package.json'));
  // minisearch's "exports" hides package.json, so walk up from the resolved entry point.
  let dir = dirname(require.resolve('minisearch'));
  for (let i = 0; i < 6; i++, dir = dirname(dir)) {
    const manifest = join(dir, 'package.json');
    if (!existsSync(manifest)) continue;
    const pkg = JSON.parse(readFileSync(manifest, 'utf8')) as { name?: unknown; version?: unknown };
    if (pkg.name === 'minisearch' && typeof pkg.version === 'string') {
      return { version: pkg.version, license: readFileSync(join(dir, 'LICENSE.txt'), 'utf8') };
    }
  }
  throw new Error('the minisearch package could not be located');
}

/**
 * The one-line notice that starts every bundle containing MiniSearch code. The complete
 * licence text ships in the package (THIRD_PARTY_NOTICES.md).
 */
export function miniSearchBanner(): string {
  const { version, license } = miniSearchPackage();
  const copyright = license.split(/\r?\n/, 1)[0]?.trim() ?? '';
  if (!/^Copyright \d{4} /.test(copyright) || copyright.includes('*/')) {
    throw new Error(`unexpected MiniSearch copyright line: ${copyright}`);
  }
  return (
    `/*! MiniSearch ${version} | ${copyright} | MIT License | ` +
    'full notice: @yoursearch/runtime-browser/THIRD_PARTY_NOTICES.md */\n'
  );
}

/** Whether a build output contains MiniSearch code, by the metafile's inputs. */
export function containsMiniSearch(meta: esbuild.Metafile, output: string): boolean {
  return Object.keys(meta.outputs[output]?.inputs ?? {}).some((input) =>
    contributorName(input).startsWith('minisearch:'),
  );
}

/**
 * Bundle `dist/index.js` (the tsc output, as a bundler consumer imports it) with the fixed
 * settings, in memory. Needs `tsc -b` to have run (`pnpm build` does).
 */
export async function bundleConsumer(): Promise<ConsumerBuild> {
  const result = await esbuild.build({
    ...BUNDLE_SETTINGS,
    absWorkingDir: root,
    entryPoints: [join(DIST_DIR, 'index.js')],
    outdir: CONSUMER_DIR,
    splitting: true,
    chunkNames: '[name]-[hash]',
    metafile: true,
    write: false,
    logLevel: 'silent',
  });
  const files = new Map(
    result.outputFiles.map((f) => [toPosix(relative(root, f.path)), f.contents]),
  );
  return { meta: result.metafile, files };
}

export interface FileSize {
  /** Path relative to the output directory, with forward slashes. */
  readonly file: string;
  readonly raw: number;
  readonly gzip: number;
}

export interface Group {
  readonly name: string;
  readonly files: readonly FileSize[];
  readonly raw: number;
  readonly gzip: number;
  readonly budget?: number;
  /** Largest inputs by minified bytes in this group's files. */
  readonly contributors: ReadonlyArray<{ readonly input: string; readonly bytes: number }>;
  /**
   * Diagnostics only, never gated: minified bytes (before gzip) by origin. `engine` is core
   * plus MiniSearch, `runtime` is runtime-browser's own code. Modules compress together, so
   * these do not split the gzip size.
   */
  readonly composition: {
    readonly engine: number;
    readonly runtime: number;
    readonly other: number;
  };
}

/** Which part of the code a metafile input (by `contributorName`) belongs to. */
function originOf(input: string): 'engine' | 'runtime' | 'other' {
  if (input.startsWith('minisearch:') || input.startsWith('core/')) return 'engine';
  if (input.startsWith('runtime-browser/')) return 'runtime';
  return 'other';
}

export interface Report {
  readonly versions: { readonly esbuild: string; readonly node: string; readonly zlib: string };
  readonly settings: typeof BUNDLE_SETTINGS & { readonly gzipLevel: number };
  readonly budgetPolicy: string;
  readonly groups: readonly Group[];
  readonly overBudget: readonly string[];
}

const toPosix = (path: string): string => path.split(sep).join('/');

type GroupOf = (name: string, files: readonly string[], budget?: number) => Group;

/**
 * A group builder over one build's metafile outputs. `read` returns an output's bytes;
 * file names are shown relative to `base`.
 */
function groupsOf(
  outputs: esbuild.Metafile['outputs'],
  read: (output: string) => Uint8Array,
  base: string,
): GroupOf {
  const size = (output: string): FileSize => {
    const bytes = read(output);
    return {
      file: toPosix(relative(base, resolve(root, output))),
      raw: bytes.length,
      gzip: gzipSync(bytes, { level: GZIP_LEVEL }).length,
    };
  };
  return (name, files, budget) => {
    const sizes = files.map(size);
    const contributions = new Map<string, number>();
    for (const file of files) {
      for (const [input, info] of Object.entries(outputs[file]?.inputs ?? {})) {
        const key = contributorName(input);
        contributions.set(key, (contributions.get(key) ?? 0) + info.bytesInOutput);
      }
    }
    return {
      name,
      files: sizes,
      raw: sizes.reduce((sum, f) => sum + f.raw, 0),
      gzip: sizes.reduce((sum, f) => sum + f.gzip, 0),
      ...(budget === undefined ? {} : { budget }),
      contributors: [...contributions]
        .map(([input, bytes]) => ({ input, bytes }))
        .sort((a, b) => b.bytes - a.bytes || a.input.localeCompare(b.input))
        .slice(0, 12),
      composition: [...contributions].reduce(
        (sum, [input, bytes]) => ({ ...sum, [originOf(input)]: sum[originOf(input)] + bytes }),
        { engine: 0, runtime: 0, other: 0 },
      ),
    };
  };
}

/**
 * Measure the build: every output file and the budgeted groups, plus the bundler-consumer
 * build when given (its initial load has the same budget as the standalone client's).
 */
export function measure(built: Built, consumer?: ConsumerBuild): Report {
  const group = groupsOf(
    { ...built.worker.outputs, ...built.client.outputs },
    (output) => readFileSync(resolve(root, output)),
    built.outDir,
  );

  const workerFile = Object.keys(built.worker.outputs).find((o) => o.endsWith('.js'));
  if (workerFile === undefined) throw new Error('the Worker build produced no output');
  const { entry, initial, fallback } = classifyClient(built.client);
  const shared = initial.filter((o) => o !== entry);

  const groups = [
    group('worker', [workerFile], BUDGETS.worker),
    group('client entry', [entry]),
    group('client shared chunks', shared),
    group('client initial (entry + shared chunks)', initial, BUDGETS.clientInitial),
    group('main-thread fallback', fallback, BUDGETS.fallback),
    group('client initial + fallback (information, T4)', [...initial, ...fallback]),
  ];
  if (consumer !== undefined) {
    const consumerGroup = groupsOf(
      consumer.meta.outputs,
      (output) => {
        const bytes = consumer.files.get(output);
        if (bytes === undefined) throw new Error(`no bytes for consumer output ${output}`);
        return bytes;
      },
      // The consumer build belongs to the package's dist/, wherever `built` was written.
      DIST_DIR,
    );
    const split = classifyClient(consumer.meta, 'dist/index.js');
    groups.push(
      consumerGroup(
        'consumer initial (dist/index.js bundled)',
        split.initial,
        BUDGETS.clientInitial,
      ),
      consumerGroup('consumer fallback (information)', split.fallback),
    );
  }
  return {
    versions: {
      esbuild: esbuild.version,
      node: process.version,
      zlib: process.versions.zlib,
    },
    settings: { ...BUNDLE_SETTINGS, gzipLevel: GZIP_LEVEL },
    budgetPolicy: BUDGET_POLICY,
    groups,
    overBudget: groups
      .filter((g) => g.budget !== undefined && g.gzip > g.budget)
      .map((g) => g.name),
  };
}

/**
 * The client entry, its static closure (initial load), and the chunks reachable only
 * through dynamic imports (the fallback).
 */
export function classifyClient(
  meta: esbuild.Metafile,
  entryPoint = 'src/index.ts',
): {
  entry: string;
  initial: string[];
  fallback: string[];
} {
  const js = Object.keys(meta.outputs).filter((o) => o.endsWith('.js'));
  const entry = js.find((o) => meta.outputs[o]?.entryPoint?.endsWith(entryPoint) === true);
  if (entry === undefined) throw new Error('the client build has no entry output');
  const closure = (start: readonly string[], kinds: ReadonlySet<string>): string[] => {
    const seen = new Set<string>();
    const queue = [...start];
    for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
      if (seen.has(next)) continue;
      seen.add(next);
      for (const imported of meta.outputs[next]?.imports ?? []) {
        if (kinds.has(imported.kind) && !imported.external) queue.push(imported.path);
      }
    }
    return [...seen].sort();
  };
  const initial = closure([entry], new Set(['import-statement']));
  const dynamicTargets = initial.flatMap((o) =>
    (meta.outputs[o]?.imports ?? []).filter((i) => i.kind === 'dynamic-import').map((i) => i.path),
  );
  const reachable = closure(dynamicTargets, new Set(['import-statement', 'dynamic-import']));
  const fallback = reachable.filter((o) => !initial.includes(o));
  const unaccounted = js.filter((o) => !initial.includes(o) && !fallback.includes(o));
  if (unaccounted.length > 0)
    throw new Error(`unaccounted client outputs: ${unaccounted.join(', ')}`);
  return { entry, initial: [entry, ...initial.filter((o) => o !== entry)], fallback };
}

/** A readable name for a metafile input: the package and file, without store paths. */
function contributorName(input: string): string {
  const posix = toPosix(input);
  const store = /node_modules\/\.pnpm\/[^/]+\/node_modules\/((?:@[^/]+\/)?[^/]+)\/(.*)$/.exec(
    posix,
  );
  if (store !== null) return `${store[1] ?? ''}: ${store[2] ?? ''}`;
  return posix.replace(/^packages\//, '');
}

export interface Finding {
  readonly file: string;
  readonly problem: string;
}

/** T-B2, T-B3: forbidden constructs and bare specifiers in every output of the build. */
export function scan(built: Built): Finding[] {
  const files = [...Object.keys(built.worker.outputs), ...Object.keys(built.client.outputs)].filter(
    (o) => o.endsWith('.js'),
  );
  return files.flatMap((output) =>
    scanCode(
      toPosix(relative(built.outDir, resolve(root, output))),
      readFileSync(resolve(root, output), 'utf8'),
    ),
  );
}

/** The same scan over the bundler-consumer build's outputs. */
export function scanConsumer(consumer: ConsumerBuild): Finding[] {
  const decoder = new TextDecoder();
  return [...consumer.files]
    .filter(([output]) => output.endsWith('.js'))
    .flatMap(([output, bytes]) =>
      scanCode(toPosix(relative(DIST_DIR, resolve(root, output))), decoder.decode(bytes)),
    );
}

function scanCode(file: string, code: string): Finding[] {
  const findings: Finding[] = [];
  for (const [problem, pattern] of FORBIDDEN) {
    if (pattern.test(code)) findings.push({ file, problem });
  }
  for (const specifier of importSpecifiers(code)) {
    if (!specifier.startsWith('./') && !specifier.startsWith('../')) {
      findings.push({
        file,
        problem: `bare or absolute import specifier ${JSON.stringify(specifier)}`,
      });
    }
  }
  return findings;
}

const FORBIDDEN: ReadonlyArray<readonly [string, RegExp]> = [
  ['eval(', /\beval\s*\(/],
  ['new Function', /\bnew\s+Function\b/],
  ['Function(', /(?<![\w$.])Function\s*\(/],
  ['node: specifier', /["'`]node:/],
];

/** Static and dynamic import specifiers in minified ESM output. */
export function importSpecifiers(code: string): string[] {
  const found: string[] = [];
  const patterns = [
    /\b(?:import|export)\b[^"'`;()]*?\bfrom\s*["']([^"']+)["']/g,
    /\bimport\s*["']([^"']+)["']/g,
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
  ];
  for (const pattern of patterns) {
    for (const match of code.matchAll(pattern)) if (match[1] !== undefined) found.push(match[1]);
  }
  return found;
}

function formatReport(report: Report): string {
  const lines = [
    `esbuild ${report.versions.esbuild}, Node ${report.versions.node}, zlib ${report.versions.zlib}; ` +
      `minify, esm, ${report.settings.target}, ${report.settings.platform}; gzip level ${report.settings.gzipLevel}`,
    report.budgetPolicy,
    '',
    `${'group / file'.padEnd(52)}${'raw'.padStart(9)}${'gzip'.padStart(9)}${'budget'.padStart(9)}`,
  ];
  for (const group of report.groups) {
    const verdict =
      group.budget === undefined ? '' : group.gzip > group.budget ? '  OVER BUDGET' : '  ok';
    lines.push(
      `${group.name.padEnd(52)}${String(group.raw).padStart(9)}${String(group.gzip).padStart(9)}` +
        `${(group.budget === undefined ? '-' : String(group.budget)).padStart(9)}${verdict}`,
    );
    for (const f of group.files) {
      lines.push(`  ${f.file.padEnd(50)}${String(f.raw).padStart(9)}${String(f.gzip).padStart(9)}`);
    }
    const { engine, runtime, other } = group.composition;
    if (group.budget !== undefined) {
      lines.push(
        `  diagnostics, minified bytes before gzip: engine ${engine}, runtime ${runtime}, other ${other}`,
      );
    }
  }
  return lines.join('\n');
}

async function main(): Promise<void> {
  const check = process.argv.includes('--check');
  const built = await bundleRuntimeBrowser();
  const consumer = await bundleConsumer();
  const findings = [...scan(built), ...scanConsumer(consumer)];
  const report = measure(built, consumer);
  writeFileSync(join(DIST_DIR, 'bundle-size-report.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(formatReport(report));
  if (findings.length > 0) {
    console.error('\nForbidden content in the bundles:');
    for (const f of findings) console.error(`  ${f.file}: ${f.problem}`);
    process.exitCode = 1;
  }
  if (report.overBudget.length > 0) {
    const message = `\nOver budget: ${report.overBudget.join(', ')} (budgets are never raised to absorb an overrun).`;
    if (check) {
      console.error(message);
      process.exitCode = 1;
    } else {
      console.warn(message);
    }
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}

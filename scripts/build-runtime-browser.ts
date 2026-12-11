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
 * Fixed settings (identical locally and in CI): esbuild (exact pinned version), bundle,
 * minify, format esm, target es2022, platform browser; gzip through node:zlib at level 9.
 * Raw (minified) and gzip bytes are reported separately for every file.
 *
 * Accounting (T4): the client's initial load is its entry plus every chunk the entry imports
 * statically (shared chunks); the fallback is every chunk reachable only through the
 * dynamic import. Every build output is scanned for eval, new Function, Function(, node:
 * specifiers, and bare import specifiers (T-B2, T-B3); a finding always fails the script.
 */
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
  copyFileSync(join(outDir, 'worker.js'), join(standalone, 'worker.js'));
  return { outDir, worker: worker.metafile, client: client.metafile };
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
}

export interface Report {
  readonly versions: { readonly esbuild: string; readonly node: string; readonly zlib: string };
  readonly settings: typeof BUNDLE_SETTINGS & { readonly gzipLevel: number };
  readonly budgetPolicy: string;
  readonly groups: readonly Group[];
  readonly overBudget: readonly string[];
}

const toPosix = (path: string): string => path.split(sep).join('/');

/** Measure the build: every output file and the budgeted groups. */
export function measure(built: Built): Report {
  const outputs = { ...built.worker.outputs, ...built.client.outputs };
  const size = (output: string): FileSize => {
    const bytes = readFileSync(resolve(root, output));
    return {
      file: toPosix(relative(built.outDir, resolve(root, output))),
      raw: bytes.length,
      gzip: gzipSync(bytes, { level: GZIP_LEVEL }).length,
    };
  };
  const group = (name: string, files: readonly string[], budget?: number): Group => {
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
    };
  };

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
export function classifyClient(meta: esbuild.Metafile): {
  entry: string;
  initial: string[];
  fallback: string[];
} {
  const js = Object.keys(meta.outputs).filter((o) => o.endsWith('.js'));
  const entry = js.find((o) => meta.outputs[o]?.entryPoint?.endsWith('src/index.ts') === true);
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
  const findings: Finding[] = [];
  const files = [...Object.keys(built.worker.outputs), ...Object.keys(built.client.outputs)].filter(
    (o) => o.endsWith('.js'),
  );
  for (const output of files) {
    const file = toPosix(relative(built.outDir, resolve(root, output)));
    const code = readFileSync(resolve(root, output), 'utf8');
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
  }
  return lines.join('\n');
}

async function main(): Promise<void> {
  const check = process.argv.includes('--check');
  const built = await bundleRuntimeBrowser();
  const findings = scan(built);
  const report = measure(built);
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

/**
 * Packs the seven published packages and checks the tarballs (M5 S2; M5 planning review B-14,
 * docs/reviews/M5_S2_PLAN.md section 4.10). Run after the publishing build:
 *
 *   pnpm build:publish && pnpm check-packages             contents, then installation
 *   node scripts/check-packages.ts --contents-only        contents only (no registry access)
 *   node scripts/check-packages.ts --out <dir>            also keep the checked tarballs, with
 *                                                         SHA256SUMS and integrity.json
 *   node scripts/check-packages.ts --from <dir>           check those tarballs instead of packing
 *   ... --cli-only                                        install only the CLI (Node lanes)
 *
 * With --from, every tarball must match its recorded digest: the RELEASE_DIGESTS environment
 * variable when set (the release workflow passes the `verify` job's output), otherwise the
 * directory's own integrity.json.
 *
 * Part 1, contents. Every tarball must contain exactly the intended files, derived from the
 * sources, not from `dist`: package.json, README.md, the root LICENSE, CHANGELOG.md when it
 * exists, the compiled modules of `src` (JavaScript, plus declarations except for the CLI),
 * and the package's own extras (bundles, stylesheets, schema, notices). So a stale module, a
 * source map, `.tsbuildinfo`, a size report, or development content fails the check, and so
 * does a `sourceMappingURL` comment. The packed manifest is checked too: no `private`, public
 * access for scoped names, repository metadata, lockstep versions, exact internal
 * dependencies, no `workspace:` or `catalog:` specifier, export and bin targets present.
 *
 * Part 2, independent installation. For each package, a fresh npm project in the system
 * temporary directory (outside the repository) installs only that tarball and the tarballs of
 * its internal dependency closure, then imports or resolves every exported subpath and
 * type-checks a consumer file against the installed declarations with the repository's
 * TypeScript (`skipLibCheck: false`). The CLI project also runs the installed bin: --version,
 * init, build --strict, and query, on Markdown, MDX, and JSON content. Third-party
 * dependencies are installed with `--ignore-scripts` and `--before` 7 days ago, matching the
 * repository's release-age rule (TECHNICAL_DECISIONS TD-02); the only extra packages are the
 * exact pins below. Needs registry access.
 */
import { execSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

import { miniSearchBanner } from './build-runtime-browser.ts';
import {
  digestProblems,
  digestTarballs,
  option,
  parseReleaseDigests,
  type ReleaseDigests,
} from './release-common.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPOSITORY = 'git+https://github.com/Mahipkaushal/yoursearch.git';

/** Exact pins for the consumer projects (TD-31 D-12): already used by the repository. */
export const CONSUMER_PINS = {
  react: '19.3.1',
  'react-dom': '19.3.1',
  '@types/react': '19.3.3',
  '@types/node': '22.20.7',
} as const;

export interface PublishedPackage {
  /** Folder under packages/. */
  readonly dir: string;
  readonly name: string;
  /** Build-time packages declare engines.node (TD-01). */
  readonly nodeEngine: boolean;
  /** The CLI ships no declarations (no importable entry point). */
  readonly declarations: boolean;
  /** Source extensions tsc compiles (tsconfig.build.json `include`). */
  readonly extensions: readonly string[];
  /** Sources tsc does not compile (tsconfig.build.json `exclude`). */
  readonly excluded: readonly string[];
  /** Files besides package.json, README.md, LICENSE, CHANGELOG.md, and the compiled modules. */
  readonly extras: readonly string[];
  /** Generated file names (content-hashed chunks) also allowed under dist/. */
  readonly generated?: RegExp;
}

export const PUBLISHED: readonly PublishedPackage[] = [
  {
    dir: 'core',
    name: '@yoursearch/core',
    nodeEngine: false,
    declarations: true,
    extensions: ['.ts'],
    excluded: [],
    extras: [],
  },
  {
    dir: 'config',
    name: '@yoursearch/config',
    nodeEngine: true,
    declarations: true,
    extensions: ['.ts'],
    excluded: [],
    extras: ['schema/yoursearch.config.schema.json'],
  },
  {
    dir: 'adapters',
    name: '@yoursearch/adapters',
    nodeEngine: true,
    declarations: true,
    extensions: ['.ts'],
    excluded: [],
    extras: [],
  },
  {
    dir: 'indexing',
    name: '@yoursearch/indexing',
    nodeEngine: true,
    declarations: true,
    extensions: ['.ts'],
    excluded: [],
    extras: [],
  },
  {
    dir: 'runtime-browser',
    name: '@yoursearch/runtime-browser',
    nodeEngine: false,
    declarations: true,
    extensions: ['.ts'],
    excluded: ['worker.ts'],
    extras: [
      'THIRD_PARTY_NOTICES.md',
      'dist/worker.js',
      'dist/standalone/client.js',
      'dist/standalone/worker.js',
    ],
    generated: /^dist\/standalone\/(?:chunk|local-executor)-[A-Z0-9]+\.js$/,
  },
  {
    dir: 'ui',
    name: '@yoursearch/ui',
    nodeEngine: false,
    declarations: true,
    extensions: ['.ts', '.tsx'],
    excluded: [],
    extras: ['dist/styles.css', 'dist/base.css'],
  },
  {
    dir: 'cli',
    name: 'yoursearch',
    nodeEngine: true,
    declarations: false,
    extensions: ['.ts'],
    excluded: [],
    extras: ['schema/yoursearch.config.schema.json'],
  },
];

const toPosix = (path: string): string => path.split(sep).join('/');

/** Every file under `dir`, relative to it, with forward slashes. */
function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => toPosix(relative(dir, join(entry.parentPath, entry.name))));
}

/**
 * The exact file list a tarball must contain, from the sources and the package's fixed
 * extras. `generated` names (content-hashed chunks) are matched separately.
 */
export function expectedFiles(pkg: PublishedPackage, pkgDir: string): Set<string> {
  const expected = new Set(['package.json', 'README.md', 'LICENSE', ...pkg.extras]);
  if (existsSync(join(pkgDir, 'CHANGELOG.md'))) expected.add('CHANGELOG.md');
  for (const source of filesUnder(join(pkgDir, 'src'))) {
    if (source.endsWith('.d.ts') || pkg.excluded.includes(source)) continue;
    const extension = pkg.extensions.find((e) => source.endsWith(e));
    if (extension === undefined) continue;
    const base = source.slice(0, -extension.length);
    expected.add(`dist/${base}.js`);
    if (pkg.declarations) expected.add(`dist/${base}.d.ts`);
  }
  return expected;
}

/** Entries of a gzipped tar archive (ustar, with pax extended headers), path -> bytes. */
export function readTarball(gzipped: Uint8Array): Map<string, Buffer> {
  const data = gunzipSync(gzipped);
  const entries = new Map<string, Buffer>();
  const text = (start: number, length: number): string => {
    const raw = data.subarray(start, start + length);
    const end = raw.indexOf(0);
    return raw.subarray(0, end === -1 ? raw.length : end).toString('utf8');
  };
  let offset = 0;
  let paxPath: string | undefined;
  while (offset + 512 <= data.length) {
    if (data.subarray(offset, offset + 512).every((byte) => byte === 0)) break;
    const name = text(offset, 100);
    const size = Number.parseInt(text(offset + 124, 12).trim() || '0', 8);
    const type = text(offset + 156, 1);
    const prefix = text(offset + 345, 155);
    const body = data.subarray(offset + 512, offset + 512 + size);
    offset += 512 + Math.ceil(size / 512) * 512;
    if (type === 'x') {
      const match = /\d+ path=([^\n]*)\n/.exec(body.toString('utf8'));
      paxPath = match?.[1];
      continue;
    }
    if (type === 'g') continue;
    const path = paxPath ?? (prefix === '' ? name : `${prefix}/${name}`);
    paxPath = undefined;
    if (type === '0' || type === '' || type === '\0') {
      entries.set(path.replace(/^package\//, ''), Buffer.from(body));
    }
  }
  return entries;
}

export interface Manifest {
  readonly name?: string;
  readonly version?: string;
  readonly private?: boolean;
  readonly license?: string;
  readonly homepage?: string;
  readonly bugs?: { readonly url?: string };
  readonly repository?: {
    readonly type?: string;
    readonly url?: string;
    readonly directory?: string;
  };
  readonly publishConfig?: { readonly access?: string };
  readonly engines?: Record<string, string>;
  readonly bin?: Record<string, string>;
  readonly exports?: Record<string, unknown>;
  readonly dependencies?: Record<string, string>;
  readonly peerDependencies?: Record<string, string>;
  readonly peerDependenciesMeta?: Record<string, { readonly optional?: boolean }>;
  readonly devDependencies?: Record<string, string>;
  readonly optionalDependencies?: Record<string, string>;
}

const INTERNAL = new Set(PUBLISHED.map((p) => p.name));

/** Every string target of an `exports` or `bin` value. */
function targets(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (value === null || typeof value !== 'object') return [];
  return Object.values(value).flatMap(targets);
}

/** Problems with one packed manifest. */
export function manifestProblems(
  pkg: PublishedPackage,
  manifest: Manifest,
  version: string,
  files: ReadonlySet<string>,
): string[] {
  const problems: string[] = [];
  const add = (message: string): void => {
    problems.push(`${pkg.name}: ${message}`);
  };
  if (manifest.name !== pkg.name) add(`name is ${String(manifest.name)}`);
  if (manifest.version !== version)
    add(`version ${String(manifest.version)} is not the lockstep ${version}`);
  if (manifest.private !== undefined) add('"private" is set');
  if (manifest.license !== 'MIT') add(`license is ${String(manifest.license)}`);
  const repo = manifest.repository;
  if (repo?.type !== 'git' || repo.url !== REPOSITORY || repo.directory !== `packages/${pkg.dir}`) {
    add(`repository is ${JSON.stringify(repo)}`);
  }
  if (
    manifest.homepage !==
    `https://github.com/Mahipkaushal/yoursearch/tree/main/packages/${pkg.dir}#readme`
  ) {
    add(`homepage is ${String(manifest.homepage)}`);
  }
  if (manifest.bugs?.url !== 'https://github.com/Mahipkaushal/yoursearch/issues')
    add('bugs.url missing');
  const scoped = pkg.name.startsWith('@');
  if (scoped && manifest.publishConfig?.access !== 'public')
    add('publishConfig.access is not "public"');
  if (!scoped && manifest.publishConfig !== undefined) add('unexpected publishConfig');
  const engine = manifest.engines?.node;
  if (pkg.nodeEngine ? engine !== '>=22.18' : engine !== undefined)
    add(`engines.node is ${String(engine)}`);
  for (const field of [
    'dependencies',
    'peerDependencies',
    'devDependencies',
    'optionalDependencies',
  ] as const) {
    for (const [dep, spec] of Object.entries(manifest[field] ?? {})) {
      if (/^(?:workspace|catalog):/.test(spec)) add(`${field}.${dep} is "${spec}"`);
    }
  }
  for (const [dep, spec] of Object.entries(manifest.dependencies ?? {})) {
    if (INTERNAL.has(dep) && spec !== version)
      add(`dependency ${dep} is "${spec}", not exactly ${version}`);
  }
  for (const [dep, spec] of Object.entries(manifest.peerDependencies ?? {})) {
    if (INTERNAL.has(dep) && spec !== `^${version}`)
      add(`peer ${dep} is "${spec}", not ^${version}`);
  }
  if (pkg.dir === 'ui') {
    if (manifest.peerDependencies?.react !== '^18.3 || ^19') add('react peer changed');
    if (manifest.peerDependenciesMeta?.react?.optional !== true) add('react peer is not optional');
    if (manifest.peerDependencies?.['react-dom'] !== undefined) add('unexpected react-dom peer');
  }
  for (const target of [...targets(manifest.exports), ...targets(manifest.bin)]) {
    if (!files.has(target.replace(/^\.\//, ''))) add(`target ${target} is not in the tarball`);
  }
  return problems;
}

/** Problems with one tarball's file list and contents (manifest excluded). */
export function contentProblems(
  pkg: PublishedPackage,
  expected: ReadonlySet<string>,
  entries: ReadonlyMap<string, Buffer>,
  reference: {
    readonly license: Buffer;
    readonly schema: Buffer;
    readonly banner: string;
    readonly notices?: Buffer;
  },
): string[] {
  const problems: string[] = [];
  const add = (message: string): void => {
    problems.push(`${pkg.name}: ${message}`);
  };
  const files = [...entries.keys()];
  for (const file of files) {
    if (!expected.has(file) && !(pkg.generated?.test(file) ?? false))
      add(`unexpected file ${file}`);
  }
  for (const file of expected) if (!entries.has(file)) add(`missing file ${file}`);
  if (pkg.generated !== undefined && !files.some((f) => pkg.generated?.test(f))) {
    add('no generated chunk found');
  }
  for (const [file, bytes] of entries) {
    if (/\.(?:js|d\.ts|css)$/.test(file) && bytes.toString('utf8').includes('sourceMappingURL')) {
      add(`${file} has a sourceMappingURL comment`);
    }
  }
  if (!entries.get('LICENSE')?.equals(reference.license))
    add('LICENSE differs from the root LICENSE');
  const schema = entries.get('schema/yoursearch.config.schema.json');
  if (schema !== undefined && !schema.equals(reference.schema)) {
    add('schema differs from @yoursearch/config/schema/yoursearch.config.schema.json');
  }
  if (
    pkg.dir === 'cli' &&
    !(entries.get('dist/bin.js')?.toString('utf8').startsWith('#!/usr/bin/env node\n') ?? false)
  ) {
    add('dist/bin.js has no node shebang');
  }
  if (pkg.dir === 'runtime-browser') {
    if (
      reference.notices === undefined ||
      !entries.get('THIRD_PARTY_NOTICES.md')?.equals(reference.notices)
    ) {
      add('THIRD_PARTY_NOTICES.md differs from the repository file');
    }
    for (const [file, bytes] of entries) {
      if (!file.endsWith('.js')) continue;
      const engine =
        file === 'dist/worker.js' ||
        /^dist\/standalone\/(?:worker|local-executor-[A-Z0-9]+)\.js$/.test(file);
      const code = bytes.toString('utf8');
      if (engine && !code.startsWith(reference.banner))
        add(`${file} does not start with the MiniSearch notice`);
      if (!engine && code.includes('MiniSearch 7.2.0 | Copyright'))
        add(`${file} has an unexpected MiniSearch notice`);
    }
  }
  return problems;
}

/** Internal packages a package needs installed: dependencies and peers, transitively. */
export function closure(name: string, manifests: ReadonlyMap<string, Manifest>): string[] {
  const seen = new Set<string>();
  const visit = (current: string): void => {
    if (seen.has(current)) return;
    seen.add(current);
    const manifest = manifests.get(current);
    for (const dep of [
      ...Object.keys(manifest?.dependencies ?? {}),
      ...Object.keys(manifest?.peerDependencies ?? {}),
    ]) {
      if (INTERNAL.has(dep)) visit(dep);
    }
  };
  visit(name);
  return [...seen].sort();
}

function sh(command: string, cwd: string): string {
  return execSync(command, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
  });
}

const quote = (path: string): string => `"${path}"`;

/** Imports and resolutions that must succeed in an installed package, as module code. */
function importCheck(pkg: PublishedPackage): string {
  const lines: string[] = [
    "import assert from 'node:assert/strict';",
    "import { existsSync } from 'node:fs';",
    "import { fileURLToPath } from 'node:url';",
  ];
  const imported = (specifier: string): void => {
    lines.push(
      `{ const m = await import('${specifier}'); assert.ok(Object.keys(m).length > 0, '${specifier}'); }`,
    );
  };
  const resolved = (specifier: string): void => {
    lines.push(
      `assert.ok(existsSync(fileURLToPath(import.meta.resolve('${specifier}'))), '${specifier}');`,
    );
  };
  switch (pkg.dir) {
    case 'core':
      imported('@yoursearch/core');
      imported('@yoursearch/core/errors');
      break;
    case 'config':
      imported('@yoursearch/config');
      resolved('@yoursearch/config/schema.json');
      break;
    case 'adapters':
      for (const sub of ['', '/markdown', '/mdx', '/json']) imported(`@yoursearch/adapters${sub}`);
      break;
    case 'indexing':
      imported('@yoursearch/indexing');
      break;
    case 'runtime-browser':
      imported('@yoursearch/runtime-browser');
      resolved('@yoursearch/runtime-browser/worker');
      break;
    case 'ui':
      imported('@yoursearch/ui/controller');
      imported('@yoursearch/ui/react');
      resolved('@yoursearch/ui/styles.css');
      resolved('@yoursearch/ui/base.css');
      break;
    case 'cli':
      resolved('yoursearch/schema.json');
      break;
  }
  for (const name of ['package.json']) resolved(`${pkg.name}/${name}`);
  lines.push("console.log('imports ok');");
  return lines.join('\n');
}

/** A consumer file that uses the package's public types, for `tsc --noEmit`. */
function typeCheck(pkg: PublishedPackage): string | undefined {
  switch (pkg.dir) {
    case 'core':
      return [
        "import { buildIndex, openIndex, type SearchDocument } from '@yoursearch/core';",
        "import { YourSearchError } from '@yoursearch/core/errors';",
        'export const build: typeof buildIndex = buildIndex;',
        'export const open: typeof openIndex = openIndex;',
        'export type Doc = SearchDocument;',
        'export const isError = (e: unknown): boolean => e instanceof YourSearchError;',
      ].join('\n');
    case 'config':
      return "import { defineConfig } from '@yoursearch/config';\nexport default defineConfig({ sources: [] });";
    case 'adapters':
      return [
        "import { markdownAdapter } from '@yoursearch/adapters/markdown';",
        "import { mdxAdapter } from '@yoursearch/adapters/mdx';",
        "import { jsonAdapter } from '@yoursearch/adapters/json';",
        "import type { ContentAdapter } from '@yoursearch/core';",
        'export const adapters: ContentAdapter[] = [markdownAdapter, mdxAdapter, jsonAdapter] as ContentAdapter[];',
      ].join('\n');
    case 'indexing':
      return "import { build } from '@yoursearch/indexing';\nexport const run: typeof build = build;";
    case 'runtime-browser':
      return [
        "import { createSearchClient, SearchClientError, type SearchClient } from '@yoursearch/runtime-browser';",
        "export const client: SearchClient = createSearchClient({ manifestUrl: '/search/manifest.json', worker: false });",
        'export const isError = (e: unknown): boolean => e instanceof SearchClientError;',
      ].join('\n');
    case 'ui':
      return [
        "import { createSearchController } from '@yoursearch/ui/controller';",
        "import { SearchBox, SearchProvider, useSearchState } from '@yoursearch/ui/react';",
        'export const parts = [createSearchController, SearchBox, SearchProvider, useSearchState];',
      ].join('\n');
    default:
      return undefined;
  }
}

/** Write a small Markdown, MDX, and JSON project and run the installed CLI on it. */
export function runCli(project: string, version: string): string[] {
  const problems: string[] = [];
  const write = (path: string, text: string): void => {
    mkdirSync(dirname(join(project, path)), { recursive: true });
    writeFileSync(join(project, path), text);
  };
  write(
    'docs/install.md',
    '---\ntitle: Install\n---\n# Install\n\nInstall the packages with npm.\n',
  );
  write(
    'docs/theme.mdx',
    '---\ntitle: Theming\n---\n# Theming\n\n<Callout title="Tip">Change the theme tokens.</Callout>\n',
  );
  write(
    'data/errors.json',
    `${JSON.stringify({ errors: [{ code: 'E_RAW', title: 'Raw byte error', body: 'A raw byte was rejected.' }] })}\n`,
  );
  const npx = (args: string): string => sh(`npx --no-install yoursearch ${args}`, project).trim();
  if (npx('--version') !== version) problems.push(`yoursearch --version is not ${version}`);
  npx('init');
  const configPath = join(project, 'yoursearch.config.json');
  const config = JSON.parse(readFileSync(configPath, 'utf8')) as {
    $schema: string;
    sources: unknown[];
  };
  if (!existsSync(join(project, config.$schema)))
    problems.push(`$schema ${config.$schema} does not resolve`);
  config.sources.push({
    id: 'errors',
    adapter: 'json',
    type: 'reference',
    options: {
      include: ['data/errors.json'],
      records: 'errors',
      map: { id: 'code', title: 'title', content: 'body', url: '/errors/{code}' },
    },
  });
  writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`);
  npx('build --strict');
  for (const [query, expected] of [
    ['install', 'Install'],
    ['theme', 'Theming'],
    ['raw byte', 'Raw byte error'],
  ] as const) {
    // Matched terms are marked with ** in the output.
    if (!npx(`query "${query}"`).replaceAll('**', '').includes(expected))
      problems.push(`query "${query}" did not find "${expected}"`);
  }
  return problems;
}

function installProject(
  base: string,
  pkg: PublishedPackage,
  tarballs: ReadonlyMap<string, string>,
  manifests: ReadonlyMap<string, Manifest>,
  version: string,
): string[] {
  const project = join(base, `consumer-${pkg.dir}`);
  mkdirSync(project, { recursive: true });
  writeFileSync(
    join(project, 'package.json'),
    `${JSON.stringify({ name: `consumer-${pkg.dir}`, private: true, type: 'module' }, null, 2)}\n`,
  );
  const needed = closure(pkg.name, manifests).map((name) => quote(tarballs.get(name) ?? ''));
  const extras = ['@types/node'];
  if (pkg.dir === 'ui') extras.push('react', 'react-dom', '@types/react');
  const pins = extras.map((name) => `${name}@${CONSUMER_PINS[name as keyof typeof CONSUMER_PINS]}`);
  const before = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  sh(
    `npm install --no-audit --no-fund --ignore-scripts --before=${before} ${[...needed, ...pins].join(' ')}`,
    project,
  );

  const problems: string[] = [];
  const installed = readdirSync(join(project, 'node_modules', '@yoursearch'), {
    withFileTypes: true,
  })
    .map((entry) => `@yoursearch/${entry.name}`)
    .concat(existsSync(join(project, 'node_modules', 'yoursearch')) ? ['yoursearch'] : [])
    .sort();
  const expectedInstalled = closure(pkg.name, manifests);
  if (JSON.stringify(installed) !== JSON.stringify(expectedInstalled)) {
    problems.push(
      `${pkg.name}: installed ${installed.join(', ')}, expected ${expectedInstalled.join(', ')}`,
    );
  }

  writeFileSync(join(project, 'imports.mjs'), `${importCheck(pkg)}\n`);
  try {
    sh(`node imports.mjs`, project);
  } catch (error) {
    problems.push(
      `${pkg.name}: import check failed: ${String((error as { stderr?: string }).stderr ?? error)}`,
    );
  }

  const consumer = typeCheck(pkg);
  if (consumer !== undefined) {
    writeFileSync(join(project, 'consumer.ts'), `${consumer}\n`);
    const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');
    for (const resolution of ['nodenext', 'bundler'] as const) {
      const options = {
        compilerOptions: {
          strict: true,
          noEmit: true,
          skipLibCheck: false,
          target: 'ES2022',
          module: resolution === 'nodenext' ? 'NodeNext' : 'ESNext',
          moduleResolution: resolution === 'nodenext' ? 'NodeNext' : 'Bundler',
          lib: ['ES2022', 'DOM', 'DOM.Iterable'],
          types: ['node'],
          jsx: 'react-jsx',
        },
        files: ['consumer.ts'],
      };
      writeFileSync(
        join(project, `tsconfig.${resolution}.json`),
        `${JSON.stringify(options, null, 2)}\n`,
      );
      try {
        sh(`node ${quote(tsc)} -p tsconfig.${resolution}.json`, project);
      } catch (error) {
        const out = (error as { stdout?: string }).stdout ?? String(error);
        problems.push(`${pkg.name}: TypeScript (${resolution}) failed:\n${out}`);
      }
    }
  }

  if (pkg.dir === 'cli') {
    try {
      problems.push(...runCli(project, version).map((p) => `yoursearch: ${p}`));
    } catch (error) {
      const failure = error as { stdout?: string; stderr?: string };
      problems.push(
        `yoursearch: CLI run failed: ${failure.stdout ?? ''}${failure.stderr ?? String(error)}`,
      );
    }
  }
  return problems;
}

/** Keep checked tarballs in `out` with their digests. */
export function keepTarballs(from: string, out: string, version: string): ReleaseDigests {
  mkdirSync(out, { recursive: true });
  if (readdirSync(out).length > 0) throw new Error(`${out} is not empty`);
  const digests = digestTarballs(from, version);
  for (const { file } of digests.packages) copyFileSync(join(from, file), join(out, file));
  writeFileSync(join(out, 'integrity.json'), `${JSON.stringify(digests, null, 2)}\n`);
  writeFileSync(
    join(out, 'SHA256SUMS'),
    digests.packages.map(({ sha256, file }) => `${sha256}  ${file}\n`).join(''),
  );
  return digests;
}

/** The tarballs of an earlier run, after comparing them with their recorded digests. */
export function recordedTarballs(from: string, version: string): Map<string, string> {
  const recorded = process.env.RELEASE_DIGESTS;
  const digests = parseReleaseDigests(
    recorded === undefined || recorded === ''
      ? readFileSync(join(from, 'integrity.json'), 'utf8')
      : recorded,
  );
  const problems = digestProblems(from, digests);
  if (digests.version !== version) {
    problems.push(`the tarballs are version ${digests.version}, the sources ${version}`);
  }
  if (problems.length > 0) throw new Error(problems.join('\n'));
  return new Map(digests.packages.map(({ name, file }) => [name, join(from, file)]));
}

function pack(pkgDir: string, destination: string): string {
  const output = sh(`pnpm pack --pack-destination ${quote(destination)}`, pkgDir);
  return resolve(pkgDir, (output.trim().split(/\r?\n/).at(-1) ?? '').trim());
}

function main(): void {
  const contentsOnly = process.argv.includes('--contents-only');
  const cliOnly = process.argv.includes('--cli-only');
  const out = option('out');
  const from = option('from');
  const base = mkdtempSync(join(tmpdir(), 'ys-check-packages-'));
  const packs = join(base, 'tarballs');
  mkdirSync(packs);
  const problems: string[] = [];
  try {
    const versions = new Set(
      PUBLISHED.map(
        (p) =>
          (
            JSON.parse(
              readFileSync(join(root, 'packages', p.dir, 'package.json'), 'utf8'),
            ) as Manifest
          ).version,
      ),
    );
    if (versions.size !== 1)
      throw new Error(`package versions are not in lockstep: ${[...versions].join(', ')}`);
    const version = [...versions][0] ?? '';
    const reference = {
      license: readFileSync(join(root, 'LICENSE')),
      schema: readFileSync(
        join(root, 'packages', 'config', 'schema', 'yoursearch.config.schema.json'),
      ),
      banner: miniSearchBanner(),
      notices: readFileSync(join(root, 'packages', 'runtime-browser', 'THIRD_PARTY_NOTICES.md')),
    };
    const recorded = from === undefined ? undefined : recordedTarballs(resolve(from), version);
    const tarballs = new Map<string, string>();
    const manifests = new Map<string, Manifest>();
    for (const pkg of PUBLISHED) {
      const pkgDir = join(root, 'packages', pkg.dir);
      const tarball = recorded?.get(pkg.name) ?? pack(pkgDir, packs);
      tarballs.set(pkg.name, tarball);
      const entries = readTarball(readFileSync(tarball));
      const manifest = JSON.parse(
        entries.get('package.json')?.toString('utf8') ?? '{}',
      ) as Manifest;
      manifests.set(pkg.name, manifest);
      const expected = expectedFiles(pkg, pkgDir);
      const found = [
        ...manifestProblems(pkg, manifest, version, new Set(entries.keys())),
        ...contentProblems(pkg, expected, entries, reference),
      ];
      problems.push(...found);
      console.log(
        `${pkg.name}@${version}: ${String(entries.size)} files, ${found.length === 0 ? 'contents ok' : `${String(found.length)} problem(s)`}`,
      );
    }
    if (!contentsOnly && problems.length === 0) {
      for (const pkg of PUBLISHED.filter((p) => !cliOnly || p.dir === 'cli')) {
        const found = installProject(base, pkg, tarballs, manifests, version);
        problems.push(...found);
        console.log(
          `${pkg.name}: independent install of ${closure(pkg.name, manifests).join(', ')}: ${found.length === 0 ? 'ok' : 'FAILED'}`,
        );
      }
    }
    if (out !== undefined && problems.length === 0) {
      const { packages } = keepTarballs(
        recorded === undefined ? packs : resolve(from ?? ''),
        resolve(out),
        version,
      );
      for (const { file, sha256, integrity } of packages) {
        console.log(`${file}\n  sha256 ${sha256}\n  ${integrity}`);
      }
    }
  } finally {
    rmSync(base, { recursive: true, force: true, maxRetries: 5 });
  }
  if (problems.length > 0) {
    console.error(`check-packages: ${String(problems.length)} problem(s):`);
    for (const problem of problems) console.error(`  ${problem}`);
    process.exit(1);
  }
  console.log(
    contentsOnly
      ? 'check-packages: contents ok (installation skipped)'
      : cliOnly
        ? 'check-packages: contents ok, CLI installation ok'
        : 'check-packages: all seven packages ok',
  );
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}

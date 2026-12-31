/**
 * The seven published packages, how to read a tarball, and what a published manifest must say.
 *
 * Used when the packages are built (check-packages.ts) and by the pinned verifier before and
 * after the approval on npm. The verifier has no installed dependencies, so this file imports
 * only Node.js.
 */
import { gunzipSync } from 'node:zlib';

const REPOSITORY = 'git+https://github.com/Mahipkaushal/yoursearch.git';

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

/** The most that a tarball may unpack to. The packages are far smaller. */
const MAX_UNPACKED = 64 * 1024 * 1024;

/**
 * Entries of a gzipped tar archive (ustar, with pax extended headers), path -> bytes. A damaged
 * one is an error. The registry may send anything, and it must not keep this from ending.
 */
export function readTarball(gzipped: Uint8Array): Map<string, Buffer> {
  const data = gunzipSync(gzipped, { maxOutputLength: MAX_UNPACKED });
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
    const digits = /^ *([0-7]+) *$/.exec(text(offset + 124, 12))?.[1];
    if (digits === undefined) throw new Error('the tarball has an entry without a valid size');
    const size = Number.parseInt(digits, 8);
    const type = text(offset + 156, 1);
    const prefix = text(offset + 345, 155);
    const body = data.subarray(offset + 512, offset + 512 + size);
    offset += 512 + Math.ceil(size / 512) * 512;
    if (offset > data.length) throw new Error('the tarball ends within an entry');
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
  readonly scripts?: Record<string, string>;
  readonly exports?: Record<string, unknown>;
  readonly dependencies?: Record<string, string>;
  readonly peerDependencies?: Record<string, string>;
  readonly peerDependenciesMeta?: Record<string, { readonly optional?: boolean }>;
  readonly devDependencies?: Record<string, string>;
  readonly optionalDependencies?: Record<string, string>;
}

export const INTERNAL: ReadonlySet<string> = new Set(PUBLISHED.map((p) => p.name));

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
  for (const script of ['preinstall', 'install', 'postinstall']) {
    if (manifest.scripts?.[script] !== undefined) add(`runs a script on installation (${script})`);
  }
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

/** Problems with the manifest inside one release tarball. */
export function tarballProblems(name: string, version: string, tarball: Uint8Array): string[] {
  const pkg = PUBLISHED.find((item) => item.name === name);
  if (pkg === undefined) return [`${name} is not a published package`];
  const entries = readTarball(tarball);
  const manifest = JSON.parse(entries.get('package.json')?.toString('utf8') ?? '{}') as Manifest;
  return manifestProblems(pkg, manifest, version, new Set(entries.keys())).map((problem) =>
    problem.replace(`${name}: `, ''),
  );
}

/**
 * The fields that npm, pnpm, or Yarn read from the registry's manifest, before they have the
 * tarball, to decide what to install and whether to install it at all.
 */
const INSTALL_FIELDS = [
  'dependencies',
  'optionalDependencies',
  'peerDependencies',
  'peerDependenciesMeta',
  'dependenciesMeta',
  'acceptDependencies',
  'bundleDependencies',
  'bin',
  'directories',
  'engines',
  'os',
  'cpu',
  'libc',
  'scripts',
] as const;

/** The value with sorted keys. A field that is missing and an empty one mean the same. */
function comparable(field: string, manifest: Record<string, unknown>): string {
  let value = manifest[field] ?? {};
  // Two spellings of one field. npm reads the first, and other clients also the second.
  if (field === 'bundleDependencies') {
    value = [manifest.bundleDependencies, manifest.bundledDependencies]
      .flat()
      .filter((item) => item !== undefined && item !== null && item !== false);
    value = [...new Set(value as unknown[])].sort();
  }
  if (typeof value !== 'object') return JSON.stringify(value);
  const entries = Object.entries(value)
    // npm removes a leading "./" from the paths in `bin`.
    .map(([key, item]: [string, unknown]) =>
      field === 'bin' && typeof item === 'string' ? [key, item.replace(/^\.\//, '')] : [key, item],
    )
    .sort(([a], [b]) => (String(a) < String(b) ? -1 : 1));
  return JSON.stringify(entries);
}

/**
 * Differences between the manifest that the registry serves for a version and the one in its
 * tarball. The publisher sends both, and clients choose what to install by the registry's, so
 * the right bytes alone do not make a correct publication.
 */
export function registryManifestProblems(served: unknown, tarball: Uint8Array): string[] {
  const files = readTarball(tarball);
  const text = files.get('package.json')?.toString('utf8') ?? '{}';
  const packed = JSON.parse(text) as Record<string, unknown>;
  const registry = (served ?? {}) as Record<string, unknown>;
  const problems = [
    ...['name', 'version'].filter((field) => registry[field] !== packed[field]),
    ...INSTALL_FIELDS.filter((field) => comparable(field, registry) !== comparable(field, packed)),
  ].map((field) => `the registry serves another "${field}" than the tarball holds`);
  // The registry adds these two itself.
  if (registry.hasInstallScript === true) problems.push('the registry announces an install script');
  if (Boolean(registry._hasShrinkwrap) && !files.has('npm-shrinkwrap.json')) {
    problems.push('the registry announces a shrinkwrap file that the tarball does not hold');
  }
  return problems;
}

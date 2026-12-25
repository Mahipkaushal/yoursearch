/**
 * Writes the version modules from the package manifests (M5 S2; TECHNICAL_DECISIONS TD-19,
 * TD-31). Run by `pnpm build` before tsc and esbuild, and after any version change (the
 * Changesets version step edits only package.json):
 *
 * - packages/runtime-browser/src/runtime-version.ts: `RUNTIME` (TD-28, S7). The client
 *   compiled by tsc (for bundler users), the standalone client, and the Worker bundle all
 *   carry the same value, so a Worker from another release fails the version handshake
 *   (fallback `'mismatch'`).
 * - packages/indexing/src/version.ts: `VERSION`, recorded as `generator.version` in manifests
 *   and part of `buildId`.
 * - packages/adapters/src/version.ts: `VERSION` of the built-in adapters, recorded in the
 *   manifest.
 *
 * The generated files are committed: a fresh checkout typechecks and tests without a build,
 * and tests fail if one no longer matches its package.json. A file is rewritten only when
 * its content changes.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkgDir = join(root, 'packages', 'runtime-browser');

interface PackageIdentity {
  readonly name: string;
  readonly version: string;
}

/** Name and version from the manifest in `directory`, refusing anything that needs escaping. */
export function packageIdentity(directory: string): PackageIdentity {
  const pkg = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8')) as {
    name?: unknown;
    version?: unknown;
  };
  if (typeof pkg.name !== 'string' || typeof pkg.version !== 'string') {
    throw new Error(`${join(directory, 'package.json')} needs a string name and version`);
  }
  // Package names and semver versions never need escaping; refuse anything else.
  if (!/^[@a-z0-9/._+-]+$/i.test(`${pkg.name}@${pkg.version}`)) {
    throw new Error(`unexpected package identity ${pkg.name}@${pkg.version}`);
  }
  return { name: pkg.name, version: pkg.version };
}

/** The `RUNTIME` value for the package metadata in `directory`. */
export function runtimeId(directory: string = pkgDir): string {
  const { name, version } = packageIdentity(directory);
  return `${name}@${version}`;
}

const HEADER = [
  '// Generated from package.json by scripts/generate-versions.ts during `pnpm build`.',
  '// Do not edit by hand.',
  '',
];

/** The generated runtime-version module's exact content. */
export function runtimeVersionSource(id: string): string {
  return [
    ...HEADER,
    '/** The runtime build reported in the Worker `hello` and checked by the client. */',
    `export const RUNTIME = '${id}';`,
    '',
  ].join('\n');
}

/** A generated `VERSION` module's exact content. */
export function versionSource(version: string, doc: string): string {
  return [...HEADER, `/** ${doc} */`, `export const VERSION = '${version}';`, ''].join('\n');
}

export const RUNTIME_VERSION_FILE = join(pkgDir, 'src', 'runtime-version.ts');

/** Every generated module: its path and its expected content from the current manifests. */
export function versionModules(): ReadonlyArray<{
  readonly file: string;
  readonly source: string;
}> {
  const indexing = join(root, 'packages', 'indexing');
  const adapters = join(root, 'packages', 'adapters');
  return [
    { file: RUNTIME_VERSION_FILE, source: runtimeVersionSource(runtimeId()) },
    {
      file: join(indexing, 'src', 'version.ts'),
      source: versionSource(
        packageIdentity(indexing).version,
        'YourSearch version recorded as `generator.version` in manifests (part of `buildId`).',
      ),
    },
    {
      file: join(adapters, 'src', 'version.ts'),
      source: versionSource(
        packageIdentity(adapters).version,
        'Version of the built-in adapters, recorded in the manifest.',
      ),
    },
  ];
}

function main(): void {
  for (const { file, source } of versionModules()) {
    const current = existsSync(file) ? readFileSync(file, 'utf8') : undefined;
    if (current !== source) writeFileSync(file, source);
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}

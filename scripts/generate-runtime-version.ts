/**
 * Writes packages/runtime-browser/src/runtime-version.ts from the package metadata (TD-28,
 * S7). Run by `pnpm build` before tsc and esbuild, so the client compiled by tsc (for
 * bundler users), the standalone client, and the Worker bundle all carry the same `RUNTIME`
 * value, and a Worker from another release fails the version handshake (fallback
 * `'mismatch'`).
 *
 * The generated file is committed: a fresh checkout typechecks and tests without a build,
 * and a test fails if it no longer matches package.json. The file is rewritten only when
 * its content changes.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkgDir = join(root, 'packages', 'runtime-browser');

/** The `RUNTIME` value for the package metadata in `pkgDir`. */
export function runtimeId(directory: string = pkgDir): string {
  const pkg = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8')) as {
    name?: unknown;
    version?: unknown;
  };
  if (typeof pkg.name !== 'string' || typeof pkg.version !== 'string') {
    throw new Error('packages/runtime-browser/package.json needs a string name and version');
  }
  const id = `${pkg.name}@${pkg.version}`;
  // Package names and semver versions never need escaping; refuse anything else.
  if (!/^[@a-z0-9/._+-]+$/i.test(id)) throw new Error(`unexpected runtime id ${id}`);
  return id;
}

/** The generated module's exact content. */
export function runtimeVersionSource(id: string): string {
  return [
    '// Generated from package.json by scripts/generate-runtime-version.ts during `pnpm build`.',
    '// Do not edit by hand.',
    '',
    '/** The runtime build reported in the Worker `hello` and checked by the client. */',
    `export const RUNTIME = '${id}';`,
    '',
  ].join('\n');
}

export const RUNTIME_VERSION_FILE = join(pkgDir, 'src', 'runtime-version.ts');

function main(): void {
  const source = runtimeVersionSource(runtimeId());
  const current = existsSync(RUNTIME_VERSION_FILE)
    ? readFileSync(RUNTIME_VERSION_FILE, 'utf8')
    : undefined;
  if (current !== source) writeFileSync(RUNTIME_VERSION_FILE, source);
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}

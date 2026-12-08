/**
 * Dependency-boundary checks (docs/ARCHITECTURE.md section 3.1). Run: node scripts/check-deps.ts
 *
 * 1. @yoursearch/core depends only on minisearch.
 * 2. Only @yoursearch/ui may use React, and only as a peer dependency.
 * 3. @yoursearch/indexing never depends on @yoursearch/adapters.
 * 4. No dependency cycles between workspace packages.
 * 5. Source files import only declared dependencies, Node built-ins (where allowed),
 *    or relative files inside their own package; @yoursearch/* imports must use
 *    exported subpaths.
 * 6. core and runtime-browser import no Node built-ins.
 *
 * Rule 5 also covers examples/*: examples may use only the exported (public) API of
 * workspace packages.
 */
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

interface Manifest {
  name: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  exports?: Record<string, unknown> | string;
}

interface WorkspacePackage {
  readonly dir: string;
  readonly manifest: Manifest;
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const problems: string[] = [];
const report = (message: string): void => {
  problems.push(message);
};

function readJson(path: string): Manifest {
  return JSON.parse(readFileSync(path, 'utf8')) as Manifest;
}

function workspacePackages(): WorkspacePackage[] {
  const dirs = readdirSync(join(root, 'packages'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(root, 'packages', entry.name));
  dirs.push(join(root, 'benchmarks'));
  const examples = join(root, 'examples');
  if (existsSync(examples)) {
    for (const entry of readdirSync(examples, { withFileTypes: true })) {
      if (entry.isDirectory()) dirs.push(join(examples, entry.name));
    }
  }
  return dirs
    .filter((dir) => existsSync(join(dir, 'package.json')))
    .map((dir) => ({ dir, manifest: readJson(join(dir, 'package.json')) }));
}

const packages = workspacePackages();
const byName = new Map(packages.map((p) => [p.manifest.name, p]));
const NODE_BUILTINS = new Set(builtinModules.flatMap((m) => [m, `node:${m}`]));
const NO_NODE = new Set(['@yoursearch/core', '@yoursearch/runtime-browser']);

// Rules 1-3: declared dependencies.
for (const { manifest } of packages) {
  const runtime = { ...manifest.dependencies, ...manifest.peerDependencies };
  if (manifest.name === '@yoursearch/core') {
    const extra = Object.keys(runtime).filter((dep) => dep !== 'minisearch');
    if (extra.length > 0)
      report(`@yoursearch/core may only depend on minisearch (found: ${extra.join(', ')})`);
  }
  for (const react of ['react', 'react-dom']) {
    if (
      manifest.name !== '@yoursearch/ui' &&
      (react in (manifest.dependencies ?? {}) || react in (manifest.peerDependencies ?? {}))
    ) {
      report(`${manifest.name} must not depend on ${react}; only @yoursearch/ui may`);
    }
    if (manifest.name === '@yoursearch/ui' && react in (manifest.dependencies ?? {})) {
      report(`@yoursearch/ui must declare ${react} as a peerDependency, not a dependency`);
    }
  }
  if (manifest.name === '@yoursearch/indexing' && '@yoursearch/adapters' in runtime) {
    report('@yoursearch/indexing must not depend on @yoursearch/adapters (adapters are injected)');
  }
}

// Rule 4: no cycles among workspace runtime dependencies.
const visiting = new Set<string>();
const visited = new Set<string>();
function visit(name: string, path: string[]): void {
  if (visited.has(name)) return;
  if (visiting.has(name)) {
    report(`dependency cycle: ${[...path, name].join(' -> ')}`);
    return;
  }
  visiting.add(name);
  const manifest = byName.get(name)?.manifest;
  for (const dep of Object.keys({ ...manifest?.dependencies, ...manifest?.peerDependencies })) {
    if (byName.has(dep)) visit(dep, [...path, name]);
  }
  visiting.delete(name);
  visited.add(name);
}
for (const name of byName.keys()) visit(name, []);

// Rules 5-6: imports in source files.
const IMPORT_PATTERN =
  /(?:^|[\s;])(?:import|export)\s(?:[^'";]*?\sfrom\s)?\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;

function sourceFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter(
      (entry) =>
        entry.isFile() && /\.(ts|tsx|mts)$/.test(entry.name) && !entry.name.endsWith('.d.ts'),
    )
    .map((entry) => join(entry.parentPath, entry.name));
}

function exportedSubpaths(manifest: Manifest): Set<string> {
  if (typeof manifest.exports === 'string' || manifest.exports === undefined) return new Set(['.']);
  return new Set(Object.keys(manifest.exports));
}

const checkedForImports = packages.filter(
  (p) => p.dir.includes(`${sep}packages${sep}`) || p.dir.includes(`${sep}examples${sep}`),
);
for (const { dir, manifest } of checkedForImports) {
  const declared = new Set(Object.keys({ ...manifest.dependencies, ...manifest.peerDependencies }));
  for (const file of sourceFiles(join(dir, 'src'))) {
    const text = readFileSync(file, 'utf8');
    const where = relative(root, file);
    for (const match of text.matchAll(IMPORT_PATTERN)) {
      const specifier = match[1] ?? match[2];
      if (specifier === undefined) continue;
      if (specifier.startsWith('.')) {
        const target = resolve(dirname(file), specifier);
        if (!target.startsWith(dir + sep))
          report(`${where}: relative import escapes the package: ${specifier}`);
        continue;
      }
      if (NODE_BUILTINS.has(specifier)) {
        if (NO_NODE.has(manifest.name))
          report(`${where}: ${manifest.name} must not import Node built-in ${specifier}`);
        continue;
      }
      const parts = specifier.split('/');
      const packageName = specifier.startsWith('@')
        ? parts.slice(0, 2).join('/')
        : (parts[0] ?? specifier);
      const subpath = specifier.startsWith('@')
        ? parts.slice(2).join('/')
        : parts.slice(1).join('/');
      if (packageName === manifest.name)
        report(`${where}: imports its own package by name: ${specifier}`);
      else if (!declared.has(packageName))
        report(`${where}: imports undeclared dependency ${packageName}`);
      const target = byName.get(packageName);
      if (
        target !== undefined &&
        !exportedSubpaths(target.manifest).has(subpath === '' ? '.' : `./${subpath}`)
      ) {
        report(`${where}: ${specifier} is not an exported subpath of ${packageName}`);
      }
    }
  }
}

if (problems.length > 0) {
  console.error(`Dependency-boundary check failed (${problems.length}):`);
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
console.log(`Dependency-boundary check passed (${packages.length} workspace packages).`);

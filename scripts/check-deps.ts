/**
 * Dependency-boundary checks (docs/ARCHITECTURE.md section 3.1). Run: node scripts/check-deps.ts
 *
 * 1. @yoursearch/core depends only on minisearch.
 * 2. Among published packages, only @yoursearch/ui may use React, and only as a peer
 *    dependency. Private examples (examples/*, `"private": true`) may depend on React as
 *    applications (TECHNICAL_DECISIONS TD-29, M4-D17).
 * 3. @yoursearch/indexing never depends on @yoursearch/adapters.
 * 4. No dependency cycles between workspace packages.
 * 5. Source files import only declared dependencies, Node built-ins (where allowed),
 *    or relative files inside their own package; @yoursearch/* imports must use
 *    exported subpaths.
 * 6. core, runtime-browser, ui, and the browser examples (examples/basic/src,
 *    examples/documentation/src) import no Node built-ins.
 * 7. Workspace packages depend only on the workspace packages ARCHITECTURE section 3.1
 *    allows (the target graph; the CLI may also use core directly for its types).
 * 8. Build-time packages (config, indexing, adapters, cli) declare engines.node ">=22.18"
 *    (TECHNICAL_DECISIONS TD-01).
 * 9. @yoursearch/ui imports other workspace packages with `import type` only: it uses core
 *    and the browser runtime for their types, so its built JavaScript imports neither
 *    (TECHNICAL_DECISIONS TD-29, M4-D3).
 *
 * Rule 5 also covers examples/*: examples may use only the exported (public) API of
 * workspace packages. Rule 7 also limits examples/basic to the browser runtime and core at
 * run time, and examples/documentation to the browser runtime and ui (the CLI that builds
 * their indexes is a dev dependency).
 */
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

interface Manifest {
  name: string;
  private?: boolean;
  engines?: Record<string, string>;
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
const NO_NODE = new Set([
  '@yoursearch/core',
  '@yoursearch/runtime-browser',
  '@yoursearch/ui',
  '@yoursearch/example-basic',
  '@yoursearch/example-documentation',
]);

// Rules 1-3: declared dependencies.
for (const { dir, manifest } of packages) {
  const privateExample =
    manifest.private === true && relative(root, dir).split(sep)[0] === 'examples';
  const runtime = { ...manifest.dependencies, ...manifest.peerDependencies };
  if (manifest.name === '@yoursearch/core') {
    const extra = Object.keys(runtime).filter((dep) => dep !== 'minisearch');
    if (extra.length > 0)
      report(`@yoursearch/core may only depend on minisearch (found: ${extra.join(', ')})`);
  }
  for (const react of ['react', 'react-dom']) {
    if (
      manifest.name !== '@yoursearch/ui' &&
      !privateExample &&
      (react in (manifest.dependencies ?? {}) || react in (manifest.peerDependencies ?? {}))
    ) {
      report(
        `${manifest.name} must not depend on ${react}; only @yoursearch/ui and private examples may`,
      );
    }
    if (manifest.name === '@yoursearch/ui' && react in (manifest.dependencies ?? {})) {
      report(`@yoursearch/ui must declare ${react} as a peerDependency, not a dependency`);
    }
  }
  if (manifest.name === '@yoursearch/indexing' && '@yoursearch/adapters' in runtime) {
    report('@yoursearch/indexing must not depend on @yoursearch/adapters (adapters are injected)');
  }
}

// Rules 7-8: the workspace dependency graph and Node engine constraints.
const ALLOWED_WORKSPACE_DEPS: Record<string, readonly string[]> = {
  '@yoursearch/core': [],
  '@yoursearch/runtime-browser': ['@yoursearch/core'],
  // TD-29 M4-D3: core is a dependency and the runtime a peer, both for types only (rule 9).
  '@yoursearch/ui': ['@yoursearch/core', '@yoursearch/runtime-browser'],
  '@yoursearch/example-basic': ['@yoursearch/core', '@yoursearch/runtime-browser'],
  // M4 planning review section 10.6: the documentation site uses the runtime and ui.
  '@yoursearch/example-documentation': ['@yoursearch/runtime-browser', '@yoursearch/ui'],
  '@yoursearch/config': ['@yoursearch/core'],
  '@yoursearch/adapters': ['@yoursearch/core'],
  '@yoursearch/indexing': ['@yoursearch/core', '@yoursearch/config'],
  yoursearch: [
    '@yoursearch/core',
    '@yoursearch/config',
    '@yoursearch/indexing',
    '@yoursearch/adapters',
  ],
};
const BUILD_TIME = new Set([
  '@yoursearch/config',
  '@yoursearch/indexing',
  '@yoursearch/adapters',
  'yoursearch',
]);
for (const { manifest } of packages) {
  const allowed = ALLOWED_WORKSPACE_DEPS[manifest.name];
  if (allowed !== undefined) {
    const runtime = Object.keys({ ...manifest.dependencies, ...manifest.peerDependencies });
    for (const dep of runtime.filter((d) => byName.has(d) && !allowed.includes(d))) {
      report(`${manifest.name} must not depend on ${dep} (ARCHITECTURE section 3.1)`);
    }
  }
  if (BUILD_TIME.has(manifest.name) && manifest.engines?.node !== '>=22.18') {
    report(`${manifest.name} must declare engines.node ">=22.18" (TD-01)`);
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
      // Rule 9: @yoursearch/ui imports workspace packages for their types only.
      if (
        manifest.name === '@yoursearch/ui' &&
        packageName !== manifest.name &&
        byName.has(packageName) &&
        !/^[\s;]*(?:import|export)\s+type\s/.test(match[0])
      ) {
        report(`${where}: @yoursearch/ui must import ${packageName} with import type (TD-29)`);
      }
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

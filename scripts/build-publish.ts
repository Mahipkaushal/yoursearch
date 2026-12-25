/**
 * The publishing build (M5 S2; TECHNICAL_DECISIONS TD-31 D-4 option (b), TD-01): the seven
 * packages built exactly as their tarballs ship them. Run: `pnpm build:publish`.
 *
 * 1. Deletes every published package's `dist` directory. `tsc -b --clean` would remove only
 *    the outputs of the current sources, so the output of a removed or renamed module could
 *    survive and be packed; deleting the directory cannot leave anything stale.
 * 2. Regenerates the version modules from the manifests (scripts/generate-versions.ts).
 * 3. Compiles with `tsc -b` without source maps or declaration maps: the tarballs do not ship
 *    `src`, so maps would point to files consumers do not have. No `sourceMappingURL`
 *    comment is emitted either.
 * 4. Builds the runtime bundles and the UI stylesheets, with the bundle budgets enforced
 *    (`--check`), so the published bundles are the measured ones.
 *
 * The development build keeps its maps (`go to definition` across the workspace packages goes
 * through `dist/*.d.ts` and their declaration maps). Run `pnpm build` after this script to
 * restore them: tsc records the changed options and emits everything again.
 */
import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** The folders of the seven published packages (TD-31). */
export const PUBLISHED_DIRS = [
  'core',
  'runtime-browser',
  'ui',
  'config',
  'adapters',
  'indexing',
  'cli',
] as const;

function run(script: string, args: readonly string[] = []): void {
  execFileSync(process.execPath, [script, ...args], { cwd: root, stdio: 'inherit' });
}

function main(): void {
  for (const dir of PUBLISHED_DIRS) {
    rmSync(join(root, 'packages', dir, 'dist'), { recursive: true, force: true });
  }
  run(join(root, 'scripts', 'generate-versions.ts'));
  const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');
  run(tsc, ['-b', 'tsconfig.build.json', '--sourceMap', 'false', '--declarationMap', 'false']);
  run(join(root, 'scripts', 'build-runtime-browser.ts'), ['--check']);
  run(join(root, 'scripts', 'build-ui.ts'), ['--check']);
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}

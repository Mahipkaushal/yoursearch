/**
 * Build examples/documentation once per Playwright run (scripts/build.ts: the prepared
 * content, the CLI index, the page data, `vite build`, and the route shells). Needs the
 * workspace built first; `pnpm test:e2e` does that.
 */
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export default function globalSetup(): void {
  const built = spawnSync(process.execPath, [join(root, 'scripts', 'build.ts')], {
    cwd: root,
    encoding: 'utf8',
  });
  if (built.status !== 0) {
    throw new Error(`building examples/documentation failed:\n${built.stdout}\n${built.stderr}`);
  }
}

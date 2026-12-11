/**
 * Playwright global setup: build the fixture artifacts with the workspace CLI (planning
 * review step S8), once per run. It copies fixtures/project-mixed to a temporary directory,
 * lowers its document-store chunk target so hydration spans several chunks, and runs
 * `yoursearch build` there. The tests read the artifact directory from
 * `YOURSEARCH_E2E_ARTIFACTS`. The returned function removes the copy.
 *
 * Needs `pnpm build` first (the CLI and the runtime-browser bundles); `pnpm test:e2e` does
 * both.
 */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const project = join(root, 'fixtures', 'project-mixed');
const cli = join(root, 'packages', 'cli', 'dist', 'bin.js');
const standalone = join(root, 'packages', 'runtime-browser', 'dist', 'standalone', 'client.js');

/** Small enough that the 10 fixture documents land in several chunks. */
const CHUNK_TARGET_BYTES = 1024;

export default function globalSetup(): () => void {
  for (const required of [cli, standalone]) {
    if (!existsSync(required)) {
      throw new Error(`${required} is missing: run \`pnpm build\` first (or \`pnpm test:e2e\`).`);
    }
  }
  const dir = mkdtempSync(join(tmpdir(), 'yoursearch-e2e-'));
  cpSync(project, dir, {
    recursive: true,
    // Output of an earlier in-place build is not part of the fixture.
    filter: (source) => !['public', '.yoursearch'].includes(basename(source)),
  });
  const configFile = join(dir, 'yoursearch.config.json');
  const config = JSON.parse(readFileSync(configFile, 'utf8')) as Record<string, unknown>;
  writeFileSync(
    configFile,
    JSON.stringify({ ...config, docStore: { chunkTargetBytes: CHUNK_TARGET_BYTES } }),
  );
  const built = spawnSync(process.execPath, [cli, 'build'], { cwd: dir, encoding: 'utf8' });
  if (built.status !== 0) {
    rmSync(dir, { recursive: true, force: true });
    throw new Error(`yoursearch build failed:\n${built.stdout}\n${built.stderr}`);
  }
  process.env.YOURSEARCH_E2E_ARTIFACTS = join(dir, 'public', 'search');
  return () => {
    rmSync(dir, { recursive: true, force: true });
  };
}

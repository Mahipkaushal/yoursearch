/**
 * Build examples/basic into dist/, a folder any static server can serve:
 *
 *   dist/index.html, style.css, favicon.svg   copied from static/
 *   dist/search/                              the index, built by the `yoursearch` CLI
 *   dist/app/main.js, highlight.js            src/ compiled by `tsc` (no bundler)
 *   dist/app/runtime/                         the standalone runtime of @yoursearch/runtime-browser
 *
 * Needs the workspace packages built first (`pnpm build` at the repository root). In a
 * project outside this repository the same steps are `yoursearch build`, `tsc`, and copying
 * `node_modules/@yoursearch/runtime-browser/dist/standalone/`.
 */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist');
const require = createRequire(import.meta.url);

const packageDir = (name: string): string => dirname(require.resolve(`${name}/package.json`));
const cli = join(packageDir('yoursearch'), 'dist', 'bin.js');
const runtime = join(packageDir('@yoursearch/runtime-browser'), 'dist', 'standalone');
const tsc = require.resolve('typescript/bin/tsc');

for (const required of [cli, join(runtime, 'client.js')]) {
  if (!existsSync(required)) {
    throw new Error(`${required} is missing: run \`pnpm build\` at the repository root first.`);
  }
}

function run(what: string, args: readonly string[]): void {
  const result = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(`${what} failed:\n${result.stdout}\n${result.stderr}`);
  }
}

rmSync(out, { recursive: true, force: true });
run('yoursearch build', [cli, 'build']);
run('tsc', [tsc, '-p', 'tsconfig.build.json']);
cpSync(join(root, 'static'), out, { recursive: true });
cpSync(runtime, join(out, 'app', 'runtime'), { recursive: true });
console.log(`examples/basic built into ${out}`);

import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { builtinAdapters } from '@yoursearch/adapters';
import {
  loadConfig,
  resolveConfig,
  type LoadedConfig,
  type ResolvedConfig,
} from '@yoursearch/config';

import { createAdapterRegistry } from '../src/index.ts';

export const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const MIXED = join(REPO_ROOT, 'fixtures', 'project-mixed');
export const registry = createAdapterRegistry(builtinAdapters);

const created: string[] = [];

/** A fresh temporary directory, removed by `cleanup()`. */
export function tempDir(prefix = 'ys-indexing-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  created.push(dir);
  return dir;
}

export function cleanup(): void {
  for (const dir of created.splice(0)) {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

/** Copy a fixture project into a fresh temporary directory, without build output. */
export function copyProject(from = MIXED): string {
  const dir = tempDir();
  cpSync(from, dir, {
    recursive: true,
    filter: (src) => !/[\\/](public|\.yoursearch)([\\/]|$)/.test(src.slice(from.length)),
  });
  return dir;
}

export function load(root: string): Promise<LoadedConfig> {
  return loadConfig({ cwd: root });
}

/** A resolved config for an ad-hoc project. */
export function configFor(root: string, raw: Record<string, unknown>): ResolvedConfig {
  return resolveConfig(raw, { projectRoot: root });
}

export function writeFiles(root: string, files: Record<string, string | Uint8Array>): void {
  for (const [name, content] of Object.entries(files)) {
    const path = join(root, ...name.split('/'));
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
}

/** Name -> base64 bytes of every file in a directory (non-recursive), sorted by name. */
export function snapshotDir(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of readdirSync(dir).sort()) {
    out[name] = readFileSync(join(dir, name)).toString('base64');
  }
  return out;
}

export function mtimes(dir: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const name of readdirSync(dir).sort()) out[name] = statSync(join(dir, name)).mtimeMs;
  return out;
}

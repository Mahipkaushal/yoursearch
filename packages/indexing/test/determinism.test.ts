/**
 * Reproducibility contract (ARCHITECTURE section 6.3, TD-21). The cross-OS half of the
 * matrix runs in CI: scripts/determinism-report.ts records the fixture project's buildId and
 * file hashes on every OS, and scripts/compare-determinism.ts asserts they are equal.
 */
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { ContentAdapter, DocumentDraft } from '@yoursearch/core';
import { builtinAdapters } from '@yoursearch/adapters';
import { afterEach, describe, expect, it } from 'vitest';

import { build, createAdapterRegistry, validate } from '../src/index.ts';
import { cleanup, copyProject, load, mtimes, registry, snapshotDir } from './helpers.ts';

afterEach(cleanup);

async function buildProject(root: string) {
  const result = await build({ config: await load(root), adapters: registry });
  expect(result.ok, JSON.stringify(result.report.diagnostics)).toBe(true);
  return { result, files: snapshotDir(join(root, 'public', 'search')) };
}

function textFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...textFiles(path));
    else if (/\.(md|mdx|json)$/.test(entry.name)) out.push(path);
  }
  return out;
}

describe('determinism', () => {
  it('produces byte-identical artifacts and buildId from separate checkouts', async () => {
    const a = await buildProject(copyProject());
    const b = await buildProject(copyProject());
    expect(b.result.buildId).toBe(a.result.buildId);
    expect(b.files).toEqual(a.files);
    expect(b.result.report.identity?.inputFingerprint).toBe(
      a.result.report.identity?.inputFingerprint,
    );
  });

  it('rewrites no artifact on an identical rebuild', async () => {
    const root = copyProject();
    const first = await buildProject(root);
    const out = join(root, 'public', 'search');
    const before = mtimes(out);
    await new Promise((resolve) => setTimeout(resolve, 50));
    const second = await buildProject(root);
    expect(second.result.status).toBe('unchanged');
    expect(second.result.files?.written).toEqual([]);
    expect(second.files).toEqual(first.files);
    expect(mtimes(out)).toEqual(before);
  });

  it('ignores line endings: a CRLF checkout builds the same artifacts', async () => {
    const lf = await buildProject(copyProject());
    const root = copyProject();
    for (const file of textFiles(root)) {
      writeFileSync(file, readFileSync(file, 'utf8').replace(/\r?\n/g, '\r\n'));
    }
    const crlf = await buildProject(root);
    expect(crlf.result.buildId).toBe(lf.result.buildId);
    expect(crlf.files).toEqual(lf.files);
  });

  it('normalizes NFD file names to NFC (as macOS may return them)', async () => {
    const nfc = await buildProject(copyProject());
    const root = copyProject();
    const dir = join(root, 'content', 'docs', 'reference');
    const name = `caf${String.fromCharCode(0xe9)}-api.mdx`;
    renameSync(join(dir, name), join(dir, name.normalize('NFD')));
    const nfd = await buildProject(root);
    expect(nfd.result.buildId).toBe(nfc.result.buildId);
    expect(nfd.files).toEqual(nfc.files);
  });

  it('does not depend on time zone or locale', async () => {
    const root = copyProject();
    const reference = (await validate({ config: await load(root), adapters: registry })).buildId;
    const child = join(import.meta.dirname, 'fixtures', 'print-build-id.ts');
    for (const env of [
      { TZ: 'Pacific/Kiritimati', LANG: 'tr_TR.UTF-8', LC_ALL: 'tr_TR.UTF-8' },
      { TZ: 'America/St_Johns', LANG: 'de_DE.UTF-8', LC_ALL: 'de_DE.UTF-8' },
    ]) {
      const output = execFileSync(process.execPath, [child, root], {
        env: { ...process.env, ...env },
        encoding: 'utf8',
      });
      expect(output.trim()).toBe(reference);
    }
  });

  it('is independent of adapter timing over 20 builds with random delays', async () => {
    const root = copyProject();
    const config = await load(root);
    const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    const jittery = builtinAdapters.map((adapter): ContentAdapter => ({
      ...adapter,
      async *load(context): AsyncIterable<DocumentDraft> {
        for await (const draft of adapter.load(context)) {
          await sleep(Math.random() * 4);
          yield draft;
        }
      },
    }));
    const adapters = createAdapterRegistry(jittery);
    const runs = await Promise.all(
      Array.from({ length: 20 }, () => validate({ config, adapters })),
    );
    const ids = new Set(runs.map((r) => r.buildId));
    const diagnostics = new Set(runs.map((r) => JSON.stringify(r.report.diagnostics)));
    expect(ids.size).toBe(1);
    expect(diagnostics.size).toBe(1);
  });
});

describe('build identity (TD-21)', () => {
  async function identity(root: string, patch: Record<string, unknown>) {
    const path = join(root, 'yoursearch.config.json');
    const raw = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
    writeFileSync(path, JSON.stringify({ ...raw, ...patch }));
    const result = await validate({ config: await load(root), adapters: registry });
    return { buildId: result.buildId, fingerprint: result.report.identity?.inputFingerprint };
  }

  it('changes buildId with an output-affecting setting, not with a non-output one', async () => {
    const root = copyProject();
    const base = await identity(root, {});
    const store = await identity(root, { store: { metadata: ['category'], content: 'none' } });
    expect(store.buildId).not.toBe(base.buildId);
    expect(store.fingerprint).not.toBe(base.fingerprint);
    // Budgets affect what is allowed, not what is written.
    const budgets = await identity(root, {
      store: { metadata: ['category'] },
      budgets: { warnIndexRawBytes: 123456 },
    });
    expect(budgets.buildId).toBe(base.buildId);
    expect(budgets.fingerprint).not.toBe(base.fingerprint);
  });

  it('records the inputs behind the fingerprint, without absolute paths', async () => {
    const root = copyProject();
    const result = await validate({ config: await load(root), adapters: registry });
    const inputs = result.report.identity?.inputs;
    expect(inputs?.nodeVersion).toBe(process.version);
    expect(inputs?.adapters.map((a) => a.name)).toEqual(['mdx', 'markdown', 'json']);
    expect(inputs?.sources.map((s) => s.path)).toContain('content/docs/reference/café-api.mdx');
    expect(JSON.stringify(inputs)).not.toContain(root);
    // Every source file read is listed with its hash.
    const sourceCount = textFiles(join(root, 'content')).length + 1;
    expect(inputs?.sources).toHaveLength(sourceCount);
    expect(statSync(root).isDirectory()).toBe(true);
  });
});

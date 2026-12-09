/**
 * Atomic artifact publication (ARCHITECTURE section 6.6, TD-22): the scenario table, run on
 * Linux, macOS, and Windows in CI. Platform-specific scenarios skip elsewhere.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { runBuild } from '../src/build.ts';
import { openIndexFromDirectory } from '../src/index.ts';
import type { PublishHooks } from '../src/io/publish.ts';
import { selfCheck } from '../src/self-check.ts';
import { cleanup, copyProject, load, registry, snapshotDir } from './helpers.ts';

const children: ChildProcess[] = [];
afterEach(() => {
  for (const child of children.splice(0)) child.kill('SIGKILL');
  cleanup();
});

const FIXTURES = join(import.meta.dirname, 'fixtures');
const outOf = (root: string): string => join(root, 'public', 'search');

async function buildWith(root: string, hooks?: PublishHooks) {
  return runBuild({ config: await load(root), adapters: registry }, 'build', hooks);
}

/** Change one content file so the next build produces a new generation. */
let generation = 0;
function edit(root: string): void {
  generation++;
  writeFileSync(
    join(root, 'content', 'docs', 'index.mdx'),
    `---\ntitle: Getting started ${generation}\n---\n\nGeneration ${generation} of the docs.\n`,
  );
}

/** The output must be the previous generation, complete and hash-verified. */
async function expectIntact(root: string, manifestText: string, buildId: string): Promise<void> {
  const out = outOf(root);
  expect(readFileSync(join(out, 'manifest.json'), 'utf8')).toBe(manifestText);
  const loaded = await openIndexFromDirectory(out);
  expect(loaded.manifest.buildId).toBe(buildId);
  for (const partition of loaded.manifest.partitions) {
    for (let i = 0; i < partition.docStore.chunks.length; i++)
      await loaded.readChunk(partition.id, i);
  }
}

function referenced(root: string): string[] {
  const manifest = JSON.parse(readFileSync(join(outOf(root), 'manifest.json'), 'utf8')) as {
    partitions: Array<{ index: { path: string }; docStore: { chunks: Array<{ path: string }> } }>;
  };
  return manifest.partitions.flatMap((p) => [
    p.index.path,
    ...p.docStore.chunks.map((c) => c.path),
  ]);
}

function waitForLine(child: ChildProcess, line: string): Promise<void> {
  return new Promise((resolve, reject) => {
    let buffer = '';
    child.stdout?.on('data', (data: Buffer) => {
      buffer += data.toString();
      if (buffer.includes(line)) resolve();
    });
    child.on('exit', (code) => {
      reject(new Error(`child exited (${String(code)}) before printing ${line}: ${buffer}`));
    });
  });
}

describe('atomic publication', () => {
  it('publishes into a fresh or a non-empty outDir, keeping exactly one previous generation', async () => {
    const root = copyProject();
    expect((await buildWith(root)).ok).toBe(true);
    const genA = referenced(root);
    edit(root);
    expect((await buildWith(root)).ok).toBe(true);
    const genB = referenced(root);
    edit(root);
    const third = await buildWith(root);
    expect(third.ok).toBe(true);
    const genC = referenced(root);
    const present = readdirSync(outOf(root));
    for (const name of [...genB, ...genC]) expect(present).toContain(name);
    for (const name of genA.filter((n) => !genB.includes(n) && !genC.includes(n))) {
      expect(present).not.toContain(name);
    }
    expect(third.files?.removed.length).toBeGreaterThan(0);
  });

  it.each([
    [
      'after the first file is moved in',
      { afterMove: () => Promise.reject(new Error('injected fault')) },
    ],
    ['just before the commit', { beforeCommit: () => Promise.reject(new Error('injected fault')) }],
  ] as const)('leaves the previous output intact on a fault %s', async (_, hooks) => {
    const root = copyProject();
    const first = await buildWith(root);
    const manifestText = readFileSync(join(outOf(root), 'manifest.json'), 'utf8');
    edit(root);
    const failed = await buildWith(root, hooks);
    expect(failed.ok).toBe(false);
    expect(failed.report.diagnostics.find((d) => d.level === 'error')?.message).toMatch(
      /previous output was left unchanged/,
    );
    await expectIntact(root, manifestText, first.buildId as string);
    expect(existsSync(join(root, '.yoursearch', 'build.lock'))).toBe(false);
    expect(readdirSync(join(root, '.yoursearch', 'staging'))).toEqual([]);
    // The next build recovers.
    expect((await buildWith(root)).ok).toBe(true);
  });

  it('treats a garbage-collection failure as a warning after a successful commit', async () => {
    const root = copyProject();
    await buildWith(root);
    edit(root);
    const result = await buildWith(root, { beforeGc: () => Promise.reject(new Error('injected')) });
    expect(result.ok).toBe(true);
    expect(result.report.diagnostics.find((d) => d.code === 'GC_FAILED')?.level).toBe('warning');
    expect((await openIndexFromDirectory(outOf(root))).manifest.buildId).toBe(result.buildId);
  });

  it('retries a locked manifest with backoff, then fails cleanly', async () => {
    const root = copyProject();
    const first = await buildWith(root);
    const manifestText = readFileSync(join(outOf(root), 'manifest.json'), 'utf8');
    const locked = Object.assign(new Error('locked'), { code: 'EPERM' });
    edit(root);
    let attempts = 0;
    const failed = await buildWith(root, {
      renameManifest: () => {
        attempts++;
        return Promise.reject(locked);
      },
    });
    expect(failed.ok).toBe(false);
    expect(failed.report.diagnostics.find((d) => d.level === 'error')?.code).toBe(
      'MANIFEST_COMMIT_FAILED',
    );
    expect(attempts).toBe(8);
    await expectIntact(root, manifestText, first.buildId as string);
    expect(readdirSync(outOf(root)).filter((n) => n.startsWith('.ys-tmp-'))).toEqual([]);

    const { rename } = await import('node:fs/promises');
    let tries = 0;
    const recovered = await buildWith(root, {
      renameManifest: (from, to) => (++tries < 3 ? Promise.reject(locked) : rename(from, to)),
    });
    expect(recovered.ok).toBe(true);
    expect(tries).toBe(3);
  });

  it('fails fast when another build holds the lock', async () => {
    const root = copyProject();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let entered!: () => void;
    const inside = new Promise<void>((resolve) => (entered = resolve));
    const slow = buildWith(root, {
      afterMove: async () => {
        entered();
        await gate;
      },
    });
    await inside;
    const second = await buildWith(root);
    expect(second.ok).toBe(false);
    expect(second.report.diagnostics[0]?.code).toBe('BUILD_LOCKED');
    release();
    expect((await slow).ok).toBe(true);
  });

  it('copies then renames when staging is on another volume (EXDEV), with identical output', async () => {
    const normal = copyProject();
    await buildWith(normal);
    const exdev = copyProject();
    const result = await buildWith(exdev, { forceExdev: true });
    expect(result.ok).toBe(true);
    expect(snapshotDir(outOf(exdev))).toEqual(snapshotDir(outOf(normal)));
  });

  it('never deletes foreign files, warns about them, and collects stale temporary files', async () => {
    const root = copyProject();
    await buildWith(root);
    writeFileSync(join(outOf(root), 'robots.txt'), 'keep me');
    writeFileSync(join(outOf(root), '.ys-tmp-stale'), 'left by a crash');
    writeFileSync(join(outOf(root), 'default.index.0123456789abcdef.json'), 'orphan artifact');
    edit(root);
    const result = await buildWith(root);
    expect(result.ok).toBe(true);
    const present = readdirSync(outOf(root));
    expect(present).toContain('robots.txt');
    expect(present).not.toContain('.ys-tmp-stale');
    expect(present).not.toContain('default.index.0123456789abcdef.json');
    expect(result.report.diagnostics.find((d) => d.code === 'OUTDIR_NOT_DEDICATED')?.level).toBe(
      'warning',
    );
  });

  it('replaces a corrupt file that has an artifact name', async () => {
    const root = copyProject();
    const first = await buildWith(root);
    const [indexFile] = referenced(root);
    writeFileSync(join(outOf(root), indexFile as string), 'corrupted');
    // Same inputs: only the corrupt file is rewritten; the manifest stays the same.
    const again = await buildWith(root);
    expect(again.ok).toBe(true);
    expect(again.files?.written).toEqual([indexFile]);
    await expectIntact(
      root,
      readFileSync(join(outOf(root), 'manifest.json'), 'utf8'),
      first.buildId as string,
    );
  });

  it('self-check rejects artifacts that fail verification', async () => {
    const root = copyProject();
    const result = await buildWith(root);
    const ids = result.report.publication?.documents.map((d) => d.id) ?? [];
    await expect(selfCheck(outOf(root), ids)).resolves.toBeUndefined();
    await expect(selfCheck(outOf(root), [...ids, 'missing:doc'])).rejects.toMatchObject({
      code: 'SELF_CHECK_FAILED',
    });
    const [, chunk] = referenced(root);
    writeFileSync(join(outOf(root), chunk as string), '[]');
    await expect(selfCheck(outOf(root), ids)).rejects.toMatchObject({ code: 'SELF_CHECK_FAILED' });
  });

  it('survives a build process killed mid-publish, and the next build takes over the stale lock', async () => {
    const root = copyProject();
    const first = await buildWith(root);
    const manifestText = readFileSync(join(outOf(root), 'manifest.json'), 'utf8');
    edit(root);
    const child = spawn(process.execPath, [join(FIXTURES, 'publish-child.ts'), root], {
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    children.push(child);
    await waitForLine(child, 'MOVED');
    const exited = new Promise((resolve) => child.on('exit', resolve));
    child.kill('SIGKILL'); // TerminateProcess on Windows
    await exited;
    await expectIntact(root, manifestText, first.buildId as string);
    expect(existsSync(join(root, '.yoursearch', 'build.lock'))).toBe(true);
    const next = await buildWith(root);
    expect(next.ok).toBe(true);
    expect(next.report.diagnostics.map((d) => d.code)).toContain('STALE_LOCK_TAKEN_OVER');
  });

  it.runIf(process.platform === 'win32')(
    'Windows: retries while another process holds manifest.json open without sharing',
    async () => {
      const root = copyProject();
      const first = await buildWith(root);
      const manifest = join(outOf(root), 'manifest.json');
      const manifestText = readFileSync(manifest, 'utf8');
      const hold = (ms: number): ChildProcess => {
        const script =
          `$f = [IO.File]::Open('${manifest.replaceAll("'", "''")}', 'Open', 'Read', 'None'); ` +
          `[Console]::Out.WriteLine('LOCKED'); [Console]::Out.Flush(); Start-Sleep -Milliseconds ${ms}; $f.Close()`;
        const child = spawn(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-Command', script],
          {
            stdio: ['ignore', 'pipe', 'inherit'],
          },
        );
        children.push(child);
        return child;
      };

      // Held longer than the ~2 s retry window: the build fails, the old output survives.
      const long = hold(8000);
      await waitForLine(long, 'LOCKED');
      edit(root);
      const failed = await buildWith(root);
      expect(failed.ok).toBe(false);
      expect(failed.report.diagnostics.find((d) => d.level === 'error')?.code).toBe(
        'MANIFEST_COMMIT_FAILED',
      );
      long.kill();
      await new Promise((resolve) => long.on('exit', resolve));
      await expectIntact(root, manifestText, first.buildId as string);

      // Released within the retry window: the build succeeds.
      const short = hold(400);
      await waitForLine(short, 'LOCKED');
      edit(root);
      const ok = await buildWith(root);
      expect(ok.ok, JSON.stringify(ok.report.diagnostics)).toBe(true);
    },
    30_000,
  );

  it.skipIf(process.platform === 'win32')(
    'POSIX: a concurrent reader never sees an invalid manifest or a missing file during 50 rebuilds',
    async () => {
      const root = copyProject();
      await buildWith(root);
      const stopFile = join(root, 'stop-reader');
      const reader = spawn(
        process.execPath,
        [join(FIXTURES, 'reader-child.ts'), outOf(root), stopFile],
        {
          stdio: ['ignore', 'pipe', 'inherit'],
        },
      );
      children.push(reader);
      let output = '';
      reader.stdout.on('data', (data: Buffer) => (output += data.toString()));
      const done = new Promise((resolve) => reader.on('exit', resolve));
      for (let i = 0; i < 50; i++) {
        edit(root);
        expect((await buildWith(root)).ok).toBe(true);
      }
      writeFileSync(stopFile, '');
      await done;
      const verdict = JSON.parse(output) as {
        iterations: number;
        failureCount: number;
        failures: string[];
      };
      expect(verdict.failures).toEqual([]);
      expect(verdict.iterations).toBeGreaterThan(50);
    },
    120_000,
  );
});

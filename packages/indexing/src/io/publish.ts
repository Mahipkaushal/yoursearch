import { mkdir, readdir, readFile, rm, unlink } from 'node:fs/promises';
import { join } from 'node:path';

import { sha256 } from '../pipeline/canonical.ts';
import type { Diagnostic } from '../report/diagnostics.ts';
import {
  copyDurable,
  errorCode,
  randomName,
  renameWithRetry,
  syncDirectory,
  writeDurable,
  type RenameFn,
} from './fsx.ts';

/** Names of YourSearch artifacts; only these are ever garbage-collected. */
export const ARTIFACT_NAME = /^[A-Za-z0-9_-]+\.(?:index|docs\.\d{4,})\.[0-9a-f]{16}\.json$/;
export const TEMP_PREFIX = '.ys-tmp-';
export const MANIFEST = 'manifest.json';

export interface ArtifactFile {
  readonly name: string;
  readonly bytes: Uint8Array;
  readonly sha256: string;
}

/**
 * Internal fault-injection points for the publication tests (ARCHITECTURE section 6.6).
 * Not part of the package's public API.
 */
export interface PublishHooks {
  readonly afterMove?: (name: string, index: number) => void | Promise<void>;
  readonly beforeCommit?: () => void | Promise<void>;
  readonly beforeGc?: () => void | Promise<void>;
  /** Replaces `rename` for the manifest commit (simulated locks). */
  readonly renameManifest?: RenameFn;
  /** Simulates staging on another volume: the move-in rename fails with EXDEV. */
  readonly forceExdev?: boolean;
}

export interface PublishInput {
  /** Absolute output directory. */
  readonly outDir: string;
  /** Absolute staging directory (inside `.yoursearch/staging`). */
  readonly stagingDir: string;
  readonly files: readonly ArtifactFile[];
  readonly manifestText: string;
  /** Runs on the fully staged generation before anything in `outDir` changes. */
  readonly verifyStaged: (stagingDir: string) => Promise<void>;
  readonly hooks?: PublishHooks;
}

export interface PublishResult {
  readonly status: 'published' | 'unchanged';
  /** Artifact files moved into `outDir`. */
  readonly written: readonly string[];
  /** Artifact files already present with identical content. */
  readonly reused: readonly string[];
  /** Files removed by garbage collection. */
  readonly removed: readonly string[];
  readonly diagnostics: readonly Diagnostic[];
}

export class PublishError extends Error {
  readonly code: 'MANIFEST_COMMIT_FAILED' | 'PUBLISH_FAILED';
  constructor(code: PublishError['code'], message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.code = code;
  }
}

/** Paths referenced by a manifest text, or an empty set if it cannot be read. */
function referencedPaths(text: string | undefined): Set<string> {
  const paths = new Set<string>();
  if (text === undefined) return paths;
  try {
    const manifest = JSON.parse(text) as {
      partitions?: Array<{
        index?: { path?: unknown };
        docStore?: { chunks?: Array<{ path?: unknown }> };
      }>;
    };
    for (const partition of manifest.partitions ?? []) {
      if (typeof partition.index?.path === 'string') paths.add(partition.index.path);
      for (const chunk of partition.docStore?.chunks ?? []) {
        if (typeof chunk.path === 'string') paths.add(chunk.path);
      }
    }
  } catch {
    // A corrupt previous manifest references nothing we can trust.
  }
  return paths;
}

async function readIfExists(path: string): Promise<Buffer | undefined> {
  try {
    return await readFile(path);
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return undefined;
    throw error;
  }
}

/**
 * Publish a generation of artifacts with a single commit point (ARCHITECTURE section 6.6):
 *
 * 1. stage every file under `stagingDir` and fsync it, then verify the staged generation;
 * 2. move each content-addressed file into `outDir` (identical existing files are kept);
 * 3. write the manifest to a temporary name, fsync it, and rename it over `manifest.json`;
 * 4. garbage-collect artifacts referenced by neither the new nor the previous manifest.
 *
 * Until step 3 completes, `manifest.json` and every file it references are untouched. The
 * caller holds the build lock and removes the staging directory.
 */
export async function publishArtifacts(input: PublishInput): Promise<PublishResult> {
  const { outDir, stagingDir, files, manifestText, hooks } = input;
  const diagnostics: Diagnostic[] = [];
  await mkdir(stagingDir, { recursive: true });
  for (const file of files) await writeDurable(join(stagingDir, file.name), file.bytes);
  await writeDurable(join(stagingDir, MANIFEST), manifestText);
  await input.verifyStaged(stagingDir);

  await mkdir(outDir, { recursive: true });
  // The previous manifest may be unreadable while another process holds it open (Windows).
  // Then its references are unknown: GC keeps every existing artifact this time.
  let previousText: string | undefined;
  let previousUnknown = false;
  try {
    previousText = (await readIfExists(join(outDir, MANIFEST)))?.toString('utf8');
  } catch (error) {
    previousUnknown = true;
    diagnostics.push({
      level: 'warning',
      code: 'PREVIOUS_MANIFEST_UNREADABLE',
      message: `could not read the previous ${MANIFEST} (${errorCode(error) ?? String(error)}); old artifacts are kept this time`,
    });
  }
  const previousRefs = referencedPaths(previousText);

  // Move-in: content-addressed names, none referenced by the current manifest unless identical.
  const written: string[] = [];
  const reused: string[] = [];
  for (const [index, file] of files.entries()) {
    const target = join(outDir, file.name);
    const existing = await readIfExists(target);
    if (existing !== undefined && sha256(existing) === file.sha256) {
      reused.push(file.name);
    } else {
      const staged = join(stagingDir, file.name);
      if (existing === undefined && hooks?.forceExdev !== true) {
        try {
          await renameWithRetry(staged, target);
        } catch (error) {
          if (errorCode(error) !== 'EXDEV') throw error;
          await moveAcrossVolumes(staged, outDir, target);
        }
      } else {
        // Same name with different bytes (never referenced by a valid manifest, so it is
        // safe to replace), or a simulated cross-volume move.
        await moveAcrossVolumes(staged, outDir, target);
      }
      written.push(file.name);
    }
    await hooks?.afterMove?.(file.name, index);
  }

  if (previousText === manifestText && written.length === 0) {
    return { status: 'unchanged', written, reused, removed: [], diagnostics };
  }

  // Commit point.
  await hooks?.beforeCommit?.();
  const temp = join(outDir, `${TEMP_PREFIX}manifest-${randomName()}.json`);
  await writeDurable(temp, manifestText);
  try {
    await renameWithRetry(temp, join(outDir, MANIFEST), hooks?.renameManifest);
  } catch (error) {
    await unlink(temp).catch(() => undefined);
    throw new PublishError(
      'MANIFEST_COMMIT_FAILED',
      `could not replace ${MANIFEST} (${errorCode(error) ?? 'error'}); another process may hold it open. ` +
        'The previous output is intact.',
      { cause: error },
    );
  }
  await syncDirectory(outDir);

  // Garbage collection: never fails the build.
  const removed: string[] = [];
  try {
    await hooks?.beforeGc?.();
    const keep = new Set([...files.map((f) => f.name), ...previousRefs]);
    let foreign = 0;
    for (const entry of await readdir(outDir, { withFileTypes: true })) {
      const name = entry.name;
      if (name === MANIFEST) continue;
      const stale =
        name.startsWith(TEMP_PREFIX) ||
        (ARTIFACT_NAME.test(name) && !previousUnknown && !keep.has(name));
      if (!entry.isFile() || (!stale && !ARTIFACT_NAME.test(name))) {
        foreign++;
        continue;
      }
      if (!stale) continue;
      try {
        await unlink(join(outDir, name));
        removed.push(name);
      } catch (error) {
        diagnostics.push({
          level: 'warning',
          code: 'GC_FAILED',
          message: `could not remove old artifact ${name}: ${errorCode(error) ?? String(error)}`,
        });
      }
    }
    if (foreign > 0) {
      diagnostics.push({
        level: 'warning',
        code: 'OUTDIR_NOT_DEDICATED',
        message: `outDir contains ${foreign} entries that are not YourSearch artifacts; they were left alone. Use a directory dedicated to YourSearch.`,
      });
    }
  } catch (error) {
    diagnostics.push({
      level: 'warning',
      code: 'GC_FAILED',
      message: `garbage collection failed: ${error instanceof Error ? error.message : String(error)}`,
    });
  }
  removed.sort();
  return { status: 'published', written, reused, removed, diagnostics };
}

/** Copy to a temporary name in `outDir`, then rename into place (EXDEV fallback). */
async function moveAcrossVolumes(staged: string, outDir: string, target: string): Promise<void> {
  const temp = join(outDir, `${TEMP_PREFIX}${randomName()}`);
  try {
    await copyDurable(staged, temp);
    await renameWithRetry(temp, target);
  } catch (error) {
    await unlink(temp).catch(() => undefined);
    throw error;
  }
}

/** Remove a staging directory; failures are ignored (it is never published). */
export async function removeStaging(dir: string): Promise<void> {
  await rm(dir, { recursive: true, force: true }).catch(() => undefined);
}

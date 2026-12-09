import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { ResolvedConfig } from '@yoursearch/config';
import {
  assembleManifest,
  buildIndex,
  serializeManifest,
  YourSearchError,
  type FileRef,
  type IndexManifest,
  type SafeFileSystem,
  type StoredDocument,
} from '@yoursearch/core';

import { fingerprint, inputFactors, type BuildIdentity } from './identity.ts';
import { randomName } from './io/fsx.ts';
import { acquireLock, BuildLockedError, type BuildLock } from './io/lock.ts';
import {
  publishArtifacts,
  removeStaging,
  type ArtifactFile,
  type PublishHooks,
} from './io/publish.ts';
import { createSafeFileSystem } from './io/safe-fs.ts';
import { sha256 } from './pipeline/canonical.ts';
import { collectDocuments } from './pipeline/collect.ts';
import type { AdapterRegistry } from './registry.ts';
import { sortDiagnostics, sortExclusions, type Diagnostic } from './report/diagnostics.ts';
import {
  measure,
  publicationReport,
  type FileSize,
  type PublicationReport,
} from './report/publication.ts';
import { selfCheck } from './self-check.ts';
import { VERSION } from './version.ts';

/** Build directory, never deployed (ARCHITECTURE section 6.1). */
export const BUILD_DIR = '.yoursearch';
export const REPORT_FILE = `${BUILD_DIR}/build-report.json`;

export interface BuildOptions {
  readonly config: ResolvedConfig;
  readonly adapters: AdapterRegistry;
  readonly signal?: AbortSignal;
  /** Treat warnings as errors (`yoursearch build --strict`). */
  readonly strict?: boolean;
}

/** `.yoursearch/build-report.json` (ARCHITECTURE section 3.4). Never published. */
export interface BuildReport {
  readonly reportVersion: 1;
  readonly status: 'published' | 'unchanged' | 'failed' | 'validated';
  /** Project-relative output directory. */
  readonly outDir: string;
  readonly diagnostics: readonly Diagnostic[];
  readonly identity?: BuildIdentity;
  readonly publication?: PublicationReport;
}

export interface BuildResult {
  readonly ok: boolean;
  readonly status: BuildReport['status'];
  readonly buildId?: string;
  readonly manifest?: IndexManifest;
  readonly report: BuildReport;
  /** Project-relative path of the written build report, when one was written. */
  readonly reportFile?: string;
  readonly files?: {
    readonly written: readonly string[];
    readonly reused: readonly string[];
    readonly removed: readonly string[];
  };
}

/**
 * Run the build pipeline and publish the artifacts atomically (ARCHITECTURE section 3.4).
 * Never throws for build problems: they are returned as diagnostics with `ok: false`, and
 * the previous output stays intact.
 */
export async function build(options: BuildOptions): Promise<BuildResult> {
  return runBuild(options, 'build');
}

/** Run the pipeline in memory and report diagnostics. Writes nothing. */
export async function validate(options: BuildOptions): Promise<BuildResult> {
  return runBuild(options, 'validate');
}

/** @internal Fault injection for the publication tests. Not exported from the package. */
export async function runBuild(
  options: BuildOptions,
  mode: 'build' | 'validate',
  hooks?: PublishHooks,
): Promise<BuildResult> {
  const { config } = options;
  const diagnostics: Diagnostic[] = config.warnings.map((w) => ({
    level: w.level,
    code: w.code,
    message: w.message,
  }));
  const root = config.projectRoot;
  let lock: BuildLock | undefined;
  if (mode === 'build') {
    try {
      lock = await acquireLock(join(root, BUILD_DIR, 'build.lock'));
    } catch (error) {
      if (!(error instanceof BuildLockedError)) throw error;
      const report = finalReport('failed', config, [
        ...diagnostics,
        { level: 'error', code: error.code, message: error.message },
      ]);
      return { ok: false, status: 'failed', report };
    }
    if (lock.tookOver !== undefined) {
      diagnostics.push({
        level: 'warning',
        code: 'STALE_LOCK_TAKEN_OVER',
        message: `took over a build lock left by process ${lock.tookOver.pid}, which is no longer running`,
      });
    }
  }
  const stagingDir = join(root, BUILD_DIR, 'staging', randomName());
  try {
    return await pipeline(options, mode, diagnostics, stagingDir, hooks);
  } finally {
    if (mode === 'build') await removeStaging(stagingDir);
    await lock?.release();
  }
}

async function pipeline(
  options: BuildOptions,
  mode: 'build' | 'validate',
  diagnostics: Diagnostic[],
  stagingDir: string,
  hooks: PublishHooks | undefined,
): Promise<BuildResult> {
  const { config } = options;
  const sourceHashes = new Map<string, string>();
  const safeFs = createSafeFileSystem({
    root: config.projectRoot,
    excluded: [config.outDir, BUILD_DIR],
    onWarning: (code, path, message) =>
      diagnostics.push({ level: 'warning', code, location: path, message }),
  });
  const recordingFs: SafeFileSystem = {
    glob: (patterns, globOptions) => safeFs.glob(patterns, globOptions),
    stat: (path) => safeFs.stat(path),
    async readFile(path, readOptions) {
      const bytes = await safeFs.readFile(path, readOptions);
      sourceHashes.set(path, sha256(bytes));
      return bytes;
    },
  };

  const collected = await collectDocuments(config, options.adapters, recordingFs, options.signal);
  diagnostics.push(...collected.diagnostics);
  const exclusions = sortExclusions(collected.exclusions);
  const fail = async (): Promise<BuildResult> => {
    const report = finalReport('failed', config, diagnostics);
    return { ok: false, status: 'failed', report, ...(await writeReport(mode, config, report)) };
  };
  if (options.signal?.aborted === true) {
    diagnostics.push({ level: 'error', code: 'ABORTED', message: 'the build was cancelled' });
    return fail();
  }
  if (hasErrors(diagnostics, options.strict)) return fail();

  // Index and artifacts, in memory.
  const docs = collected.documents.map((c) => c.document);
  let built;
  try {
    built = buildIndex(docs, config.index);
  } catch (error) {
    if (!(error instanceof YourSearchError)) throw error;
    diagnostics.push({
      level: 'error',
      code: error.code === 'INVALID_SETTINGS' ? 'INDEX_SETTINGS_INVALID' : error.code,
      message: error.message,
    });
    return fail();
  }
  const files: ArtifactFile[] = [];
  const refs = new Map<string, { index: FileRef; chunks: FileRef[] }>();
  const indexSizes: FileSize[] = [];
  const chunkSizes: FileSize[] = [];
  const stored: StoredDocument[] = [];
  const artifact = (base: string, text: string): { file: ArtifactFile; ref: FileRef } => {
    const bytes = Buffer.from(text, 'utf8');
    const hash = sha256(bytes);
    const name = `${base}.${hash.slice(0, 16)}.json`;
    return {
      file: { name, bytes, sha256: hash },
      ref: { path: name, bytes: bytes.length, sha256: hash },
    };
  };
  for (const partition of built.partitions) {
    const index = artifact(`${partition.id}.index`, partition.index);
    files.push(index.file);
    indexSizes.push(measure(index.file.name, index.file.bytes));
    const chunks = partition.docStoreChunks.map((text, i) => {
      const chunk = artifact(`${partition.id}.docs.${String(i).padStart(4, '0')}`, text);
      files.push(chunk.file);
      chunkSizes.push(measure(chunk.file.name, chunk.file.bytes));
      stored.push(...(JSON.parse(text) as StoredDocument[]));
      return chunk.ref;
    });
    refs.set(partition.id, { index: index.ref, chunks });
  }
  const adaptersUsed = new Map<string, string>();
  for (const doc of docs) {
    const used = collected.adapters.find((a) => a.name === doc.source.adapter);
    if (used !== undefined) adaptersUsed.set(used.name, used.version);
  }
  const unidentified = assembleManifest(
    built.manifest,
    {
      name: 'yoursearch',
      version: VERSION,
      adapters: [...adaptersUsed].map(([name, version]) => ({ name, version })),
    },
    refs,
  );
  const buildId = sha256(serializeManifest(unidentified));
  const manifest: IndexManifest = { ...unidentified, buildId };
  const manifestText = serializeManifest(manifest);

  const publication = publicationReport({
    manifest,
    collected: collected.documents,
    exclusions,
    stored,
    indexFiles: indexSizes,
    chunkFiles: chunkSizes,
    budgets: config.budgets,
    maxChunkBytes: config.index.docStore?.maxChunkBytes,
  });
  for (const budget of publication.budgets) {
    if (budget.status === 'ok') continue;
    const exceeded = budget.status === 'exceeded';
    diagnostics.push({
      level: exceeded ? 'error' : 'warning',
      code: exceeded ? 'BUDGET_EXCEEDED' : 'BUDGET_WARNING',
      message:
        `${budget.name} is ${budget.measured} bytes, ${exceeded ? 'over the limit' : 'above the warning threshold'} ` +
        `of ${exceeded ? budget.limit : (budget.warnAt ?? budget.limit)} bytes. To reduce it, set store.content ` +
        "to 'none', drop the code field (code: 'drop'), or narrow the sources.",
    });
  }
  const inputs = await inputFactors(config, collected.adapters, sourceHashes);
  const identity: BuildIdentity = { buildId, inputFingerprint: fingerprint(inputs), inputs };

  if (hasErrors(diagnostics, options.strict)) {
    const report = finalReport('failed', config, diagnostics, identity, publication);
    return { ok: false, status: 'failed', report, ...(await writeReport(mode, config, report)) };
  }
  if (mode === 'validate') {
    const report = finalReport('validated', config, diagnostics, identity, publication);
    return { ok: true, status: 'validated', buildId, manifest, report };
  }

  let published;
  try {
    published = await publishArtifacts({
      outDir: join(config.projectRoot, ...config.outDir.split('/')),
      stagingDir,
      files,
      manifestText,
      verifyStaged: (dir) =>
        selfCheck(
          dir,
          docs.map((d) => d.id),
        ),
      ...(hooks === undefined ? {} : { hooks }),
    });
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    diagnostics.push({
      level: 'error',
      code: typeof code === 'string' && /^[A-Z_]+$/.test(code) ? code : 'PUBLISH_FAILED',
      message: `${error instanceof Error ? error.message : String(error)} The previous output was left unchanged.`,
    });
    const report = finalReport('failed', config, diagnostics, identity, publication);
    return { ok: false, status: 'failed', report, ...(await writeReport(mode, config, report)) };
  }
  diagnostics.push(...published.diagnostics);
  const report = finalReport(published.status, config, diagnostics, identity, publication);
  return {
    ok: true,
    status: published.status,
    buildId,
    manifest,
    report,
    files: { written: published.written, reused: published.reused, removed: published.removed },
    ...(await writeReport(mode, config, report)),
  };
}

function hasErrors(diagnostics: Diagnostic[], strict: boolean | undefined): boolean {
  if (strict === true) {
    for (const [i, d] of diagnostics.entries()) {
      if (d.level === 'warning')
        diagnostics[i] = { ...d, level: 'error', message: `${d.message} (--strict)` };
    }
  }
  return diagnostics.some((d) => d.level === 'error');
}

function finalReport(
  status: BuildReport['status'],
  config: ResolvedConfig,
  diagnostics: readonly Diagnostic[],
  identity?: BuildIdentity,
  publication?: PublicationReport,
): BuildReport {
  return {
    reportVersion: 1,
    status,
    outDir: config.outDir,
    diagnostics: sortDiagnostics(diagnostics),
    ...(identity === undefined ? {} : { identity }),
    ...(publication === undefined ? {} : { publication }),
  };
}

/** Write the report atomically outside `outDir`. Validation writes nothing. */
async function writeReport(
  mode: 'build' | 'validate',
  config: ResolvedConfig,
  report: BuildReport,
): Promise<{ reportFile?: string }> {
  if (mode === 'validate') return {};
  const dir = join(config.projectRoot, BUILD_DIR);
  await mkdir(dir, { recursive: true });
  const temp = join(dir, `build-report.${randomName()}.tmp`);
  await writeFile(temp, `${JSON.stringify(report, null, 2)}\n`);
  await rename(temp, join(dir, 'build-report.json'));
  return { reportFile: REPORT_FILE };
}

/** Read the build report written by the last build, if any. */
export async function readBuildReport(projectRoot: string): Promise<BuildReport | undefined> {
  try {
    return JSON.parse(
      await readFile(join(projectRoot, BUILD_DIR, 'build-report.json'), 'utf8'),
    ) as BuildReport;
  } catch {
    return undefined;
  }
}

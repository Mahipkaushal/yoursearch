import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { ResolvedConfig } from '@yoursearch/config';

import { canonicalJson, sha256 } from './pipeline/canonical.ts';
import { compareCodePoints } from './pipeline/text.ts';
import { VERSION } from './version.ts';

const LOCKFILES = ['pnpm-lock.yaml', 'package-lock.json', 'yarn.lock'];

/** The inputs behind a build (ARCHITECTURE section 6.3). Recorded in the build report only. */
export interface InputFactors {
  readonly yoursearchVersion: string;
  readonly nodeVersion: string;
  readonly unicodeVersion: string;
  readonly lockfile: { readonly name: string; readonly sha256: string } | 'none';
  readonly configHash: string;
  readonly adapters: ReadonlyArray<{
    readonly sourceId: string;
    readonly name: string;
    readonly version: string;
    readonly optionsHash: string;
  }>;
  readonly sources: ReadonlyArray<{ readonly path: string; readonly sha256: string }>;
}

export interface BuildIdentity {
  readonly buildId: string;
  readonly inputFingerprint: string;
  readonly inputs: InputFactors;
}

/**
 * The effective configuration: everything in the resolved config that can affect output,
 * with paths project-relative. Adapter options are represented by their hashes, because a
 * code config may hold values that are not JSON.
 */
export function effectiveConfigHash(
  config: ResolvedConfig,
  optionsHashes: ReadonlyMap<string, string>,
): string {
  return sha256(
    canonicalJson({
      outDir: config.outDir,
      sources: config.sources.map((s) => ({
        id: s.id,
        adapter: s.adapter,
        type: s.type,
        onInvalid: s.onInvalid,
        optionsHash: optionsHashes.get(s.id) ?? 'unavailable',
      })),
      index: config.index,
      site: config.site,
      includeDrafts: config.includeDrafts,
      dedupe: config.dedupe,
      limits: config.limits,
      budgets: config.budgets,
    }),
  );
}

async function lockfile(projectRoot: string): Promise<InputFactors['lockfile']> {
  for (const name of LOCKFILES) {
    try {
      return { name, sha256: sha256(await readFile(join(projectRoot, name))) };
    } catch {
      // Not present.
    }
  }
  return 'none';
}

export async function inputFactors(
  config: ResolvedConfig,
  adapters: InputFactors['adapters'],
  sourceHashes: ReadonlyMap<string, string>,
): Promise<InputFactors> {
  return {
    yoursearchVersion: VERSION,
    nodeVersion: process.version,
    unicodeVersion: process.versions.unicode ?? 'unknown',
    lockfile: await lockfile(config.projectRoot),
    configHash: effectiveConfigHash(
      config,
      new Map(adapters.map((a) => [a.sourceId, a.optionsHash])),
    ),
    adapters,
    sources: [...sourceHashes.entries()]
      .map(([path, hash]) => ({ path, sha256: hash }))
      .sort((a, b) => compareCodePoints(a.path, b.path)),
  };
}

export function fingerprint(inputs: InputFactors): string {
  return sha256(canonicalJson(inputs));
}

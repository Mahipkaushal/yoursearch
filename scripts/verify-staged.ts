/**
 * The maintainer's check before approving a staged release on npmjs.com
 * (docs/reviews/M5_S3_RELEASE_READINESS_PLAN.md section 6.7). It only reads; it never approves:
 *
 *   node scripts/verify-staged.ts --digests <file> --record <file>
 *
 * `--digests` holds the digests from the summary of the release run's `verify` job, `--record`
 * the stage record from the summary of its `publish` job. Needs an npm login for
 * `npm stage list` and `npm stage download`, and the release tag in this clone.
 *
 * Every package must have exactly one pending staged version, the recorded one, whose tarball
 * is byte for byte the checked tarball and has complete, valid provenance for this release
 * (scripts/provenance/verify.ts). One failure blocks all seven. A successful stage run or a
 * visible attestation is not enough.
 */
import { execSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { fetchLogEntry } from './provenance/log-entry.ts';
import {
  assertTrustedRootCurrent,
  loadTrustedRoot,
  type TrustedRoot,
} from './provenance/trusted-root.ts';
import { verifyProvenance } from './provenance/verify.ts';
import {
  assertReleaseVersion,
  expectedRelease,
  integrityOf,
  option,
  parseReleaseDigests,
  RELEASE_ORDER,
  releaseRunProblems,
  sha512Hex,
  tagCommit,
  type ReleaseDigests,
} from './release-common.ts';

/** What the `publish` job of release.yml writes to its summary. */
export interface StageRecord {
  readonly version: string;
  readonly runId: number;
  readonly runAttempt: number;
  readonly packages: ReadonlyArray<{
    readonly name: string;
    readonly stageId: string;
    readonly logIndex: number;
  }>;
}

const STAGE_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

export function parseStageRecord(text: string): StageRecord {
  const record = JSON.parse(text) as Partial<StageRecord>;
  assertReleaseVersion(record.version);
  if (!isCount(record.runId) || !isCount(record.runAttempt)) {
    throw new Error('the stage record names no release run');
  }
  const names = (record.packages ?? []).map((item) => item.name);
  if (JSON.stringify(names) !== JSON.stringify(RELEASE_ORDER)) {
    throw new Error('the stage record does not list exactly the seven packages');
  }
  for (const { name, stageId, logIndex } of record.packages ?? []) {
    if (!STAGE_ID.test(stageId) || !isCount(logIndex)) {
      throw new Error(`the stage record has no valid entry for ${name}`);
    }
  }
  return record as StageRecord;
}

/** The two read-only npm commands this check uses. */
export interface StagedPackages {
  /** The answer of `npm stage list <name> --json`. */
  list(name: string): unknown;
  download(stageId: string): Uint8Array;
}

export interface StagedCheck {
  readonly name: string;
  /** Empty when the package passed every check. */
  readonly problems: readonly string[];
}

export async function verifyStaged(
  digests: ReleaseDigests,
  record: StageRecord,
  commit: string,
  staged: StagedPackages,
  trust: TrustedRoot,
  fetcher: typeof fetch = fetch,
): Promise<StagedCheck[]> {
  if (record.version !== digests.version) {
    throw new Error(`the digests are for ${digests.version}, the record for ${record.version}`);
  }
  const expected = expectedRelease(record.version, commit, record.runId, record.runAttempt);
  const checks: StagedCheck[] = [];
  for (const [index, { name, stageId, logIndex }] of record.packages.entries()) {
    const problems: string[] = [];
    try {
      const items = staged.list(name);
      const pending = Array.isArray(items) ? (items as Array<Record<string, unknown>>) : [];
      if (pending.length !== 1) {
        problems.push(`${String(pending.length)} pending staged versions, expected exactly one`);
      }
      const [item] = pending;
      const wanted = { id: stageId, packageName: name, version: record.version, tag: 'latest' };
      for (const [key, value] of Object.entries(wanted)) {
        if (item !== undefined && item[key] !== value) {
          problems.push(`staged ${key} is ${String(item[key])}, expected ${value}`);
        }
      }
      const integrity = integrityOf(staged.download(stageId));
      if (integrity !== digests.packages[index]?.integrity) {
        problems.push('the staged tarball is not the checked tarball');
      }
      verifyProvenance(
        await fetchLogEntry(logIndex, fetcher),
        { name, version: record.version, sha512: sha512Hex(integrity) },
        expected,
        trust,
      );
    } catch (error) {
      problems.push((error as Error).message);
    }
    checks.push({ name, problems });
  }
  return checks;
}

/** npm through the shell (it is a script on Windows); arguments are fixed or validated. */
const npm: StagedPackages = {
  list(name) {
    if (!(RELEASE_ORDER as readonly string[]).includes(name)) throw new Error(`unknown ${name}`);
    return JSON.parse(
      execSync(`npm stage list ${name} --json`, {
        encoding: 'utf8',
        stdio: ['inherit', 'pipe', 'inherit'],
      }),
    ) as unknown;
  },
  download(stageId) {
    if (!STAGE_ID.test(stageId)) throw new Error('invalid stage id');
    const cwd = mkdtempSync(join(tmpdir(), 'ys-staged-'));
    try {
      execSync(`npm stage download ${stageId}`, { cwd, stdio: ['inherit', 'ignore', 'inherit'] });
      const [file, ...others] = readdirSync(cwd);
      if (file === undefined || others.length > 0) throw new Error('npm downloaded no tarball');
      return readFileSync(join(cwd, file));
    } finally {
      rmSync(cwd, { recursive: true, force: true, maxRetries: 5 });
    }
  },
};

async function main(): Promise<void> {
  const file = (name: string): string => {
    const path = option(name);
    if (path === undefined) throw new Error(`--${name} <file> is required`);
    return readFileSync(path, 'utf8');
  };
  const digests = parseReleaseDigests(file('digests'));
  const record = parseStageRecord(file('record'));
  const commit = tagCommit(record.version);
  const runProblems = await releaseRunProblems(record.runId, record.version, commit);
  if (runProblems.length > 0) throw new Error(runProblems.join('\n'));
  await assertTrustedRootCurrent();

  const checks = await verifyStaged(digests, record, commit, npm, loadTrustedRoot());
  for (const { name, problems } of checks) {
    console.log(`${name}: ${problems.length === 0 ? 'verified' : 'REJECTED'}`);
    for (const problem of problems) console.log(`  ${problem}`);
  }
  if (checks.some((check) => check.problems.length > 0)) {
    console.log('BLOCKED: approve none of the seven packages. See RELEASING.md, "Recovery".');
    process.exitCode = 1;
    return;
  }
  console.log(`All seven staged packages of ${record.version} passed every check.`);
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}

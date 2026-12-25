/**
 * The maintainer's check before approving a staged release on npmjs.com
 * (docs/reviews/M5_S3_RELEASE_READINESS_PLAN.md section 6.7). It only reads; it never approves:
 *
 *   node scripts/verify-staged.ts --verifier <commit> --commit <commit>
 *     --digests <file> --record <file>
 *
 * The release must not bring its own verifier, or a tampered release could approve itself. So
 * this runs from a separate clone at a commit that was reviewed before the release, named by
 * `--verifier`, and never at the release commit. The script imports nothing but Node.js and the
 * files next to it, so that clone needs no installation. It checks its own checkout, but that
 * only catches mistakes, because a tampered script could skip the check. The protection is that
 * the maintainer keeps the verifier's commit id outside GitHub and checks out exactly that.
 *
 * `--commit` is the release commit as the maintainer noted it when tagging. `--digests` holds
 * the digests from the summary of the release run's `verify` job, `--record` the stage record
 * from the summary of its `publish` job. Needs an npm login for `npm stage list` and
 * `npm stage download`, and the release tag in the clone.
 *
 * Every package must have exactly one pending staged version, the recorded one, whose tarball
 * is byte for byte the checked tarball and has complete, valid provenance for this release
 * (scripts/provenance/verify.ts). One failure blocks all seven. A successful stage run or a
 * visible attestation is not enough. The result holds for the printed stage ids only.
 */
import { execSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { isMain } from './main-module.ts';
import { fetchLogEntry } from './provenance/log-entry.ts';
import {
  assertTrustedRootCurrent,
  loadTrustedRoot,
  type TrustedRoot,
} from './provenance/trusted-root.ts';
import { verifyProvenance } from './provenance/verify.ts';
import {
  assertReleaseCommit,
  assertReleaseVersion,
  CHECKOUT,
  commitId,
  expectedRelease,
  git,
  integrityOf,
  option,
  parseReleaseDigests,
  REGISTRY_OPTIONS,
  RELEASE_ORDER,
  RELEASE_WORKFLOW,
  releaseRunProblems,
  REPOSITORY,
  sha512Hex,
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
  readonly stageId: string;
  /** Of the downloaded tarball, when it could be downloaded. */
  readonly integrity: string | undefined;
  readonly logIndex: number;
  /** When the attestation was signed, once it is verified. */
  readonly signedAt: Date | undefined;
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
    let integrity: string | undefined;
    let signedAt: Date | undefined;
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
      integrity = integrityOf(staged.download(stageId));
      if (integrity !== digests.packages[index]?.integrity) {
        problems.push('the staged tarball is not the checked tarball');
      }
      ({ signedAt } = verifyProvenance(
        await fetchLogEntry(logIndex, fetcher),
        { name, version: record.version, sha512: sha512Hex(integrity) },
        expected,
        trust,
      ));
    } catch (error) {
      problems.push((error as Error).message);
    }
    checks.push({ name, stageId, integrity, logIndex, signedAt, problems });
  }
  return checks;
}

/**
 * npm through the shell (it is a script on Windows); arguments are fixed or validated. It runs
 * in an empty directory, and always against the registry on which the maintainer approves.
 */
function npm<T>(command: string, read: (output: string, directory: string) => T): T {
  const cwd = mkdtempSync(join(tmpdir(), 'ys-staged-'));
  try {
    const output = execSync(`npm ${command} ${REGISTRY_OPTIONS}`, {
      cwd,
      encoding: 'utf8',
      stdio: ['inherit', 'pipe', 'inherit'],
    });
    return read(output, cwd);
  } finally {
    rmSync(cwd, { recursive: true, force: true, maxRetries: 5 });
  }
}

const stagedOnNpm: StagedPackages = {
  list(name) {
    if (!(RELEASE_ORDER as readonly string[]).includes(name)) throw new Error(`unknown ${name}`);
    return npm(`stage list ${name} --json`, (output) => JSON.parse(output) as unknown);
  },
  download(stageId) {
    if (!STAGE_ID.test(stageId)) throw new Error('invalid stage id');
    return npm(`stage download ${stageId}`, (_, directory) => {
      const [file, ...others] = readdirSync(directory);
      if (file === undefined || others.length > 0) throw new Error('npm downloaded no tarball');
      return readFileSync(join(directory, file));
    });
  },
};

/** Refuse to judge a release with its own scripts, or with others than the reviewed ones. */
function assertVerifierCheckout(verifier: string, release: string): void {
  if (verifier === release) {
    throw new Error('the verifier must come from another commit than the release it judges');
  }
  const top = git('rev-parse', '--show-toplevel');
  if (realpathSync.native(top) !== realpathSync.native(CHECKOUT)) {
    throw new Error(`${CHECKOUT} is not a git checkout of its own`);
  }
  const head = git('rev-parse', 'HEAD');
  if (head !== verifier) throw new Error(`this verifier is at ${head}, expected ${verifier}`);
  const changes = git('status', '--porcelain', '--untracked-files=normal');
  if (changes !== '') throw new Error(`this verifier has local changes:\n${changes}`);
}

async function main(): Promise<void> {
  const file = (name: string): string => {
    const path = option(name);
    if (path === undefined) throw new Error(`--${name} <file> is required`);
    return readFileSync(path, 'utf8');
  };
  const commit = commitId(option('commit'), '--commit');
  const verifier = commitId(option('verifier'), '--verifier');
  assertVerifierCheckout(verifier, commit);
  const digests = parseReleaseDigests(file('digests'));
  const record = parseStageRecord(file('record'));
  assertReleaseCommit(record.version, commit);
  const runProblems = await releaseRunProblems(record.runId, record.version, commit);
  if (runProblems.length > 0) throw new Error(runProblems.join('\n'));
  await assertTrustedRootCurrent();

  console.log(`Release   v${record.version}, commit ${commit}`);
  console.log(
    `Run       https://github.com/${REPOSITORY}/actions/runs/${String(record.runId)}/attempts/${String(record.runAttempt)} (${RELEASE_WORKFLOW})`,
  );
  console.log(`Verifier  commit ${verifier}`);
  const checks = await verifyStaged(digests, record, commit, stagedOnNpm, loadTrustedRoot());
  for (const { name, stageId, integrity, logIndex, signedAt, problems } of checks) {
    console.log(`\n${name}: ${problems.length === 0 ? 'verified' : 'REJECTED'}`);
    for (const problem of problems) console.log(`  ${problem}`);
    console.log(`  stage id   ${stageId}`);
    console.log(`  integrity  ${integrity ?? 'unknown'}`);
    console.log(`  log index  ${String(logIndex)}, signed ${signedAt?.toISOString() ?? 'unknown'}`);
  }
  if (checks.some((check) => check.problems.length > 0)) {
    console.log('\nBLOCKED: approve none of the seven packages. See RELEASING.md, "Recovery".');
    process.exitCode = 1;
    return;
  }
  console.log(`\nAll seven staged packages of ${record.version} passed every check.`);
  console.log('Approve exactly these stage ids, right away. Run this again after any delay.');
}

if (isMain(import.meta.url)) {
  await main();
}

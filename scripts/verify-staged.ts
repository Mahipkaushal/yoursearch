/**
 * The maintainer's check before approving a staged release on npmjs.com
 * (docs/reviews/M5_S3_RELEASE_READINESS_PLAN.md section 6.7). It only reads; it never approves:
 *
 *   node scripts/verify-staged.ts --verifier <commit> --commit <commit>
 *     --digests <file> --record <file> --approval <new file>
 *
 * It runs from a separate clone at the pinned commit `--verifier`, never from the release
 * (pinned-verifier.ts explains why).
 *
 * `--commit` is the release commit as the maintainer noted it when tagging. `--digests` holds
 * the digests from the summary of the release run's `verify` job, `--record` the stage record
 * from the summary of its `publish` job. Needs an npm login for `npm stage list` and
 * `npm stage download`, and the release tag in the clone.
 *
 * Every package must have exactly one pending staged version, the recorded one, whose tarball
 * is byte for byte the checked tarball and has complete, valid provenance for this release
 * (scripts/provenance/verify.ts). One failure blocks all seven. A successful stage run or a
 * visible attestation is not enough. The result holds for the printed stage ids only. They are
 * written to `--approval`, which verify-published.ts needs after the approval.
 */
import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';

import { isMain } from './main-module.ts';
import { tarballProblems } from './package-manifest.ts';
import {
  assertVerifierCheckout,
  listStaged,
  npm,
  parseStageRecord,
  type ApprovalRecord,
  type StageRecord,
} from './pinned-verifier.ts';
import { fetchLogEntry } from './provenance/log-entry.ts';
import {
  assertTrustedRootCurrent,
  loadTrustedRoot,
  type TrustedRoot,
} from './provenance/trusted-root.ts';
import { verifyProvenance } from './provenance/verify.ts';
import {
  assertReleaseCommit,
  CHECKOUT,
  commitId,
  expectedRelease,
  integrityOf,
  option,
  parseReleaseDigests,
  RELEASE_WORKFLOW,
  releaseRunProblems,
  REPOSITORY,
  sha512Hex,
  type ReleaseDigests,
} from './release-common.ts';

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
      const tarball = staged.download(stageId);
      integrity = integrityOf(tarball);
      if (integrity !== digests.packages[index]?.integrity) {
        problems.push('the staged tarball is not the checked tarball');
      }
      ({ signedAt } = verifyProvenance(
        await fetchLogEntry(logIndex, fetcher),
        { name, version: record.version, sha512: sha512Hex(integrity) },
        expected,
        trust,
      ));
      problems.push(...tarballProblems(name, record.version, tarball));
    } catch (error) {
      problems.push((error as Error).message);
    }
    checks.push({ name, stageId, integrity, logIndex, signedAt, problems });
  }
  return checks;
}

const stagedOnNpm: StagedPackages = {
  list: listStaged,
  // The id comes from the stage record, whose parser accepts only a UUID.
  download(stageId) {
    return npm(`stage download ${stageId}`, (_, directory) => {
      const [file, ...others] = readdirSync(directory);
      if (file === undefined || others.length > 0) throw new Error('npm downloaded no tarball');
      return readFileSync(join(directory, file));
    });
  },
};

/**
 * The path for the approval record: a new file, outside the clone, which must stay unchanged.
 * The real folders are compared, because the clone can also be named through a link, or on
 * Windows in other letter case. On macOS the whole temporary folder is behind a link.
 */
function newApprovalFile(): string {
  const path = option('approval');
  if (path === undefined) throw new Error('--approval <new file> is required');
  const file = resolve(path);
  if (existsSync(file)) throw new Error(`${file} exists already; name a new file`);
  const folder = dirname(file);
  if (!existsSync(folder)) throw new Error(`the folder ${folder} does not exist`);
  if (`${realpathSync.native(folder)}${sep}`.startsWith(`${realpathSync.native(CHECKOUT)}${sep}`)) {
    throw new Error('keep the approval record outside the verifier clone');
  }
  return file;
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
  const approvalFile = newApprovalFile();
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
  const approval: ApprovalRecord = {
    version: record.version,
    commit,
    verifier,
    runId: record.runId,
    runAttempt: record.runAttempt,
    packages: checks.map(({ name, stageId, integrity, logIndex }) => {
      if (integrity === undefined) throw new Error(`no digest for ${name}`);
      return { name, stageId, integrity, logIndex };
    }),
  };
  writeFileSync(approvalFile, `${JSON.stringify(approval, null, 2)}\n`, { flag: 'wx' });
  console.log(`\nAll seven staged packages of ${record.version} passed every check.`);
  console.log('Approve exactly these stage ids, right away. Run this again after any delay.');
  console.log(`Then run verify-published.ts with --approval ${approvalFile}`);
}

if (isMain(import.meta.url)) {
  await main();
}

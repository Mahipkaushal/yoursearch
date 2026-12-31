/**
 * The maintainer's check before approving a staged release on npmjs.com
 * (docs/reviews/M5_S3_RELEASE_READINESS_PLAN.md section 6.7). It only reads; it never approves:
 *
 *   node scripts/verify-staged.ts --verifier <commit> --commit <commit>
 *     --digests <file> --record <file> --save-to <folder>
 *
 * It runs from a separate clone at the pinned commit `--verifier`, never from the release
 * (pinned-verifier.ts explains why).
 *
 * `--commit` is the release commit as the maintainer noted it when tagging. `--digests` holds
 * the digests from the summary of the release run's `verify` job, `--record` the stage record
 * from the summary of its `publish` job. Needs an npm login for `npm stage list` and
 * `npm stage download`, and the release tag in the clone.
 *
 * The release workflow in that commit must be the one that was reviewed with this verifier. The
 * checks after an approval require that too, for the verifier that wrote the record.
 *
 * npm must list exactly one staging of every package, the recorded one, whose tarball is byte
 * for byte the checked tarball and has complete, valid provenance for this release
 * (scripts/provenance/verify.ts). One failure blocks all seven. A successful stage run or a
 * visible attestation is not enough. The result holds for the printed stage ids only, at the
 * printed time. npm's own word for the state of a staging is printed but not interpreted, because
 * its values are not documented: a pass does not say that npm is ready for the approval.
 *
 * Every pass writes a new approval record into the folder `--save-to`, named by version and
 * time. It never replaces an older one: that one may be what an authorization was based on.
 * verify-published.ts needs the record after the approval.
 *
 * A pass is evidence, not permission: only the maintainer can authorize an approval
 * (RELEASING.md, "Approval gates"). It also says nothing about an approval request that was
 * already sent and got no clear answer, because npm may still list that staging.
 */
import { readFileSync } from 'node:fs';

import { isMain } from './main-module.ts';
import { tarballProblems } from './package-manifest.ts';
import {
  assertReviewedWorkflow,
  assertVerifierCheckout,
  parseStageRecord,
  recordsFolder,
  saveRecord,
  stagedOnNpm,
  UNANSWERED_REQUESTS,
  type ApprovalRecord,
  type StagedPackages,
  type StageRecord,
  type Staging,
} from './pinned-verifier.ts';
import { fetchLogEntry } from './provenance/log-entry.ts';
import {
  assertTrustedRootCurrent,
  loadTrustedRoot,
  type TrustedRoot,
} from './provenance/trusted-root.ts';
import { verifyProvenance, type ExpectedRelease } from './provenance/verify.ts';
import {
  assertReleaseCommit,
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

export interface StagedCheck {
  readonly name: string;
  readonly stageId: string;
  /** What npm calls the state of the staging, when it lists one. */
  readonly npmStatus: string | null;
  /** Of the downloaded tarball, when it could be downloaded. */
  readonly integrity: string | undefined;
  readonly logIndex: number;
  /** When the attestation was signed, once it is verified. */
  readonly signedAt: Date | undefined;
  /** Empty when the package passed every check. */
  readonly problems: readonly string[];
}

/** Check one staging: the only one of its package, with the bytes `wanted` and their provenance. */
export async function checkStaging(
  { name, stageId, logIndex }: Staging,
  {
    version,
    integrity: wanted,
  }: { readonly version: string; readonly integrity: string | undefined },
  expected: ExpectedRelease,
  staged: StagedPackages,
  trust: TrustedRoot,
  fetcher: typeof fetch = fetch,
): Promise<StagedCheck> {
  const problems: string[] = [];
  let npmStatus: string | null = null;
  let integrity: string | undefined;
  let signedAt: Date | undefined;
  try {
    const items = staged.list(name);
    const listed = Array.isArray(items) ? (items as Array<Record<string, unknown>>) : [];
    if (listed.length !== 1) {
      problems.push(`npm lists ${String(listed.length)} stagings, expected exactly one`);
    }
    const [item] = listed;
    if (typeof item?.status === 'string') npmStatus = item.status;
    const staging = { id: stageId, packageName: name, version, tag: 'latest' };
    for (const [key, value] of Object.entries(staging)) {
      if (item !== undefined && item[key] !== value) {
        problems.push(`staged ${key} is ${String(item[key])}, expected ${value}`);
      }
    }
    const tarball = staged.download(stageId);
    integrity = integrityOf(tarball);
    if (integrity !== wanted) problems.push('the staged tarball is not the checked tarball');
    ({ signedAt } = verifyProvenance(
      await fetchLogEntry(logIndex, fetcher),
      { name, version, sha512: sha512Hex(integrity) },
      expected,
      trust,
    ));
    problems.push(...tarballProblems(name, version, tarball));
  } catch (error) {
    problems.push((error as Error).message);
  }
  return { name, stageId, npmStatus, integrity, logIndex, signedAt, problems };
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
  for (const [index, staging] of record.packages.entries()) {
    const wanted = { version: record.version, integrity: digests.packages[index]?.integrity };
    checks.push(await checkStaging(staging, wanted, expected, staged, trust, fetcher));
  }
  return checks;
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
  const folder = recordsFolder();
  const digests = parseReleaseDigests(file('digests'));
  const record = parseStageRecord(file('record'));
  // Before the tag, the run, the trusted root, and the packages are checked. It is the time by
  // this computer's clock and proves nothing about how fresh the answers are.
  const verifiedAt = new Date().toISOString();
  assertReleaseCommit(record.version, commit);
  assertReviewedWorkflow(commit, verifier);
  const runProblems = await releaseRunProblems(record.runId, record.version, commit);
  if (runProblems.length > 0) throw new Error(runProblems.join('\n'));
  await assertTrustedRootCurrent();

  console.log(`Release   v${record.version}, commit ${commit}`);
  console.log(
    `Run       https://github.com/${REPOSITORY}/actions/runs/${String(record.runId)}/attempts/${String(record.runAttempt)} (${RELEASE_WORKFLOW})`,
  );
  console.log(`Verifier  commit ${verifier}`);
  console.log(`Time      ${verifiedAt}, by the clock of this computer`);
  const checks = await verifyStaged(digests, record, commit, stagedOnNpm, loadTrustedRoot());
  for (const { name, stageId, npmStatus, integrity, logIndex, signedAt, problems } of checks) {
    console.log(`\n${name}: ${problems.length === 0 ? 'verified' : 'REJECTED'}`);
    for (const problem of problems) console.log(`  ${problem}`);
    console.log(`  stage id   ${stageId}`);
    console.log(`  integrity  ${integrity ?? 'unknown'}`);
    console.log(`  log index  ${String(logIndex)}, signed ${signedAt?.toISOString() ?? 'unknown'}`);
    console.log(`  on npm     ${npmStatus === null ? 'no status' : JSON.stringify(npmStatus)}`);
  }
  if (checks.some((check) => check.problems.length > 0)) {
    console.log('\nBLOCKED: approve none of the seven packages. See RELEASING.md, "Recovery".');
    console.log(`\n${UNANSWERED_REQUESTS}`);
    process.exitCode = 1;
    return;
  }
  const approval: ApprovalRecord = {
    version: record.version,
    commit,
    verifier,
    verifiedAt,
    runId: record.runId,
    runAttempt: record.runAttempt,
    packages: checks.map(({ name, stageId, integrity, logIndex, signedAt }) => {
      if (integrity === undefined || signedAt === undefined) {
        throw new Error(`no complete result for ${name}`);
      }
      return { name, stageId, integrity, logIndex, signedAt: signedAt.toISOString() };
    }),
  };
  const approvalFile = saveRecord(folder, 'approval', record.version, verifiedAt, approval);
  console.log(`\nAll seven staged packages of ${record.version} passed every check.`);
  console.log('This does NOT authorize anyone to approve or publish them.');
  console.log('What is needed for that: RELEASING.md, "Approval gates".');
  console.log(`The result holds only for the stage ids above, as checked at ${verifiedAt}.`);
  console.log(`\n${UNANSWERED_REQUESTS}\n`);
  console.log(`Evidence, not an approval; keep this file: ${approvalFile}`);
}

if (isMain(import.meta.url)) {
  await main();
}

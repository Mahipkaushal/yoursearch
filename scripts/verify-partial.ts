/**
 * The maintainer's check when an approval on npm stopped halfway, so that some of the seven
 * packages are published and the others are still staged (RELEASING.md, "Interrupted or partial
 * approval"). It only reads. **It never authorizes an approval, whatever it finds:**
 *
 *   node scripts/verify-partial.ts --verifier <commit> --commit <commit> --approval <file>
 *     --save-to <folder>
 *
 * It runs from the same clone at the same pinned commit as verify-staged.ts, which wrote the
 * record `--approval`, and needs an npm login. In this state neither verify-staged.ts nor
 * verify-published.ts can pass, because each expects all seven in one state.
 *
 * Each package must be in exactly one of two states, and pass that state's complete check:
 *
 * - published: this version is on the registry, and npm lists no staging of the package. Then
 *   everything that verify-published.ts requires of a package must hold.
 * - staged: the registry answers and does not have this version, no newer one exists, and npm
 *   lists a staging. Then everything that verify-staged.ts requires of a package must hold,
 *   with the digest, the stage id, and the log entry of the record.
 *
 * Both, neither, or an answer that is missing or has another form is a failure: an answer nobody
 * expected ends in a stop, not in a guess. npm's own word for the state of a staging is recorded
 * but not interpreted, because its values are not documented. Only a difference counts: when npm
 * does not say the same about all stagings that are left, this script cannot say why, and stops.
 *
 * **It cannot see an approval request that was sent but got no clear answer.** npm may still list
 * such a package as staged, and then this script says "staged" too. That only means that npm
 * lists the staging. It does not show that the request failed, or that it cannot still take
 * effect. Only the maintainer knows which requests were sent, so the runbook demands that
 * nothing more is approved in this release until such a package is resolved. Every run says so, whatever its result.
 *
 * Every run that examined the seven writes a new record into the folder, also when it fails. The
 * record cannot stand in for the approval record. A pass does not complete a release either:
 * that takes verify-published.ts, for all seven.
 */
import { createHash } from 'node:crypto';
import { basename } from 'node:path';

import { isMain } from './main-module.ts';
import {
  recordedRelease,
  recordsFolder,
  saveRecord,
  stagedOnNpm,
  UNANSWERED_REQUESTS,
  type ApprovalRecord,
  type StagedPackages,
} from './pinned-verifier.ts';
import { loadTrustedRoot, type TrustedRoot } from './provenance/trusted-root.ts';
import { expectedRelease, REGISTRY } from './release-common.ts';
import { get, isNewer, leftoverProblems, publishedProblems } from './verify-published.ts';
import { checkStaging } from './verify-staged.ts';

export interface PartialCheck {
  readonly name: string;
  /**
   * Which check applied. It passed only if there are no problems. "staged" means that npm lists
   * the staging, and never that no approval request for it is open.
   */
  readonly state: 'published' | 'staged' | 'unclear';
  /** What npm calls the state of the staging, when it lists one. */
  readonly npmStatus: string | null;
  /** The next three are those of the approval record. */
  readonly stageId: string;
  readonly integrity: string;
  readonly logIndex: number;
  readonly problems: readonly string[];
}

/** The versions of a package on the registry. No answer is not the same as no version. */
async function registryVersions(name: string, fetcher: typeof fetch): Promise<string[]> {
  const answer = await get(`${REGISTRY}/${name.replace('/', '%2f')}`, fetcher);
  const { versions } = (await answer.json()) as { versions?: unknown };
  if (typeof versions !== 'object' || versions === null || Array.isArray(versions)) {
    throw new Error('the registry did not list the versions');
  }
  return Object.keys(versions);
}

export async function verifyPartial(
  approval: ApprovalRecord,
  staged: StagedPackages,
  trust: TrustedRoot,
  fetcher: typeof fetch = fetch,
): Promise<PartialCheck[]> {
  const { version, commit, runId, runAttempt } = approval;
  const expected = expectedRelease(version, commit, runId, runAttempt);
  const checks: PartialCheck[] = [];
  for (const item of approval.packages) {
    const { name, stageId, integrity, logIndex } = item;
    const problems: string[] = [];
    let state: PartialCheck['state'] = 'unclear';
    let npmStatus: string | null = null;
    try {
      const listed = staged.list(name);
      if (!Array.isArray(listed)) throw new Error('npm did not list the staged versions');
      const status = (listed[0] as { status?: unknown } | null | undefined)?.status;
      if (typeof status === 'string') npmStatus = status;
      const versions = await registryVersions(name, fetcher);
      const isLive = versions.includes(version);
      if (isLive && listed.length > 0) {
        problems.push(`${version} is on the registry`, ...leftoverProblems(listed, stageId));
      } else if (isLive) {
        state = 'published';
        const wanted = { name, version, integrity, logIndex };
        problems.push(...(await publishedProblems(wanted, expected, trust, fetcher)));
      } else if (listed.length > 0) {
        state = 'staged';
        const newer = versions.filter((other) => isNewer(other, version));
        if (newer.length > 0) problems.push(`there is a newer version: ${newer.join(', ')}`);
        const wanted = { version, integrity };
        const check = await checkStaging(item, wanted, expected, staged, trust, fetcher);
        problems.push(...check.problems);
      } else {
        problems.push(`${version} is not on the registry, and npm lists no staging`);
      }
    } catch (error) {
      problems.push((error as Error).message);
    }
    checks.push({ name, state, npmStatus, stageId, integrity, logIndex, problems });
  }
  const statuses = new Set(
    checks.filter((check) => check.state === 'staged').map((check) => check.npmStatus),
  );
  if (statuses.size < 2) return checks;
  const different = `npm describes the stagings differently: ${[...statuses].map((status) => JSON.stringify(status)).join(', ')}`;
  return checks.map((check) =>
    check.state === 'staged' ? { ...check, problems: [...check.problems, different] } : check,
  );
}

async function main(): Promise<void> {
  // Before any check, those of the tag, the run, and the trusted root included. It is the time
  // by this computer's clock and proves nothing about how fresh the answers are.
  const checkedAt = new Date().toISOString();
  // Only a record by this same verifier: no other one may take over in the middle.
  const { approval, bytes, file, verifier } = await recordedRelease();
  const folder = recordsFolder();
  const { version, commit, runId, runAttempt } = approval;
  console.log(`Time      ${checkedAt}, by the clock of this computer`);

  const checks = await verifyPartial(approval, stagedOnNpm, loadTrustedRoot());
  for (const { name, state, npmStatus, stageId, integrity, logIndex, problems } of checks) {
    const shown = state === 'staged' ? 'listed as staged' : state;
    console.log(`\n${name}@${version}: ${problems.length === 0 ? `${shown}, verified` : 'FAILED'}`);
    for (const problem of problems) console.log(`  ${problem}`);
    console.log(`  stage id   ${stageId}`);
    console.log(`  integrity  ${integrity}`);
    console.log(`  log index  ${String(logIndex)}`);
    if (npmStatus !== null) console.log(`  on npm     ${JSON.stringify(npmStatus)}`);
  }
  const failed = checks.filter((check) => check.problems.length > 0).length;
  const live = checks.filter((check) => check.state === 'published').length;
  const passed = failed === 0 && live > 0 && live < checks.length;
  const recordFile = saveRecord(folder, 'partial', version, checkedAt, {
    note: 'Evidence only. It authorizes no approval and no publication. "staged" means that npm lists the staging, not that no approval request is open.',
    passed,
    version,
    commit,
    verifier,
    checkedAt,
    runId,
    runAttempt,
    approvalRecord: {
      file: basename(file),
      sha256: createHash('sha256').update(bytes).digest('hex'),
      verifiedAt: approval.verifiedAt,
    },
    packages: checks,
  });

  if (passed) {
    console.log(
      `\nAll seven packages of ${version} are as recorded: ${String(live)} published, ${String(checks.length - live)} still listed as staged.`,
    );
    console.log('This is NOT a complete release.');
    console.log('This does NOT authorize anyone to approve or publish the rest.');
    console.log('What comes next: RELEASING.md, "Interrupted or partial approval".');
    console.log(`The result holds only for the packages above, as checked at ${checkedAt}.`);
  } else {
    process.exitCode = 1;
    if (failed > 0) {
      console.log(
        `\nSTOP: ${String(failed)} of seven packages failed. Approve nothing more in this release.`,
      );
    } else if (live === 0) {
      console.log(
        '\nSTOP: nothing is published, so this is no partial approval. Approve none of the seven.',
      );
    } else {
      console.log('\nSTOP: all seven are published. Only verify-published.ts can verify that.');
    }
    console.log('See RELEASING.md, "Interrupted or partial approval".');
  }
  console.log(`\n${UNANSWERED_REQUESTS}\n`);
  console.log(`Evidence, not an approval; keep this file: ${recordFile}`);
}

if (isMain(import.meta.url)) {
  await main();
}

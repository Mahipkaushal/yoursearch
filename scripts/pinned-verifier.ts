/**
 * What the maintainer's checks of a release share: verify-staged.ts before the approval on npm,
 * verify-published.ts after it, and verify-partial.ts when an approval stopped halfway. Also
 * check-assessment.ts, which reads what the maintainer wrote about requests of other versions.
 *
 * The release must not bring its own verifier, or a tampered release could approve itself. So
 * all run from a separate clone (RELEASING.md, "The verifier clone") at a commit that was
 * reviewed before the release, named by `--verifier`, and never at the release commit. They
 * import nothing but Node.js and the files next to them, so that clone needs no installation.
 * The checkout is examined here, but that only catches mistakes, because a tampered script could
 * skip it. The protection is that the maintainer keeps the verifier's commit id outside GitHub
 * and checks out exactly that.
 *
 * The approval record connects the checks. The first one writes it, only after all seven
 * packages passed. It says which stagings passed, and when: their ids, bytes, and log entries.
 * It is evidence. It approves nothing and allows no approval: only the maintainer can do that.
 */
import { execSync } from 'node:child_process';
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';

import { assertTrustedRootCurrent } from './provenance/trusted-root.ts';
import {
  assertReleaseCommit,
  assertReleaseVersion,
  CHECKOUT,
  commitId,
  git,
  option,
  REGISTRY_OPTIONS,
  RELEASE_ORDER,
  RELEASE_WORKFLOW,
  releaseRunProblems,
} from './release-common.ts';

export const STAGE_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const INTEGRITY = /^sha512-[A-Za-z0-9+/]{86}==$/;

/** Refuse to judge a release with its own scripts, or with others than the reviewed ones. */
export function assertVerifierCheckout(verifier: string, release: string): void {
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

/**
 * Require that the release workflow in the release commit is, byte for byte, the one at the
 * commit of `verifier`, which was reviewed with it. The provenance names the commit from which
 * the workflow ran, but not what the workflow does there. A changed one needs a review first,
 * and then a verifier commit that contains it (RELEASING.md, "The verifier clone").
 *
 * Every check requires this itself. An approval record is a plain file, so it is no proof that
 * verify-staged.ts ran. `verifier` is the one that checked the stagings, and not always the one
 * that runs now: a newer one may come with a newer workflow. It must be a commit, because Git
 * would also list the files of a bare tree, which nobody checks out or reviews. But any commit
 * with the same workflow passes. That it is the reviewed one, only the maintainer's note shows.
 *
 * This covers that one file. It says nothing about the scripts and sources of the release that
 * the workflow builds and runs: somebody has to read those changes.
 */
export function assertReviewedWorkflow(release: string, verifier: string): void {
  const type = git('cat-file', '-t', verifier);
  if (type !== 'commit') throw new Error(`the verifier ${verifier} is a ${type}, not a commit`);
  const [reviewed, released] = [verifier, release].map((commit) =>
    git('ls-tree', '--full-tree', commit, '--', RELEASE_WORKFLOW),
  );
  if (reviewed === '') throw new Error(`the verifier ${verifier} has no ${RELEASE_WORKFLOW}`);
  if (released !== reviewed) {
    throw new Error(
      `${RELEASE_WORKFLOW} of the release is not the one that was reviewed with the verifier ${verifier}. See RELEASING.md, "The verifier clone".`,
    );
  }
}

/**
 * npm through the shell (it is a script on Windows); arguments are fixed or validated. It runs
 * in an empty directory, and always against the registry on which the maintainer approves.
 */
export function npm<T>(command: string, read: (output: string, directory: string) => T): T {
  const cwd = mkdtempSync(join(tmpdir(), 'ys-verifier-'));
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

/** The answer of `npm stage list <name> --json`: every staged version of the package. */
export function listStaged(name: string): unknown {
  if (!(RELEASE_ORDER as readonly string[]).includes(name)) throw new Error(`unknown ${name}`);
  return npm(`stage list ${name} --json`, (output) => JSON.parse(output) as unknown);
}

/**
 * What none of the checks can see: verify-staged.ts and verify-partial.ts print it with every
 * result, and verify-published.ts with a failure. npm documents no answer that shows an approval
 * request whose own answer never came, so no result here may be read as one. The stop is a rule
 * for the maintainer (RELEASING.md, "Requests without a clear answer").
 *
 * A script checks one version. It knows neither whether a request of that version is open nor
 * anything about other versions, so it cannot tell an affected release from another one. The
 * text therefore names both cases. Only the first one is a stop: whether an open request also
 * blocks other versions is not decided, and this must not read as if it were, in either way.
 */
export const UNANSWERED_REQUESTS = [
  'LIMIT: no script can see an approval request that got no clear answer (UNKNOWN).',
  'A listed staging, its status, or a missing version does not settle such a request.',
  'If one is open in this release: approve nothing more in it, and never repeat the request.',
  'If one is open in another version: this result does not cover it. Assess it for this release.',
  'See RELEASING.md, "Requests without a clear answer".',
].join('\n');

/** The two read-only npm commands that the checks use. */
export interface StagedPackages {
  /** The answer of `npm stage list <name> --json`. */
  list(name: string): unknown;
  download(stageId: string): Uint8Array;
}

export const stagedOnNpm: StagedPackages = {
  list: listStaged,
  // The id comes from a record, whose parser accepts only a UUID.
  download(stageId) {
    return npm(`stage download ${stageId}`, (_, directory) => {
      const [file, ...others] = readdirSync(directory);
      if (file === undefined || others.length > 0) throw new Error('npm downloaded no tarball');
      return readFileSync(join(directory, file));
    });
  },
};

/** The staging of one package: what the `publish` job recorded, and what is approved. */
export interface Staging {
  readonly name: string;
  readonly stageId: string;
  readonly logIndex: number;
}

/** What the `publish` job of release.yml writes to its summary. */
export interface StageRecord {
  readonly version: string;
  readonly runId: number;
  readonly runAttempt: number;
  readonly packages: readonly Staging[];
}

/** The stagings that passed the check before the approval. It is no permission to approve. */
export interface ApprovalRecord extends StageRecord {
  /** The release commit, as the maintainer noted it. */
  readonly commit: string;
  /** The commit of the verifier that checked them. */
  readonly verifier: string;
  /**
   * When that check started, in UTC. It comes from the clock of the computer that ran it, so it
   * helps to follow the procedure and proves nothing.
   */
  readonly verifiedAt: string;
  readonly packages: ReadonlyArray<
    Staging & {
      readonly integrity: string;
      /** When the provenance was signed, by the log entry that was verified. */
      readonly signedAt: string;
    }
  >;
}

/** A time exactly as `Date.toISOString` writes it. */
export const isUtcTime = (value: unknown): value is string =>
  typeof value === 'string' &&
  !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString() === value;

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

export function parseStageRecord(text: string, what = 'stage record'): StageRecord {
  const record = JSON.parse(text) as Partial<StageRecord>;
  assertReleaseVersion(record.version);
  if (!isCount(record.runId) || !isCount(record.runAttempt)) {
    throw new Error(`the ${what} names no release run`);
  }
  const packages = record.packages ?? [];
  if (JSON.stringify(packages.map((item) => item.name)) !== JSON.stringify(RELEASE_ORDER)) {
    throw new Error(`the ${what} does not list exactly the seven packages`);
  }
  for (const { name, stageId, logIndex } of packages) {
    if (!STAGE_ID.test(stageId) || !isCount(logIndex)) {
      throw new Error(`the ${what} has no valid entry for ${name}`);
    }
  }
  if (new Set(packages.map((item) => item.stageId)).size !== packages.length) {
    throw new Error(`the ${what} names one staging twice`);
  }
  return record as StageRecord;
}

export function parseApprovalRecord(text: string): ApprovalRecord {
  const record = parseStageRecord(text, 'approval record') as ApprovalRecord;
  commitId(record.commit, 'the commit of the approval record');
  commitId(record.verifier, 'the verifier of the approval record');
  if (!isUtcTime(record.verifiedAt)) {
    throw new Error('the approval record does not say when the stagings were verified');
  }
  for (const { name, integrity, signedAt } of record.packages) {
    if (!INTEGRITY.test(integrity)) {
      throw new Error(`the approval record has no digest for ${name}`);
    }
    if (!isUtcTime(signedAt)) {
      throw new Error(`the approval record has no signing time for ${name}`);
    }
  }
  return record;
}

/** The release that the approval record `--approval` names. */
export interface RecordedRelease {
  readonly approval: ApprovalRecord;
  /** The bytes of that file, as they were read. */
  readonly bytes: Uint8Array;
  readonly file: string;
  readonly verifier: string;
}

/**
 * What must hold before a package is compared with the approval record: the pinned checkout, a
 * complete record for `--commit`, the tag, the reviewed release workflow, the release run, and a
 * current trusted root. The record must be by the verifier `writtenBy`, which is this one unless
 * the caller names another. That one's commit must be in the clone.
 */
export async function recordedRelease(writtenBy?: string): Promise<RecordedRelease> {
  const commit = commitId(option('commit'), '--commit');
  const verifier = commitId(option('verifier'), '--verifier');
  assertVerifierCheckout(verifier, commit);
  const file = option('approval');
  if (file === undefined) throw new Error('--approval <file> is required');
  const bytes = readFileSync(file);
  const approval = parseApprovalRecord(bytes.toString('utf8'));
  const { version, runId, runAttempt } = approval;
  if (approval.commit !== commit) {
    throw new Error(`the approval record is for commit ${approval.commit}, expected ${commit}`);
  }
  const author = writtenBy ?? verifier;
  if (approval.verifier !== author || approval.verifier === commit) {
    throw new Error(`the approval record is by verifier ${approval.verifier}, expected ${author}`);
  }
  assertReleaseCommit(version, commit);
  assertReviewedWorkflow(commit, approval.verifier);
  const runProblems = await releaseRunProblems(runId, version, commit);
  if (runProblems.length > 0) throw new Error(runProblems.join('\n'));
  await assertTrustedRootCurrent();

  console.log(`Release   v${version}, commit ${commit}`);
  console.log(`Run       ${String(runId)}, attempt ${String(runAttempt)}`);
  console.log(`Verifier  commit ${verifier}`);
  console.log(
    `Record    stagings verified at ${approval.verifiedAt} by commit ${approval.verifier}`,
  );
  return { approval, bytes, file, verifier };
}

/**
 * The folder `--save-to` for the records: outside the clone, which must stay unchanged.
 * The real folders are compared, because the clone can also be named through a link, or on
 * Windows in other letter case. On macOS the whole temporary folder is behind a link.
 */
export function recordsFolder(): string {
  const path = option('save-to');
  if (path === undefined) throw new Error('--save-to <folder> is required');
  const folder = resolve(path);
  if (statSync(folder, { throwIfNoEntry: false })?.isDirectory() !== true) {
    throw new Error(`the folder ${folder} does not exist`);
  }
  if (`${realpathSync.native(folder)}${sep}`.startsWith(`${realpathSync.native(CHECKOUT)}${sep}`)) {
    throw new Error('keep the approval records outside the verifier clone');
  }
  return folder;
}

/** Write a record to a new file, and return its path. An existing file is an error. */
export function saveRecord(
  folder: string,
  kind: 'approval' | 'partial',
  version: string,
  time: string,
  record: object,
): string {
  // Windows allows no colon in a file name.
  const file = join(folder, `${kind}-${version}-${time.replaceAll(':', '-')}.json`);
  writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`, { flag: 'wx' });
  return file;
}

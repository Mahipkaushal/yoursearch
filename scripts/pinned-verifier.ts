/**
 * What the maintainer's two checks of a release share: verify-staged.ts before the approval on
 * npm, and verify-published.ts after it.
 *
 * The release must not bring its own verifier, or a tampered release could approve itself. So
 * both run from a separate clone (RELEASING.md, "The verifier clone") at a commit that was
 * reviewed before the release, named by `--verifier`, and never at the release commit. They
 * import nothing but Node.js and the files next to them, so that clone needs no installation.
 * The checkout is examined here, but that only catches mistakes, because a tampered script could
 * skip it. The protection is that the maintainer keeps the verifier's commit id outside GitHub
 * and checks out exactly that.
 *
 * The approval record connects the two checks. The first one writes it, only after all seven
 * packages passed. It says which stagings may be approved: their ids, bytes, and log entries.
 */
import { execSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  assertReleaseVersion,
  CHECKOUT,
  commitId,
  git,
  REGISTRY_OPTIONS,
  RELEASE_ORDER,
} from './release-common.ts';

const STAGE_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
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

/** The stagings that passed the check before the approval. */
export interface ApprovalRecord extends StageRecord {
  /** The release commit, as the maintainer noted it. */
  readonly commit: string;
  /** The commit of the verifier that checked them. */
  readonly verifier: string;
  readonly packages: ReadonlyArray<Staging & { readonly integrity: string }>;
}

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
  for (const { name, integrity } of record.packages) {
    if (!INTEGRITY.test(integrity)) {
      throw new Error(`the approval record has no digest for ${name}`);
    }
  }
  return record;
}

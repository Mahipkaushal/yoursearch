/**
 * What the release scripts share (docs/reviews/M5_S3_RELEASE_READINESS_PLAN.md section 6): the
 * seven packages in dependency order, the digests that identify the checked tarballs, and the
 * read-only GitHub queries that tie a release run to its tag.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { ExpectedRelease } from './provenance/verify.ts';

export const REPOSITORY = 'Mahipkaushal/yoursearch';
/** GitHub's ids of the repository and its owner (https://api.github.com/repos/<repository>). */
export const REPOSITORY_ID = '1482600049';
export const OWNER_ID = '6896060';
export const RELEASE_WORKFLOW = '.github/workflows/release.yml';
/** The protected environment of the publish job. */
export const RELEASE_ENVIRONMENT = 'npm-publish';
export const REGISTRY = 'https://registry.npmjs.org';
/**
 * Makes npm use that registry for our packages whatever its configuration says. For an
 * installation, `--registry` alone does not: a registry configured for a package's scope, or for
 * the scope that the `scope` setting names, wins over it.
 */
export const REGISTRY_OPTIONS = `--registry=${REGISTRY} --@yoursearch:registry=${REGISTRY} --scope=`;

/** The published packages, each after the packages it depends on. */
export const RELEASE_ORDER = [
  '@yoursearch/core',
  '@yoursearch/config',
  '@yoursearch/adapters',
  '@yoursearch/indexing',
  '@yoursearch/runtime-browser',
  '@yoursearch/ui',
  'yoursearch',
] as const;

/** Refuse anything but a plain release version (no prerelease, no build metadata). */
export function assertReleaseVersion(version: string | undefined): string {
  if (version === undefined || !/^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/.test(version)) {
    throw new Error(`"${String(version)}" is not a release version such as 0.1.0`);
  }
  return version;
}

export interface TarballDigest {
  readonly name: string;
  readonly file: string;
  /** Hexadecimal. */
  readonly sha256: string;
  /** SHA-512 in npm's `dist.integrity` form. */
  readonly integrity: string;
}
/** `integrity.json`, and the `digests` output of the release workflow's `verify` job. */
export interface ReleaseDigests {
  readonly version: string;
  readonly packages: readonly TarballDigest[];
}

export const integrityOf = (bytes: Uint8Array): string =>
  `sha512-${createHash('sha512').update(bytes).digest('base64')}`;

export const sha512Hex = (integrity: string): string =>
  Buffer.from(integrity.replace(/^sha512-/, ''), 'base64').toString('hex');

/** The file name `pnpm pack` and `npm pack` give a package. */
export const tarballName = (name: string, version: string): string =>
  `${name.replace(/^@/, '').replace('/', '-')}-${version}.tgz`;

export function digestTarballs(dir: string, version: string): ReleaseDigests {
  return {
    version,
    packages: RELEASE_ORDER.map((name) => {
      const file = tarballName(name, version);
      const bytes = readFileSync(join(dir, file));
      return {
        name,
        file,
        sha256: createHash('sha256').update(bytes).digest('hex'),
        integrity: integrityOf(bytes),
      };
    }),
  };
}

/** Parse recorded digests, requiring exactly the seven packages in order. */
export function parseReleaseDigests(text: string): ReleaseDigests {
  const { version, packages } = JSON.parse(text) as Partial<ReleaseDigests>;
  const checked = assertReleaseVersion(version);
  if (!Array.isArray(packages) || packages.length !== RELEASE_ORDER.length) {
    throw new Error('the recorded digests do not cover exactly the seven packages');
  }
  for (const [index, name] of RELEASE_ORDER.entries()) {
    const item = packages[index] as Partial<TarballDigest> | undefined;
    if (
      item?.name !== name ||
      item.file !== tarballName(name, checked) ||
      !/^[0-9a-f]{64}$/.test(item.sha256 ?? '') ||
      !/^sha512-[A-Za-z0-9+/]{86}==$/.test(item.integrity ?? '')
    ) {
      throw new Error(`the recorded digests have no valid entry for ${name}`);
    }
  }
  return { version: checked, packages };
}

/** Differences between the tarballs in `dir` and the recorded digests. */
export function digestProblems(dir: string, digests: ReleaseDigests): string[] {
  const problems: string[] = [];
  const known = new Set(digests.packages.map((item) => item.file));
  for (const file of readdirSync(dir)) {
    if (file.endsWith('.tgz') && !known.has(file)) problems.push(`unexpected tarball ${file}`);
  }
  const present = new Set(readdirSync(dir));
  for (const { file, sha256, integrity } of digests.packages) {
    if (!present.has(file)) {
      problems.push(`missing tarball ${file}`);
      continue;
    }
    const bytes = readFileSync(join(dir, file));
    if (
      createHash('sha256').update(bytes).digest('hex') !== sha256 ||
      integrityOf(bytes) !== integrity
    ) {
      problems.push(`${file} differs from its recorded digest`);
    }
  }
  return problems;
}

/** GET a GitHub REST API path of this repository. Anonymous unless GH_TOKEN is set. */
export async function githubApi(path: string, fetcher: typeof fetch = fetch): Promise<unknown> {
  const token = process.env.GH_TOKEN;
  const response = await fetcher(`https://api.github.com/repos/${REPOSITORY}${path}`, {
    headers: {
      accept: 'application/vnd.github+json',
      ...(token === undefined || token === '' ? {} : { authorization: `Bearer ${token}` }),
    },
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`GitHub API ${path}: HTTP ${String(response.status)}`);
  return response.json();
}

/** Problems with using `runId` as the release run of `v<version>` at `commit`. */
export async function releaseRunProblems(
  runId: number,
  version: string,
  commit: string,
  fetcher: typeof fetch = fetch,
): Promise<string[]> {
  const run = (await githubApi(`/actions/runs/${String(runId)}`, fetcher)) as Record<
    string,
    unknown
  >;
  const wanted: Record<string, unknown> = {
    path: RELEASE_WORKFLOW,
    event: 'workflow_dispatch',
    head_branch: `v${version}`,
    head_sha: commit,
    status: 'completed',
    conclusion: 'success',
  };
  // The API may append the ref to the workflow path ("release.yml@refs/tags/v0.1.0").
  const actual = { ...run, path: String(run.path).split('@')[0] } as Record<string, unknown>;
  return Object.entries(wanted)
    .filter(([key, value]) => actual[key] !== value)
    .map(
      ([key, value]) =>
        `run ${String(runId)}: ${key} is ${String(actual[key])}, expected ${String(value)}`,
    );
}

/** The checkout that this script belongs to. */
export const CHECKOUT = join(dirname(fileURLToPath(import.meta.url)), '..');

export const git = (...args: string[]): string =>
  execFileSync('git', ['-C', CHECKOUT, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();

/** A full commit id. A short one could name another commit later. */
export function commitId(value: string | undefined, name: string): string {
  if (value === undefined || !/^[0-9a-f]{40}$/.test(value)) {
    throw new Error(`${name} must be a full commit id, not "${String(value)}"`);
  }
  return value;
}

/**
 * Require that the release tag points to `commit`, here and on GitHub, and that the commit is
 * on `main`. The caller must know the commit from another source than GitHub: comparing GitHub
 * with itself would not notice a tag that someone else created or moved.
 */
export function assertReleaseCommit(version: string, commit: string): void {
  const tag = `refs/tags/v${assertReleaseVersion(version)}`;
  const local = git('rev-parse', '--verify', `${tag}^{commit}`);
  // The patterns of ls-remote also match longer names that end the same way.
  const remote = new Map(
    git('ls-remote', `https://github.com/${REPOSITORY}`, tag, `${tag}^{}`)
      .split('\n')
      .map((line) => line.split('\t'))
      .map(([id, ref]) => [ref, id] as const),
  );
  // An annotated tag lists the tag object, and the commit it points to as "<tag>^{}".
  const onGitHub = remote.get(`${tag}^{}`) ?? remote.get(tag);
  if (local !== commit || onGitHub !== commit) {
    throw new Error(
      `${tag} is ${local} here and ${String(onGitHub)} on GitHub, expected ${commit}`,
    );
  }
  try {
    git('merge-base', '--is-ancestor', commit, 'refs/remotes/origin/main');
  } catch (error) {
    throw new Error(`${commit} is not on origin/main (is this clone up to date?)`, {
      cause: error,
    });
  }
}

/** The identity every attestation of a release must carry. */
export function expectedRelease(
  version: string,
  commit: string,
  runId: number,
  runAttempt?: number,
): ExpectedRelease {
  return {
    repository: REPOSITORY,
    repositoryId: REPOSITORY_ID,
    ownerId: OWNER_ID,
    workflow: RELEASE_WORKFLOW,
    ref: `refs/tags/v${version}`,
    commit,
    event: 'workflow_dispatch',
    environment: RELEASE_ENVIRONMENT,
    runId,
    ...(runAttempt === undefined ? {} : { runAttempt }),
  };
}

/** `--name value` from the command line. */
export function option(name: string, argv: readonly string[] = process.argv): string | undefined {
  const index = argv.indexOf(`--${name}`);
  if (index === -1) return undefined;
  const value = argv[index + 1];
  if (value === undefined || value.startsWith('--')) throw new Error(`--${name} needs a value`);
  return value;
}

/** A positive integer such as a workflow run id. */
export function positiveInteger(value: string | undefined, name: string): number {
  if (value === undefined || !/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new Error(`${name} must be a positive integer, not "${String(value)}"`);
  }
  return Number(value);
}

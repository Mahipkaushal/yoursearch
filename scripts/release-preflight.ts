/**
 * Release preflight: is this commit ready to be released, and is the release protected
 * (docs/reviews/M5_S3_RELEASE_READINESS_PLAN.md section 6.6)?
 *
 *   node scripts/release-preflight.ts --no-tag          version PRs (`release/*`): files only
 *   node scripts/release-preflight.ts --mode dry-run    release.yml, before the tag exists
 *   node scripts/release-preflight.ts --mode stage      release.yml, on the tag
 *
 * In `stage` mode every rule is an error. In `dry-run` mode the rules that a commit can only
 * meet later (tag, environment, version step, full CI) are warnings, and the result says what
 * the run is worth: a "release candidate" only if the version step is complete, the commit is
 * on `main`, and full CI passed on it, otherwise a "pipeline check".
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PUBLISHED } from './check-packages.ts';
import { versionModules } from './generate-versions.ts';
import { githubApi, option, RELEASE_ORDER } from './release-common.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export type Mode = 'version-pr' | 'dry-run' | 'stage';

/** What the repository's files say. */
export interface FileFacts {
  /** Package name -> manifest version. */
  readonly versions: Readonly<Record<string, string>>;
  /** Package name -> CHANGELOG.md, when it exists. */
  readonly changelogs: Readonly<Record<string, string | undefined>>;
  readonly fixedGroups: ReadonlyArray<readonly string[]>;
  readonly preMode: boolean;
  readonly pendingChangesets: readonly string[];
  readonly staleVersionModules: readonly string[];
}

/** What git and GitHub say about the commit being released. */
export interface ReleaseFacts {
  readonly refType: string;
  readonly refName: string;
  readonly onMain: boolean;
  readonly fullCiProblems: readonly string[];
  readonly environmentProblems: readonly string[];
}

export interface PreflightResult {
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
  readonly status: 'version PR' | 'pipeline check' | 'release candidate' | 'release';
}

export function preflight(mode: Mode, files: FileFacts, release?: ReleaseFacts): PreflightResult {
  /** True of every commit. */
  const always: string[] = [];
  /** True once the version step is done. */
  const versioned: string[] = [];
  /** True once the version PR is merged and full CI passed. */
  const candidate: string[] = [];
  /** True once the commit is tagged and the environment is protected. */
  const tagged: string[] = [];

  const names = [...RELEASE_ORDER].sort();
  const group = files.fixedGroups.length === 1 ? [...(files.fixedGroups[0] ?? [])].sort() : [];
  if (JSON.stringify(group) !== JSON.stringify(names)) {
    always.push('the fixed group in .changeset/config.json is not exactly the published packages');
  }
  const versions = new Set(Object.values(files.versions));
  if (versions.size !== 1 || Object.keys(files.versions).length !== names.length) {
    always.push(`package versions are not in lockstep: ${JSON.stringify(files.versions)}`);
  }
  for (const file of files.staleVersionModules) {
    always.push(`${file} does not match its package.json (run scripts/generate-versions.ts)`);
  }

  const version = [...versions][0] ?? '';
  if (!/^\d+\.\d+\.\d+$/.test(version) || version === '0.0.0') {
    versioned.push(`version ${version} is not a release version`);
  }
  for (const name of RELEASE_ORDER) {
    if (!(files.changelogs[name] ?? '').split(/\r?\n/).includes(`## ${version}`)) {
      versioned.push(`${name} has no changelog entry for ${version}`);
    }
  }
  if (files.preMode) versioned.push('Changesets is in prerelease mode (.changeset/pre.json)');
  for (const file of files.pendingChangesets) versioned.push(`pending changeset ${file}`);

  if (mode === 'version-pr') {
    return { errors: [...always, ...versioned], warnings: [], status: 'version PR' };
  }
  if (release === undefined) throw new Error(`${mode} mode needs the release facts`);
  if (!release.onMain) candidate.push('the commit is not on main');
  candidate.push(...release.fullCiProblems);
  if (release.refType !== 'tag' || release.refName !== `v${version}`) {
    tagged.push(`the ref is ${release.refType} "${release.refName}", not tag "v${version}"`);
  }
  tagged.push(...release.environmentProblems);

  if (mode === 'stage') {
    return {
      errors: [...always, ...versioned, ...candidate, ...tagged],
      warnings: [],
      status: 'release',
    };
  }
  return {
    errors: always,
    warnings: [...versioned, ...candidate, ...tagged],
    status: versioned.length + candidate.length === 0 ? 'release candidate' : 'pipeline check',
  };
}

export function readFileFacts(directory: string = root): FileFacts {
  const changesets = join(directory, '.changeset');
  const config = JSON.parse(readFileSync(join(changesets, 'config.json'), 'utf8')) as {
    fixed?: string[][];
  };
  const versions: Record<string, string> = {};
  const changelogs: Record<string, string | undefined> = {};
  for (const { dir, name } of PUBLISHED) {
    const folder = join(directory, 'packages', dir);
    versions[name] = (
      JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as { version: string }
    ).version;
    const changelog = join(folder, 'CHANGELOG.md');
    changelogs[name] = existsSync(changelog) ? readFileSync(changelog, 'utf8') : undefined;
  }
  return {
    versions,
    changelogs,
    fixedGroups: config.fixed ?? [],
    preMode: existsSync(join(changesets, 'pre.json')),
    pendingChangesets: readdirSync(changesets).filter(
      (file) => file.endsWith('.md') && file !== 'README.md',
    ),
    staleVersionModules: versionModules()
      .filter(({ file, source }) => readFileSync(file, 'utf8') !== source)
      .map(({ file }) => file),
  };
}

/**
 * Full CI (TECHNICAL_DECISIONS TD-27) on exactly this commit: a manual CI run that succeeded and
 * whose determinism job, which only the full tier runs, succeeded in the same attempt.
 */
export async function fullCiProblems(
  commit: string,
  fetcher: typeof fetch = fetch,
): Promise<string[]> {
  try {
    const { workflow_runs: runs } = (await githubApi(
      `/actions/workflows/ci.yml/runs?event=workflow_dispatch&status=success&per_page=50&head_sha=${commit}`,
      fetcher,
    )) as { workflow_runs: ReadonlyArray<{ id: number; run_attempt: number; head_sha: string }> };
    for (const run of runs) {
      if (run.head_sha !== commit) continue;
      const { jobs } = (await githubApi(
        `/actions/runs/${String(run.id)}/attempts/${String(run.run_attempt)}/jobs?per_page=100`,
        fetcher,
      )) as { jobs: ReadonlyArray<{ name: string; conclusion: string | null }> };
      const comparison = jobs.find((job) => job.name === 'validate / cross-platform determinism');
      if (comparison?.conclusion === 'success') return [];
    }
    return [`no successful full CI run on ${commit}`];
  } catch (error) {
    return [`cannot check full CI: ${(error as Error).message}`];
  }
}

/** The protections of the publishing environment (plan section 6.10, M-5). */
export async function environmentProblems(fetcher: typeof fetch = fetch): Promise<string[]> {
  const name = 'npm-publish';
  try {
    const environment = (await githubApi(`/environments/${name}`, fetcher)) as {
      can_admins_bypass?: boolean;
      protection_rules?: ReadonlyArray<{ type: string; reviewers?: readonly unknown[] }>;
      deployment_branch_policy?: { custom_branch_policies?: boolean } | null;
    };
    const problems: string[] = [];
    const reviewers = environment.protection_rules?.find(
      (rule) => rule.type === 'required_reviewers',
    )?.reviewers;
    if ((reviewers ?? []).length === 0) problems.push(`${name} has no required reviewer`);
    if (environment.can_admins_bypass !== false) {
      problems.push(`${name} lets administrators bypass its protection`);
    }
    const policies =
      environment.deployment_branch_policy?.custom_branch_policies === true
        ? (
            (await githubApi(`/environments/${name}/deployment-branch-policies`, fetcher)) as {
              branch_policies: ReadonlyArray<{ name: string; type?: string }>;
            }
          ).branch_policies
        : [];
    if (policies.length !== 1 || policies[0]?.name !== 'v*' || policies[0].type !== 'tag') {
      problems.push(`${name} is not limited to v* tags`);
    }
    return problems;
  } catch (error) {
    return [`cannot check the ${name} environment: ${(error as Error).message}`];
  }
}

function isOnMain(): boolean {
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', 'HEAD', 'origin/main'], {
      cwd: root,
      stdio: 'ignore',
    });
    return true;
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  const requested = process.argv.includes('--no-tag') ? 'version-pr' : option('mode');
  if (requested !== 'version-pr' && requested !== 'dry-run' && requested !== 'stage') {
    throw new Error('use --no-tag, --mode dry-run, or --mode stage');
  }
  let release: ReleaseFacts | undefined;
  if (requested !== 'version-pr') {
    const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' });
    const [ci, environment] = await Promise.all([
      fullCiProblems(commit.trim()),
      environmentProblems(),
    ]);
    release = {
      refType: process.env.GITHUB_REF_TYPE ?? 'unknown',
      refName: process.env.GITHUB_REF_NAME ?? 'unknown',
      onMain: isOnMain(),
      fullCiProblems: ci,
      environmentProblems: environment,
    };
  }
  const { errors, warnings, status } = preflight(requested, readFileFacts(), release);
  const onActions = process.env.GITHUB_ACTIONS === 'true';
  for (const warning of warnings)
    console.log(`${onActions ? '::warning::' : 'warning: '}${warning}`);
  for (const error of errors) console.log(`${onActions ? '::error::' : 'error: '}${error}`);
  const verdict = errors.length === 0 ? `Preflight passed: ${status}.` : 'Preflight failed.';
  console.log(verdict);
  if (process.env.GITHUB_STEP_SUMMARY !== undefined) {
    const list = [...errors, ...warnings].map((item) => `- ${item}\n`).join('');
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### ${verdict}\n\n${list}\n`);
  }
  if (errors.length > 0) process.exitCode = 1;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}

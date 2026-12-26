/**
 * Installs a published release in a new project and uses its CLI (release-verify.yml):
 *
 *   node scripts/check-published-install.ts --version <version> --commit <release commit>
 *     --run <release run id> --digests <file>
 *
 * **This is not the verification of the release.** It runs from `main`, so with code that the
 * release could have changed. The verification is verify-published.ts, from the pinned verifier
 * clone, and it comes first. This only shows that the seven packages install from the registry
 * and work, that npm installs the recorded bytes, and that `npm audit signatures` accepts them.
 *
 * Because the workflow then runs code of the packages, it installs nothing unless all seven pass
 * the same provenance check first.
 */
import { execSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { runCli } from './check-packages.ts';
import { isMain } from './main-module.ts';
import { assertTrustedRootCurrent, loadTrustedRoot } from './provenance/trusted-root.ts';
import {
  assertReleaseCommit,
  assertReleaseVersion,
  commitId,
  expectedRelease,
  option,
  parseReleaseDigests,
  positiveInteger,
  REGISTRY,
  REGISTRY_OPTIONS,
  RELEASE_ORDER,
  releaseRunProblems,
  type ReleaseDigests,
} from './release-common.ts';
import { publishedProblems } from './verify-published.ts';

/**
 * npm options for installing a release made minutes ago: third-party dependencies keep the
 * repository's 7-day rule (TD-02), and only the seven packages are exempt from it.
 */
export function installOptions(now: Date = new Date()): string {
  const before = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
  return [
    '--no-audit',
    '--no-fund',
    '--ignore-scripts',
    `--before=${before}`,
    ...RELEASE_ORDER.map((name) => `--min-release-age-exclude=${name}`),
  ].join(' ');
}

/** Differences between what npm installed, by its lockfile, and the recorded digests. */
export function installedProblems(lockfile: unknown, digests: ReleaseDigests): string[] {
  const { packages = {} } = (lockfile ?? {}) as {
    packages?: Record<string, { resolved?: string; integrity?: string }>;
  };
  const problems: string[] = [];
  for (const { name, integrity } of digests.packages) {
    const copies = Object.entries(packages).filter(([path]) =>
      `/${path}`.endsWith(`/node_modules/${name}`),
    );
    if (copies.length !== 1) {
      problems.push(`${name} is installed ${String(copies.length)} times, expected once`);
    }
    for (const [, copy] of copies) {
      if (copy.integrity !== integrity || copy.resolved?.startsWith(`${REGISTRY}/`) !== true) {
        problems.push(`npm installed another ${name} than the recorded one`);
      }
    }
  }
  return problems;
}

/** Install all seven from the registry, check their signatures, and use the CLI. */
function installProblems(digests: ReleaseDigests): string[] {
  const { version } = digests;
  const project = mkdtempSync(join(tmpdir(), 'ys-verify-published-'));
  const npm = (command: string): void => {
    execSync(`npm ${command} ${REGISTRY_OPTIONS}`, { cwd: project, stdio: 'inherit' });
  };
  try {
    writeFileSync(
      join(project, 'package.json'),
      `${JSON.stringify({ name: 'verify-published', private: true, type: 'module' }, null, 2)}\n`,
    );
    const specs = RELEASE_ORDER.map((name) => `${name}@${version}`).join(' ');
    npm(`install ${installOptions()} ${specs}`);
    const lockfile = readFileSync(join(project, 'package-lock.json'), 'utf8');
    const problems = installedProblems(JSON.parse(lockfile), digests);
    if (problems.length > 0) return problems;
    npm('audit signatures');
    return runCli(project, version);
  } catch (error) {
    return [`registry installation: ${(error as Error).message}`];
  } finally {
    rmSync(project, { recursive: true, force: true, maxRetries: 5 });
  }
}

async function main(): Promise<void> {
  const version = assertReleaseVersion(option('version'));
  const runId = positiveInteger(option('run'), '--run');
  const path = option('digests');
  if (path === undefined) throw new Error('--digests <file> is required');
  const commit = commitId(option('commit'), '--commit');
  assertReleaseCommit(version, commit);
  // The digests come from the run's artifact, so establish first that it is the release run.
  const runProblems = await releaseRunProblems(runId, version, commit);
  if (runProblems.length > 0) throw new Error(runProblems.join('\n'));
  const digests = parseReleaseDigests(readFileSync(path, 'utf8'));
  if (digests.version !== version) throw new Error(`the digests are for ${digests.version}`);
  await assertTrustedRootCurrent();

  const trust = loadTrustedRoot();
  const expected = expectedRelease(version, commit, runId);
  const problems: string[] = [];
  for (const { name, integrity } of digests.packages) {
    // The approved log entries are known only to the maintainer's check.
    const item = { name, version, integrity, logIndex: undefined };
    const found = await publishedProblems(item, expected, trust);
    console.log(`${name}@${version}: ${found.length === 0 ? 'ok' : 'FAILED'}`);
    problems.push(...found.map((problem) => `${name}: ${problem}`));
  }
  if (problems.length === 0) {
    // The packages and their dependencies do not need the workflow's token.
    delete process.env.GH_TOKEN;
    problems.push(...installProblems(digests));
  } else {
    problems.push('nothing was installed, because the checks above failed');
  }
  if (problems.length > 0) {
    console.error(`Installation check failed: ${String(problems.length)} problem(s)`);
    for (const problem of problems) console.error(`  ${problem}`);
    process.exitCode = 1;
    return;
  }
  console.log(`The seven packages of ${version} install from the registry and work.`);
  console.log('This does not verify the release: run verify-published.ts from the verifier clone.');
}

if (isMain(import.meta.url)) {
  await main();
}

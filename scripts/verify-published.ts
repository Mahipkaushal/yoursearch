/**
 * Checks a release on the npm registry, after its staged packages were approved
 * (docs/reviews/M5_S3_RELEASE_READINESS_PLAN.md section 6.8). Read-only:
 *
 *   node scripts/verify-published.ts --version <version> --commit <release commit>
 *     --run <release run id> --digests <file>
 *
 * For each of the seven packages, the registry must serve the checked bytes (its tarball and
 * its `dist.integrity` equal the digest the release run recorded), exact internal versions,
 * `latest`, and an SLSA provenance attestation that passes the same complete verification as
 * before the approval (scripts/provenance/verify.ts). Only if all seven pass, a fresh project
 * installs them from the registry, confirms that npm installed the same bytes, runs
 * `npm audit signatures`, and uses the CLI. So nothing of a package that failed is executed.
 * `npm audit signatures` does not report missing provenance, so it never replaces the checks.
 *
 * Missing or invalid provenance is a release verification failure and is never waived
 * (TECHNICAL_DECISIONS TD-31); see RELEASING.md, "Recovery".
 */
import { execSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  manifestProblems,
  PUBLISHED,
  readTarball,
  runCli,
  type Manifest,
} from './check-packages.ts';
import { isMain } from './main-module.ts';
import {
  assertTrustedRootCurrent,
  loadTrustedRoot,
  type TrustedRoot,
} from './provenance/trusted-root.ts';
import { bundleLogEntry, verifyProvenance, type ExpectedRelease } from './provenance/verify.ts';
import {
  assertReleaseCommit,
  assertReleaseVersion,
  commitId,
  expectedRelease,
  integrityOf,
  option,
  parseReleaseDigests,
  positiveInteger,
  REGISTRY,
  REGISTRY_OPTIONS,
  RELEASE_ORDER,
  releaseRunProblems,
  sha512Hex,
  type ReleaseDigests,
} from './release-common.ts';

const PROVENANCE = 'https://slsa.dev/provenance/v1';

async function get(url: string, fetcher: typeof fetch): Promise<Response> {
  const response = await fetcher(url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`${url}: HTTP ${String(response.status)}`);
  return response;
}

/** Problems with one published package. */
export async function publishedProblems(
  name: string,
  digests: ReleaseDigests,
  expected: ExpectedRelease,
  trust: TrustedRoot,
  fetcher: typeof fetch = fetch,
): Promise<string[]> {
  const { version } = digests;
  const problems: string[] = [];
  const attempt = async (check: () => Promise<void>): Promise<void> => {
    try {
      await check();
    } catch (error) {
      problems.push((error as Error).message);
    }
  };
  const escaped = name.replace('/', '%2f');
  await attempt(async () => {
    const document = (await (await get(`${REGISTRY}/${escaped}`, fetcher)).json()) as {
      'dist-tags'?: Record<string, string>;
      versions?: Record<string, { dist?: { integrity?: string; tarball?: string } }>;
    };
    const latest = document['dist-tags']?.latest;
    if (latest !== version) problems.push(`latest is ${String(latest)}, expected ${version}`);
    const dist = document.versions?.[version]?.dist;
    if (dist?.tarball === undefined) throw new Error(`${version} is not on the registry`);
    if (!dist.tarball.startsWith(`${REGISTRY}/`)) throw new Error('unexpected tarball location');

    const tarball = Buffer.from(await (await get(dist.tarball, fetcher)).arrayBuffer());
    const recorded = digests.packages.find((item) => item.name === name)?.integrity;
    const integrity = integrityOf(tarball);
    if (dist.integrity !== recorded) {
      problems.push('dist.integrity differs from the digest the release recorded');
    }
    if (integrity !== recorded) problems.push('the published tarball is not the checked tarball');

    await attempt(async () => {
      const answer = (await (
        await get(`${REGISTRY}/-/npm/v1/attestations/${escaped}@${version}`, fetcher)
      ).json()) as { attestations?: ReadonlyArray<{ predicateType?: string; bundle?: unknown }> };
      // npm's own publish attestation is served too; it is not provenance.
      const provenance = (answer.attestations ?? []).filter(
        (item) => item.predicateType === PROVENANCE,
      );
      if (provenance.length !== 1) {
        throw new Error(`${String(provenance.length)} provenance attestations, expected one`);
      }
      verifyProvenance(
        bundleLogEntry(provenance[0]?.bundle),
        { name, version, sha512: sha512Hex(integrity) },
        expected,
        trust,
      );
    });

    const pkg = PUBLISHED.find((item) => item.name === name);
    if (pkg === undefined) throw new Error(`${name} is not a published package`);
    const entries = readTarball(tarball);
    const manifest = JSON.parse(entries.get('package.json')?.toString('utf8') ?? '{}') as Manifest;
    const found = manifestProblems(pkg, manifest, version, new Set(entries.keys()));
    problems.push(...found.map((problem) => problem.replace(`${name}: `, '')));
  });
  return problems;
}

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
        problems.push(`npm installed another ${name} than the verified one`);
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
  for (const name of RELEASE_ORDER) {
    const found = await publishedProblems(name, digests, expected, trust);
    console.log(`${name}@${version}: ${found.length === 0 ? 'verified' : 'FAILED'}`);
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
    console.error(`Release verification failed: ${String(problems.length)} problem(s)`);
    for (const problem of problems) console.error(`  ${problem}`);
    process.exitCode = 1;
    return;
  }
  console.log(`All seven packages of ${version} are verified on the registry.`);
}

if (isMain(import.meta.url)) {
  await main();
}

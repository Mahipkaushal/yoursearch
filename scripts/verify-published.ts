/**
 * The maintainer's check after approving a staged release on npm. **A release is not complete
 * until it passes** (docs/reviews/M5_S3_RELEASE_READINESS_PLAN.md section 19.7, RELEASING.md):
 *
 *   node scripts/verify-published.ts --verifier <commit> --commit <commit> --approval <file>
 *
 * Like verify-staged.ts, it runs from a separate clone at the pinned commit `--verifier`, never
 * from the release or from `main` (pinned-verifier.ts explains why). `--commit` is the release
 * commit as the maintainer noted it when tagging. `--approval` is the record that verify-staged.ts
 * wrote: the stagings that passed, with their ids, digests, and log entries. When another
 * verifier wrote it, because the pin had to move after the approval, name that one's commit with
 * `--approved-by`. Needs an npm login for `npm stage list`.
 *
 * Each of the seven packages must be on the registry with exactly the approved bytes, as
 * `latest`, with the manifest that its tarball holds, and with the provenance attestation that
 * was logged for the approved staging. That attestation passes the same complete verification as
 * before the approval (scripts/provenance/verify.ts). Nothing of the package may be left in
 * staging, and no newer version may exist. Anything that cannot be established is a failure.
 *
 * It installs nothing and runs nothing of the release. That the packages install and work is
 * tested separately (check-published-install.ts), and says nothing about where they come from.
 *
 * Missing or invalid provenance is a release verification failure and is never waived
 * (TECHNICAL_DECISIONS TD-31); see RELEASING.md, "Recovery".
 */
import { readFileSync } from 'node:fs';

import { isMain } from './main-module.ts';
import { registryManifestProblems, tarballProblems } from './package-manifest.ts';
import { assertVerifierCheckout, listStaged, parseApprovalRecord } from './pinned-verifier.ts';
import {
  assertTrustedRootCurrent,
  loadTrustedRoot,
  type TrustedRoot,
} from './provenance/trusted-root.ts';
import { bundleLogEntry, verifyProvenance, type ExpectedRelease } from './provenance/verify.ts';
import {
  assertReleaseCommit,
  commitId,
  expectedRelease,
  integrityOf,
  option,
  REGISTRY,
  releaseRunProblems,
  sha512Hex,
} from './release-common.ts';

const PROVENANCE = 'https://slsa.dev/provenance/v1';

/** What one package must be on the registry. */
export interface ExpectedPackage {
  readonly name: string;
  readonly version: string;
  readonly integrity: string;
  /** The log entry of the approved staging, or undefined when the caller does not know it. */
  readonly logIndex: number | undefined;
}

async function get(url: string, fetcher: typeof fetch): Promise<Response> {
  const response = await fetcher(url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`${url}: HTTP ${String(response.status)}`);
  return response;
}

/** Whether `version` is a release version after `than`. */
function isNewer(version: string, than: string): boolean {
  if (!/^\d+\.\d+\.\d+$/.test(version)) return false;
  const parts = (text: string): number[] => text.split('.').map(Number);
  const [a, b] = [parts(version), parts(than)];
  const index = a.findIndex((part, i) => part !== b[i]);
  return index !== -1 && (a[index] ?? 0) > (b[index] ?? 0);
}

/** Problems with one published package. */
export async function publishedProblems(
  { name, version, integrity: approved, logIndex }: ExpectedPackage,
  expected: ExpectedRelease,
  trust: TrustedRoot,
  fetcher: typeof fetch = fetch,
): Promise<string[]> {
  const problems: string[] = [];
  const attempt = async (check: () => Promise<void> | void): Promise<void> => {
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
    const newer = Object.keys(document.versions ?? {}).filter((item) => isNewer(item, version));
    if (newer.length > 0) problems.push(`there is a newer version: ${newer.join(', ')}`);
    const served = document.versions?.[version];
    const dist = served?.dist;
    if (dist?.tarball === undefined) throw new Error(`${version} is not on the registry`);
    if (!dist.tarball.startsWith(`${REGISTRY}/`)) throw new Error('unexpected tarball location');

    const tarball = Buffer.from(await (await get(dist.tarball, fetcher)).arrayBuffer());
    const integrity = integrityOf(tarball);
    if (dist.integrity !== approved) problems.push('dist.integrity is not the approved digest');
    if (integrity !== approved) problems.push('the published tarball is not the approved tarball');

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
      const entry = bundleLogEntry(provenance[0]?.bundle);
      verifyProvenance(entry, { name, version, sha512: sha512Hex(integrity) }, expected, trust);
      if (logIndex !== undefined && entry.logIndex !== logIndex) {
        problems.push(
          `the provenance is log entry ${String(entry.logIndex)}, but ${String(logIndex)} was approved`,
        );
      }
    });
    await attempt(() => {
      problems.push(...tarballProblems(name, version, tarball));
      problems.push(...registryManifestProblems(served, tarball));
    });
  });
  return problems;
}

/** Problems with what is still staged for a package, by the answer of `npm stage list`. */
export function leftoverProblems(answer: unknown, stageId: string): string[] {
  if (!Array.isArray(answer)) return ['npm did not list the staged versions'];
  return (answer as unknown[]).map((item) => {
    const { id, version, status } = (item ?? {}) as Record<string, unknown>;
    const which = id === stageId ? 'the approved staging is' : 'another staging is';
    return `${which} still listed: ${String(id)}, version ${String(version)}, status ${String(status)}`;
  });
}

async function main(): Promise<void> {
  const commit = commitId(option('commit'), '--commit');
  const verifier = commitId(option('verifier'), '--verifier');
  assertVerifierCheckout(verifier, commit);
  const path = option('approval');
  if (path === undefined) throw new Error('--approval <file> is required');
  const approval = parseApprovalRecord(readFileSync(path, 'utf8'));
  const { version, runId, runAttempt, packages } = approval;
  if (approval.commit !== commit) {
    throw new Error(`the approval record is for commit ${approval.commit}, expected ${commit}`);
  }
  const approvedBy = option('approved-by') ?? verifier;
  if (approval.verifier !== approvedBy || approval.verifier === commit) {
    throw new Error(
      `the approval record is by verifier ${approval.verifier}, expected ${approvedBy}`,
    );
  }
  assertReleaseCommit(version, commit);
  const runProblems = await releaseRunProblems(runId, version, commit);
  if (runProblems.length > 0) throw new Error(runProblems.join('\n'));
  await assertTrustedRootCurrent();

  console.log(`Release   v${version}, commit ${commit}`);
  console.log(`Run       ${String(runId)}, attempt ${String(runAttempt)}`);
  console.log(`Verifier  commit ${verifier}, approval by ${approval.verifier}`);
  const trust = loadTrustedRoot();
  const expected = expectedRelease(version, commit, runId, runAttempt);
  let failed = 0;
  for (const { name, stageId, integrity, logIndex } of packages) {
    const problems = await publishedProblems(
      { name, version, integrity, logIndex },
      expected,
      trust,
    );
    try {
      problems.push(...leftoverProblems(listStaged(name), stageId));
    } catch (error) {
      problems.push(`cannot list the staged versions: ${(error as Error).message}`);
    }
    if (problems.length > 0) failed++;
    console.log(`\n${name}@${version}: ${problems.length === 0 ? 'verified' : 'FAILED'}`);
    for (const problem of problems) console.log(`  ${problem}`);
    console.log(`  stage id   ${stageId}`);
    console.log(`  integrity  ${integrity}`);
    console.log(`  log index  ${String(logIndex)}`);
  }
  if (failed > 0) {
    console.log(
      `\nRELEASE VERIFICATION FAILED for ${String(failed)} of seven packages. See RELEASING.md, "Recovery".`,
    );
    process.exitCode = 1;
    return;
  }
  console.log(`\nAll seven published packages of ${version} are the approved ones.`);
}

if (isMain(import.meta.url)) {
  await main();
}

/** The checks before (verify-staged) and after (verify-published) the npm approval. */
import { createServer, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';

import { describe, expect, it } from 'vitest';

import { installedProblems, installOptions } from '../check-published-install.ts';
import { registryManifestProblems } from '../package-manifest.ts';
import {
  parseApprovalRecord,
  parseStageRecord,
  type ApprovalRecord,
  type StagedPackages,
  type StageRecord,
} from '../pinned-verifier.ts';
import { parseTrustedRoot } from '../provenance/trusted-root.ts';
import {
  expectedRelease,
  integrityOf,
  parseReleaseDigests,
  positiveInteger,
  RELEASE_ORDER,
  RELEASE_WORKFLOW,
  releaseRunProblems,
  sha512Hex,
  tarballName,
  type ReleaseDigests,
} from '../release-common.ts';
import { get, leftoverProblems, publishedProblems } from '../verify-published.ts';
import { verifyStaged } from '../verify-staged.ts';
import { manifest as manifestOf, tarball } from './helpers/release.ts';
import { SIGNED_AT, TestSigstore, type Evidence, type Forgery } from './helpers/sigstore.ts';

const version = '0.1.0';
const commit = 'a'.repeat(40);
const expected = expectedRelease(version, commit, 1234, 1);
const sigstore = new TestSigstore();
const trust = parseTrustedRoot(sigstore.trustJson);

const manifest = (index: number, change?: Record<string, unknown>): string =>
  manifestOf(index, version, change);
const tarballs = RELEASE_ORDER.map((_, index) => tarball({ 'package.json': manifest(index) }));
const at = <T>(list: readonly T[], index: number): T => {
  const item = list[index];
  if (item === undefined) throw new Error(`no item ${String(index)}`);
  return item;
};
const digestsFor = (contents: readonly Buffer[]): ReleaseDigests =>
  parseReleaseDigests(
    JSON.stringify({
      version,
      packages: RELEASE_ORDER.map((name, index) => ({
        name,
        file: tarballName(name, version),
        sha256: 'ab'.repeat(32),
        integrity: integrityOf(at(contents, index)),
      })),
    }),
  );
const digests = digestsFor(tarballs);
const FIRST_LOG_INDEX = 4_000_000_000;
const attest = (index: number, forgery?: Forgery, bytes = at(tarballs, index)): Evidence =>
  sigstore.attest(
    { name: at(RELEASE_ORDER, index), version, sha512: sha512Hex(integrityOf(bytes)) },
    expected,
    { logIndex: FIRST_LOG_INDEX + index, ...forgery },
  );
const evidence = RELEASE_ORDER.map((_, index) => attest(index));

const stageId = (index: number): string => `00000000-0000-4000-8000-00000000000${String(index)}`;
const record: StageRecord = parseStageRecord(
  JSON.stringify({
    version,
    runId: 1234,
    runAttempt: 1,
    packages: RELEASE_ORDER.map((name, index) => ({
      name,
      stageId: stageId(index),
      logIndex: FIRST_LOG_INDEX + index,
    })),
  }),
);

describe('verify-staged', () => {
  const item = (index: number): Record<string, unknown> => ({
    id: stageId(index),
    packageName: at(RELEASE_ORDER, index),
    version,
    tag: 'latest',
  });
  const staged = (change: Partial<StagedPackages> = {}): StagedPackages => ({
    list: (name) => [item((RELEASE_ORDER as readonly string[]).indexOf(name))],
    download: (id) => at(tarballs, Number(id.at(-1))),
    ...change,
  });
  /** The transparency log's API, with the entry of each package. */
  const log =
    (entries: ReadonlyArray<Evidence | undefined> = evidence): typeof fetch =>
    (url) => {
      const logIndex = Number((url as string).split('logIndex=')[1]);
      const found = entries[logIndex - FIRST_LOG_INDEX];
      if (found === undefined) return Promise.resolve(new Response('', { status: 404 }));
      return Promise.resolve(Response.json(found.log));
    };
  const problems = async (
    packages: StagedPackages,
    fetcher = log(),
    release: StageRecord = record,
  ): Promise<Record<string, readonly string[]>> => {
    const checks = await verifyStaged(digests, release, commit, packages, trust, fetcher);
    return Object.fromEntries(
      checks.filter((check) => check.problems.length > 0).map((c) => [c.name, c.problems]),
    );
  };

  it('passes when all seven are the checked tarballs with valid provenance', async () => {
    expect(await problems(staged())).toEqual({});
  });

  it('reports what was verified: the stage id, the digest, the log index, and the time', async () => {
    const checks = await verifyStaged(digests, record, commit, staged(), trust, log());
    expect(checks.map(({ problems: _, ...check }) => check)).toEqual(
      RELEASE_ORDER.map((name, index) => ({
        name,
        stageId: stageId(index),
        npmStatus: null,
        integrity: integrityOf(at(tarballs, index)),
        logIndex: FIRST_LOG_INDEX + index,
        signedAt: SIGNED_AT,
      })),
    );
  });

  it('rejects a run attempt that is not the recorded one', async () => {
    const other = await problems(staged(), log(), { ...record, runAttempt: 2 });
    expect(Object.keys(other)).toHaveLength(7);
    expect(other.yoursearch?.join()).toMatch(/^identity: run is .*attempts\/2"$/);
  });

  it('rejects another tarball, a missing staging, and an extra one', async () => {
    const other = staged({
      download: (id) => (id.endsWith('2') ? Buffer.from('x') : at(tarballs, Number(id.at(-1)))),
    });
    // Downloads fail before the log is asked, so the wrong tarball reports both faults.
    const swapped = (await problems(other))['@yoursearch/adapters']?.join('\n');
    expect(swapped).toMatch(/not the checked tarball/);
    expect(swapped).toMatch(/statement: /);

    expect((await problems(staged({ list: () => [] }))).yoursearch?.join()).toMatch(
      /^npm lists 0 stagings, expected exactly one/,
    );
    const extra = staged({ list: (name) => [...(staged().list(name) as unknown[]), item(0)] });
    expect(Object.keys(await problems(extra))).toHaveLength(7);
  });

  it('rejects a checked tarball whose manifest may not be published', async () => {
    const bytes = tarball({ 'package.json': manifest(0, { private: true }) });
    const contents = tarballs.map((item_, index) => (index === 0 ? bytes : item_));
    const entries = evidence.map((item_, index) => (index === 0 ? attest(0, {}, bytes) : item_));
    const packages = staged({ download: (id) => at(contents, Number(id.at(-1))) });
    const checks = await verifyStaged(
      digestsFor(contents),
      record,
      commit,
      packages,
      trust,
      log(entries),
    );
    expect(checks.flatMap((check) => check.problems)).toEqual(['"private" is set']);
  });

  it('rejects a staging that is not the recorded one', async () => {
    for (const change of [
      { id: stageId(9) },
      { packageName: 'other' },
      { version: '0.0.0-bootstrap.0' },
      { tag: 'next' },
    ]) {
      const wrong = staged({
        list: (name) =>
          name === '@yoursearch/ui' ? [{ ...item(5), ...change }] : staged().list(name),
      });
      expect(Object.keys(await problems(wrong)), JSON.stringify(change)).toEqual([
        '@yoursearch/ui',
      ]);
    }
  });

  it('rejects one bad attestation of the seven, whatever npm shows', async () => {
    const forgeries: Forgery[] = [
      { rogueSigner: true },
      { rogueAuthority: true },
      { validity: [-20, -10] },
      { claims: { 14: 'refs/tags/v0.1.1' } },
      { claims: { 12: 'https://github.com/someone/yoursearch' } },
      { claims: { 15: '999999999' } },
      { claims: { 23: undefined } },
    ];
    for (const forgery of forgeries) {
      const entries = evidence.map((item_, index) => (index === 3 ? attest(3, forgery) : item_));
      expect(Object.keys(await problems(staged(), log(entries)))).toEqual(['@yoursearch/indexing']);
    }
    // Missing, or genuine but for another of the seven packages.
    const missing = evidence.map((item_, index) => (index === 3 ? undefined : item_));
    expect(Object.keys(await problems(staged(), log(missing)))).toEqual(['@yoursearch/indexing']);
    const other = sigstore.attest(
      { name: at(RELEASE_ORDER, 4), version, sha512: sha512Hex(integrityOf(at(tarballs, 4))) },
      expected,
      { logIndex: FIRST_LOG_INDEX + 3 },
    );
    const swapped = evidence.map((item_, index) => (index === 3 ? other : item_));
    expect(Object.keys(await problems(staged(), log(swapped)))).toEqual(['@yoursearch/indexing']);
  });

  it('rejects everything when npm or the log cannot be asked', async () => {
    const offline = staged({
      list: () => {
        throw new Error('ENEEDAUTH');
      },
    });
    expect(Object.keys(await problems(offline))).toHaveLength(7);
    const noLog = (): Promise<Response> => Promise.reject(new TypeError('fetch failed'));
    expect(Object.keys(await problems(staged(), noLog))).toHaveLength(7);
  });

  it('needs matching digests and a complete record', async () => {
    await expect(
      verifyStaged({ ...digests, version: '0.1.1' }, record, commit, staged(), trust),
    ).rejects.toThrow(/digests are for 0\.1\.1/);
    const text = (change: object): string => JSON.stringify({ ...record, ...change });
    for (const change of [
      { version: '0.1.0-rc.1' },
      { runId: 0 },
      { runAttempt: undefined },
      { packages: record.packages.slice(1) },
      { packages: [...record.packages, ...record.packages.slice(0, 1)] },
      { packages: record.packages.map((entry) => ({ ...entry, stageId: 'x; rm' })) },
      { packages: record.packages.map((entry) => ({ ...entry, logIndex: '5' })) },
      { packages: record.packages.map((entry) => ({ ...entry, stageId: stageId(1) })) },
    ]) {
      expect(() => parseStageRecord(text(change)), JSON.stringify(change)).toThrow();
    }
  });
});

describe('approval record', () => {
  const approval: ApprovalRecord = {
    ...record,
    commit,
    verifier: 'b'.repeat(40),
    verifiedAt: '2026-01-16T08:30:00.250Z',
    packages: record.packages.map((item, index) => ({
      ...item,
      integrity: integrityOf(at(tarballs, index)),
      signedAt: SIGNED_AT.toISOString(),
    })),
  };
  const parse = (change: object): ApprovalRecord =>
    parseApprovalRecord(JSON.stringify({ ...approval, ...change }));
  /** Change the entry of one package. */
  const one = (change: object): object => ({
    packages: approval.packages.map((item, index) => (index === 3 ? { ...item, ...change } : item)),
  });

  it('must name the release, the run, the verifier, the time, and all seven stagings', () => {
    expect(parse({})).toEqual(approval);
    const cases: Array<[object, RegExp]> = [
      [{ version: '0.1' }, /is not a release version/],
      [{ commit: undefined }, /commit of the approval record must be a full commit id/],
      [{ commit: 'aaaaaaa' }, /commit of the approval record must be a full commit id/],
      [{ verifier: undefined }, /verifier of the approval record must be a full commit id/],
      ...[
        undefined,
        '',
        1_768_552_200_250,
        '2026-01-16',
        '2026-01-16T08:30:00Z',
        '2026-01-16T08:30:00.250',
        '2026-01-16T09:30:00.250+01:00',
        '2026-02-30T08:30:00.250Z',
      ].map((verifiedAt): [object, RegExp] => [{ verifiedAt }, /not say when the stagings were/]),
      [{ runId: undefined }, /names no release run/],
      [{ runAttempt: 0 }, /names no release run/],
      [{ packages: undefined }, /exactly the seven packages/],
      [{ packages: approval.packages.slice(1) }, /exactly the seven packages/],
      [{ packages: [...approval.packages].reverse() }, /exactly the seven packages/],
      [one({ name: '@yoursearch/other' }), /exactly the seven packages/],
      [one({ stageId: undefined }), /no valid entry for @yoursearch\/indexing/],
      [one({ stageId: stageId(4) }), /names one staging twice/],
      [one({ logIndex: undefined }), /no valid entry for @yoursearch\/indexing/],
      [one({ integrity: undefined }), /no digest for @yoursearch\/indexing/],
      [one({ integrity: 'sha512-short' }), /no digest for @yoursearch\/indexing/],
      [one({ signedAt: undefined }), /no signing time for @yoursearch\/indexing/],
      [one({ signedAt: 'yesterday' }), /no signing time for @yoursearch\/indexing/],
    ];
    for (const [change, message] of cases) {
      expect(() => parse(change), JSON.stringify(change).slice(0, 80)).toThrow(message);
    }
  });
});

describe('verify-published', () => {
  interface Registry {
    latest: string;
    version: string;
    integrity: string;
    tarball: Buffer;
    attestations: unknown[];
    location: string;
    /** Fields of the version's manifest as the registry serves it. */
    manifest: Record<string, unknown>;
    /** Other versions that the registry has. */
    others: string[];
    /** Answer the addresses that contain this text with HTTP 500, and otherwise correctly. */
    failing: string;
    /** Change what was approved, not what the registry serves. */
    approved?: { integrity?: string; logIndex?: number | undefined };
  }
  /** Problems with the package at `index`, after changing what the registry serves for it. */
  const problems = async (index: number, change: Partial<Registry> = {}): Promise<string> => {
    const name = at(RELEASE_ORDER, index);
    const registry: Registry = {
      latest: version,
      version,
      integrity: integrityOf(at(tarballs, index)),
      tarball: at(tarballs, index),
      attestations: [
        { predicateType: 'https://github.com/npm/attestation/tree/main/specs/publish/v0.1' },
        { predicateType: 'https://slsa.dev/provenance/v1', bundle: at(evidence, index).bundle },
      ],
      location: `https://registry.npmjs.org/${name}/-/file.tgz`,
      manifest: JSON.parse(manifest(index)) as Record<string, unknown>,
      others: ['0.0.0-bootstrap.0'],
      failing: 'nothing',
      ...change,
    };
    const fetcher = (url: unknown): Promise<Response> => {
      const path = url as string;
      const status = path.includes(registry.failing) ? 500 : 200;
      if (path.includes('/attestations/')) {
        return Promise.resolve(Response.json({ attestations: registry.attestations }, { status }));
      }
      if (path.endsWith('.tgz'))
        return Promise.resolve(new Response(new Uint8Array(registry.tarball), { status }));
      const dist = { integrity: registry.integrity, tarball: registry.location };
      return Promise.resolve(
        Response.json(
          {
            'dist-tags': { latest: registry.latest },
            versions: Object.fromEntries([
              ...registry.others.map((other) => [other, {}] as const),
              [registry.version, { ...registry.manifest, dist }] as const,
            ]),
          },
          { status },
        ),
      );
    };
    const approved = {
      name,
      version,
      integrity: integrityOf(at(tarballs, index)),
      logIndex: FIRST_LOG_INDEX + index,
      ...change.approved,
    };
    return (await publishedProblems(approved, expected, trust, fetcher)).join('\n');
  };
  const provenance = (bundle: unknown) => ({
    attestations: [{ predicateType: 'https://slsa.dev/provenance/v1', bundle }],
  });

  it('passes all seven packages as they were checked', async () => {
    for (const index of RELEASE_ORDER.keys()) expect(await problems(index)).toBe('');
  });

  it('rejects missing provenance; an npm publish attestation does not count', async () => {
    expect(await problems(0, { attestations: [] })).toMatch(/0 provenance attestations/);
    const publishOnly = [
      { predicateType: 'https://github.com/npm/attestation/tree/main/specs/publish/v0.1' },
    ];
    expect(await problems(0, { attestations: publishOnly })).toMatch(/0 provenance attestations/);
  });

  it('rejects provenance that is invalid or of another origin', async () => {
    const url = 'https://github.com/Mahipkaushal/yoursearch';
    const forgeries: Array<[Forgery, RegExp]> = [
      [{ rogueSigner: true }, /^signature: /],
      [{ rogueAuthority: true }, /^certificate: /],
      [{ claims: { 12: 'https://github.com/someone/yoursearch' } }, /^identity: repository/],
      [{ claims: { 9: `${url}/.github/workflows/ci.yml@refs/tags/v0.1.0` } }, /^identity: signing/],
      [{ claims: { 14: 'refs/heads/main' } }, /^identity: ref/],
      [{ claims: { 15: '999999999' } }, /^identity: repository id/],
      [{ claims: { 23: 'staging' } }, /^identity: environment/],
      [{ claims: { 13: 'b'.repeat(40) } }, /^identity: commit/],
      [{ claims: { 21: `${url}/actions/runs/9/attempts/1` } }, /^identity: run/],
    ];
    for (const [forgery, message] of forgeries) {
      expect(await problems(0, provenance(attest(0, forgery).bundle))).toMatch(message);
    }
    expect(await problems(0, provenance(at(evidence, 1).bundle))).toMatch(/^statement: /);
    expect(await problems(0, provenance({}))).toMatch(/^entry: /);
  });

  it('rejects other bytes, another integrity, another latest, and another location', async () => {
    const other = tarball({ 'package.json': manifest(0), 'extra.js': '' });
    const swapped = await problems(0, { tarball: other });
    expect(swapped).toMatch(/not the recorded tarball/);
    expect(swapped).toMatch(/statement: /);
    expect(await problems(0, { integrity: integrityOf(other) })).toMatch(
      /dist\.integrity is not the rec/,
    );
    expect(await problems(0, { latest: '0.0.0-stage' })).toMatch(/latest is 0\.0\.0-stage/);
    expect(await problems(0, { location: 'https://example.com/core.tgz' })).toMatch(/location/);
  });

  it('rejects a version that is not there, and any answer that is an error', async () => {
    expect(await problems(0, { version: '0.1.1' })).toMatch(/^0\.1\.0 is not on the registry$/m);
    for (const failing of ['/@yoursearch%2fcore', '/file.tgz', '/attestations/']) {
      expect(await problems(0, { failing }), failing).toMatch(/HTTP 500/);
    }
  });

  it('rejects provenance that was logged for another staging than the approved one', async () => {
    // Everything is genuine, but it is not what was checked before the approval.
    const again = attest(0, { logIndex: 4_000_000_099 });
    expect(await problems(0, provenance(again.bundle))).toBe(
      'the provenance is log entry 4000000099, but 4000000000 was recorded',
    );
    const second = sigstore.attest(
      { name: at(RELEASE_ORDER, 0), version, sha512: sha512Hex(integrityOf(at(tarballs, 0))) },
      { ...expected, runAttempt: 2 },
      { logIndex: FIRST_LOG_INDEX },
    );
    expect(await problems(0, provenance(second.bundle))).toMatch(
      /^identity: run is .*attempts\/2"/,
    );
    // Only the installation check leaves the entry open.
    const open = { ...provenance(again.bundle), approved: { logIndex: undefined } };
    expect(await problems(0, open)).toBe('');
  });

  it('rejects genuine packages that are not the approved bytes', async () => {
    const approved = { integrity: integrityOf(at(tarballs, 1)) };
    const found = await problems(0, { approved });
    expect(found).toMatch(/^dist\.integrity is not the recorded digest\n/);
    expect(found).toMatch(/the published tarball is not the recorded tarball$/);
  });

  it('rejects a newer version, a prerelease included, but not older ones', async () => {
    const newer = ['0.1.1', '0.2.0', '1.0.0', '0.10.0'];
    const prereleases = ['0.1.1-beta.0', '0.1.1-rc.1', '0.2.0-beta.1', '1.0.0-0', '0.1.1-x-y.1'];
    // Nothing that npm stores: it accepts no such version, or publishes it without the "v" or the
    // build metadata. So nothing shows what it is, and that includes that it is older.
    const others = ['0.1', '0.1.0.1', 'v0.0.9', '0.0.9+build', '', '0.1.9007199254740993'];
    for (const other of [...newer, ...prereleases, ...others]) {
      expect(await problems(0, { others: [other] })).toBe(`there is a newer version: ${other}`);
    }
    const older = ['0.0.9', '0.0.10', '0.0.0-stage', '0.0.0-bootstrap.0', '0.0.9-rc.1'];
    // A prerelease of a version comes before that version.
    expect(await problems(0, { others: [...older, '0.1.0-beta.1'] })).toBe('');
  });

  it('follows no redirect, which could lead to any address', async () => {
    const asked: string[] = [];
    const serve = async (answer: RequestListener) => {
      const server = createServer((request, response) => {
        asked.push(request.url ?? '');
        answer(request, response);
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const { port } = server.address() as AddressInfo;
      return { server, url: `http://127.0.0.1:${String(port)}` };
    };
    const inside = await serve((_, response) => response.end('{}'));
    const registry = await serve((_, response) => {
      response.writeHead(302, { location: `${inside.url}/inside` }).end();
    });
    try {
      expect(await (await get(`${inside.url}/direct`, fetch)).text()).toBe('{}');
      await expect(get(`${registry.url}/package`, fetch)).rejects.toThrow(/fetch failed/);
      expect(asked).toEqual(['/direct', '/package']);
    } finally {
      for (const { server } of [inside, registry]) {
        server.closeAllConnections();
        await new Promise((resolve) => server.close(resolve));
      }
    }
  });

  it('rejects a registry manifest that is not the one in the tarball', async () => {
    const genuine = JSON.parse(manifest(6)) as Record<string, unknown>;
    const other = (field: string): string =>
      `the registry serves another "${field}" than the tarball holds`;
    for (const [field, value] of [
      ['dependencies', { '@yoursearch/core': version, 'left-pad': '1.3.0' }],
      ['dependencies', { '@yoursearch/core': '0.1.1' }],
      ['dependencies', undefined],
      ['optionalDependencies', { 'left-pad': '1.3.0' }],
      ['peerDependencies', { react: '*' }],
      ['peerDependenciesMeta', { react: { optional: true } }],
      ['dependenciesMeta', { '@yoursearch/core': { optional: true } }],
      ['acceptDependencies', { '@yoursearch/core': '*' }],
      ['bundleDependencies', ['left-pad']],
      ['bin', { yoursearch: 'other.js' }],
      ['directories', { bin: './other' }],
      ['engines', {}],
      ['os', ['!win32']],
      ['os', 'linux'],
      ['cpu', ['x64']],
      ['libc', ['glibc']],
      ['scripts', { postinstall: 'node other.js' }],
      ['name', '@yoursearch/core'],
      ['version', '0.1.1'],
    ] as const) {
      expect(await problems(6, { manifest: { ...genuine, [field]: value } }), field).toBe(
        other(field),
      );
    }
    expect(await problems(6, { manifest: { ...genuine, hasInstallScript: true } })).toMatch(
      /install script/,
    );
    expect(await problems(6, { manifest: { ...genuine, _hasShrinkwrap: true } })).toBe(
      'the registry announces a shrinkwrap file that the tarball does not hold',
    );
    // npm writes "./dist/bin.js" as "dist/bin.js", and the order of keys means nothing.
    const bytes = tarball({ 'package.json': '{"bin":{"a":"./a.js","b":"b.js"}}' });
    expect(registryManifestProblems({ bin: { b: 'b.js', a: 'a.js' } }, bytes)).toEqual([]);
    expect(registryManifestProblems(undefined, bytes)).toEqual([other('bin')]);
  });

  it('compares both ways: a restriction that the registry leaves out is another one too', () => {
    const other = (field: string): string =>
      `the registry serves another "${field}" than the tarball holds`;
    const limits = { os: ['linux', '!win32'], cpu: ['x64'], libc: ['musl'] };
    const bytes = tarball({ 'package.json': JSON.stringify(limits) });
    expect(registryManifestProblems(limits, bytes)).toEqual([]);
    expect(registryManifestProblems({}, bytes)).toEqual(['os', 'cpu', 'libc'].map(other));
    expect(registryManifestProblems({ ...limits, os: ['linux'] }, bytes)).toEqual([other('os')]);
  });

  it('knows both spellings of the bundled dependencies, and what the registry adds itself', () => {
    const problem = 'the registry serves another "bundleDependencies" than the tarball holds';
    const plain = tarball({ 'package.json': '{}' });
    const bundling = tarball({ 'package.json': '{"bundledDependencies":["b","a"]}' });
    expect(registryManifestProblems({ bundleDependencies: ['a', 'b'] }, bundling)).toEqual([]);
    expect(registryManifestProblems({ bundleDependencies: ['a'] }, bundling)).toEqual([problem]);
    for (const served of [
      { bundledDependencies: ['a'] },
      // An empty first spelling must not hide the second one.
      { bundleDependencies: [], bundledDependencies: ['a'] },
      { bundleDependencies: true },
    ]) {
      expect(registryManifestProblems(served, plain)).toEqual([problem]);
    }
    // What the registry writes into every manifest, or into some, without a meaning.
    const added = { _hasShrinkwrap: false, directories: {}, bundleDependencies: false };
    expect(registryManifestProblems(added, plain)).toEqual([]);
    const locked = tarball({ 'package.json': '{}', 'npm-shrinkwrap.json': '{}' });
    expect(registryManifestProblems({ _hasShrinkwrap: true }, locked)).toEqual([]);
  });

  it('rejects anything that is still staged, and an answer that is no list', () => {
    expect(leftoverProblems([], stageId(0))).toEqual([]);
    const item = { id: stageId(0), version, status: 'pending' };
    expect(leftoverProblems([item], stageId(0))[0]).toMatch(
      /^the recorded staging is still listed/,
    );
    expect(leftoverProblems([{ ...item, id: stageId(9) }], stageId(0))[0]).toMatch(
      /^another staging is still listed: 00000000-0000-4000-8000-000000000009, version 0\.1\.0/,
    );
    expect(leftoverProblems([null], stageId(0))).toHaveLength(1);
    for (const answer of [undefined, null, {}, 'none', { items: [] }]) {
      expect(leftoverProblems(answer, stageId(0))).toEqual([
        'npm did not list the staged versions',
      ]);
    }
  });

  it('rejects internal ranges that are not exact, even in the checked bytes', async () => {
    const cases: Array<[number, Record<string, unknown>, RegExp]> = [
      [6, { dependencies: { '@yoursearch/core': '^0.1.0' } }, /not exactly 0\.1\.0/],
      [6, { dependencies: { '@yoursearch/core': 'workspace:*' } }, /workspace:/],
      [1, { dependencies: { zod: 'catalog:' } }, /catalog:/],
      [2, { scripts: { postinstall: 'node x.js' } }, /runs a script on installation \(postinstall/],
    ];
    for (const [index, change, message] of cases) {
      const bytes = tarball({ 'package.json': manifest(index, change) });
      const found = await problems(index, {
        tarball: bytes,
        integrity: integrityOf(bytes),
        approved: { integrity: integrityOf(bytes) },
        manifest: JSON.parse(manifest(index, change)) as Record<string, unknown>,
        ...provenance(attest(index, {}, bytes).bundle),
      });
      expect(found).toMatch(message);
    }
  });

  it('compares what npm installed with the recorded digests', () => {
    const packages = Object.fromEntries(
      digests.packages.map(({ name, integrity }) => [
        `node_modules/${name}`,
        { integrity, resolved: `https://registry.npmjs.org/${name}/-/file.tgz` },
      ]),
    );
    const core = packages['node_modules/@yoursearch/core'];
    const other = { ...core, integrity: 'sha512-other' };
    const check = (change: object): string =>
      installedProblems({ packages: { ...packages, ...change } }, digests).join('\n');
    expect(check({ 'node_modules/@else/yoursearch-core': other })).toBe('');
    const another = /npm installed another @yoursearch\/core than the recorded one/;
    expect(check({ 'node_modules/@yoursearch/core': other })).toMatch(another);
    const elsewhere = { ...core, resolved: 'https://registry.npmjs.org.example/core.tgz' };
    expect(check({ 'node_modules/@yoursearch/core': elsewhere })).toMatch(another);
    const nested = check({ 'node_modules/yoursearch/node_modules/@yoursearch/core': other });
    expect(nested).toMatch(/core is installed 2 times/);
    expect(nested).toMatch(another);
    expect(installedProblems({}, digests)).toHaveLength(7);
    expect(installedProblems(undefined, digests)).toHaveLength(7);
  });

  it('exempts only the seven packages from the release-age rule', () => {
    const options = installOptions(new Date('2027-01-10T00:00:00Z')).split(' ');
    expect(options).toContain('--before=2027-01-03T00:00:00.000Z');
    expect(options.filter((o) => o.startsWith('--min-release-age-exclude='))).toEqual(
      RELEASE_ORDER.map((name) => `--min-release-age-exclude=${name}`),
    );
  });
});

describe('recorded digests', () => {
  it('must be complete and well formed', () => {
    const parse = (change: (packages: Array<Record<string, unknown>>) => void): ReleaseDigests => {
      const packages = digests.packages.map((item) => ({ ...item }));
      change(packages);
      return parseReleaseDigests(JSON.stringify({ version, packages }));
    };
    const first = (change: object) => (packages: Array<Record<string, unknown>>) => {
      Object.assign(at(packages, 0), change);
    };
    expect(parse(() => undefined)).toEqual(digests);
    const seven = /do not cover exactly the seven packages/;
    expect(() => parse((packages) => packages.pop())).toThrow(seven);
    expect(() => parse((packages) => packages.push(at(packages, 0)))).toThrow(seven);
    expect(() => parseReleaseDigests(JSON.stringify({ version, packages: { length: 7 } }))).toThrow(
      seven,
    );
    for (const change of [
      { name: '@yoursearch/other' },
      { file: 'other.tgz' },
      { sha256: 'ab' },
      { integrity: `sha1-${'a'.repeat(27)}=` },
      { integrity: undefined },
    ]) {
      expect(() => parse(first(change)), JSON.stringify(change)).toThrow(
        /no valid entry for @yoursearch\/core/,
      );
    }
  });
});

describe('release run', () => {
  const run = {
    path: RELEASE_WORKFLOW,
    event: 'workflow_dispatch',
    head_branch: 'v0.1.0',
    head_sha: commit,
    status: 'completed',
    conclusion: 'success',
  };
  const check = (change: object): Promise<string[]> =>
    releaseRunProblems(1234, version, commit, () =>
      Promise.resolve(Response.json({ ...run, ...change })),
    );

  it('must be a successful release.yml run on the tag', async () => {
    expect(await check({})).toEqual([]);
    expect(await check({ path: `${RELEASE_WORKFLOW}@refs/tags/v0.1.0` })).toEqual([]);
    for (const change of [
      { path: '.github/workflows/ci.yml' },
      { event: 'push' },
      { head_branch: 'main' },
      { head_sha: 'b'.repeat(40) },
      { conclusion: 'failure' },
      { status: 'in_progress' },
    ]) {
      expect(await check(change), JSON.stringify(change)).toHaveLength(1);
    }
    await expect(
      releaseRunProblems(1, version, commit, () =>
        Promise.resolve(new Response('', { status: 404 })),
      ),
    ).rejects.toThrow(/HTTP 404/);
  });

  it('is named by a plain number', () => {
    expect(positiveInteger('1234', 'run')).toBe(1234);
    for (const value of [undefined, '', '0', '-1', '1.5', '1e3', '12a', '99999999999999999999']) {
      expect(() => positiveInteger(value, 'run'), String(value)).toThrow(/positive integer/);
    }
  });
});

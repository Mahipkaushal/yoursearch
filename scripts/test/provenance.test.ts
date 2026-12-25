import { createHash, generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { derElement, derOid, derSequence, encodeDer, TAG } from '../provenance/der.ts';
import { ProvenanceError } from '../provenance/error.ts';
import { fetchLogEntry, inclusionRoot, parseLogResponse } from '../provenance/log-entry.ts';
import {
  assertTrustedRootCurrent,
  loadTrustedRoot,
  parseTrustedRoot,
  TRUSTED_ROOT_FILE,
} from '../provenance/trusted-root.ts';
import {
  bundleLogEntry,
  verifyProvenance,
  type ExpectedRelease,
  type Subject,
} from '../provenance/verify.ts';
import { expectedRelease } from '../release-common.ts';
import {
  merkle,
  SIGNED_AT,
  TestSigstore,
  type Evidence,
  type Forgery,
} from './helpers/sigstore.ts';

const fixtures = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'provenance');

/** The rejection code, or 'accepted'. Anything but a ProvenanceError fails the test. */
function outcome(check: () => unknown): string {
  try {
    check();
    return 'accepted';
  } catch (error) {
    if (!(error instanceof ProvenanceError)) throw error;
    return error.code;
  }
}

const tarball = Buffer.from('the exact bytes of a release tarball');
const sha512 = (bytes: Uint8Array): string => createHash('sha512').update(bytes).digest('hex');
const subject: Subject = { name: '@yoursearch/core', version: '0.1.0', sha512: sha512(tarball) };
const expected = expectedRelease('0.1.0', 'a'.repeat(40), 1234, 1);
const sigstore = new TestSigstore();
const trust = parseTrustedRoot(sigstore.trustJson);

/** Both forms of the evidence: the log's answer and the registry's bundle. */
function outcomes(
  evidence: Evidence,
  about: Subject = subject,
  release: ExpectedRelease = expected,
): string[] {
  return [
    outcome(() =>
      verifyProvenance(parseLogResponse(evidence.log, evidence.logIndex), about, release, trust),
    ),
    outcome(() => verifyProvenance(bundleLogEntry(evidence.bundle), about, release, trust)),
  ];
}
const forged = (forgery: Forgery): string[] =>
  outcomes(sigstore.attest(subject, expected, forgery));

/** Change the log's answer before it is parsed. */
function altered(change: (entry: Evidence['log'][string]) => void): string {
  const { log, logIndex } = sigstore.attest(subject, expected);
  for (const entry of Object.values(log)) change(entry);
  return outcome(() => verifyProvenance(parseLogResponse(log, logIndex), subject, expected, trust));
}
const flip = (base64: string): string => {
  const bytes = Buffer.from(base64, 'base64');
  bytes.writeUInt8(bytes.readUInt8(bytes.length - 1) ^ 1, bytes.length - 1);
  return bytes.toString('base64');
};

describe('provenance: recorded public evidence, against the real Sigstore root', () => {
  // A release from a tag, and a scoped package released through workflow_dispatch. The
  // expected values were written down from the projects' releases, not read from the evidence.
  const cases = [
    {
      file: 'rollup-5.2.1.json',
      subject: {
        name: 'rollup',
        version: '5.2.1',
        sha512:
          '6af124f8b2f1345350fa4869406d1cc66525211f270ab548ab5bb13922e0383827403620257deee6d00ec47c514892c25ea6da73170d5a6fa10fd4fdf6160cb3',
      },
      expected: {
        repository: 'rollup/rollup',
        workflow: '.github/workflows/build-and-tests.yml',
        ref: 'refs/tags/v5.2.1',
        commit: '62e3d5909dd97aa37c9ffa0e3ad0897e39dc3057',
        event: 'push',
        runId: 51136023068,
        runAttempt: 1,
      },
      logIndex: 4549344261,
    },
    {
      file: 'playwright-test-1.66.1.json',
      subject: {
        name: '@playwright/test',
        version: '1.66.1',
        sha512:
          '24356416f18900e1b2a1df290b0eadb3f5f3fc859a2f4ce8f5514b311c1986b1e872ada31288662c9a35bab6414c84878f6386a1d6895fdcbe3b92698bce5380',
      },
      expected: {
        repository: 'microsoft/playwright',
        workflow: '.github/workflows/publish_manual.yml',
        ref: 'refs/heads/release-1.66',
        commit: '1839639ab993d6bdcf1560b028a2673f5fb252f0',
        event: 'workflow_dispatch',
        runId: 50184568332,
      },
      logIndex: 4454523535,
    },
  ];
  const root = loadTrustedRoot();

  it.each(cases)('accepts $subject.name, whose certificate expired long ago', (item) => {
    const { log, bundle } = JSON.parse(readFileSync(join(fixtures, item.file), 'utf8')) as {
      log: unknown;
      bundle: unknown;
    };
    for (const entry of [parseLogResponse(log, item.logIndex), bundleLogEntry(bundle)]) {
      const verified = verifyProvenance(entry, item.subject, item.expected, root);
      expect(verified.logIndex).toBe(item.logIndex);
      expect(verified.commit).toBe(item.expected.commit);

      const other = { ...item.subject, sha512: sha512(tarball) };
      expect(outcome(() => verifyProvenance(entry, other, item.expected, root))).toBe('statement');
      expect(outcome(() => verifyProvenance(entry, item.subject, expected, root))).toBe('identity');
      // Real evidence means nothing to a verifier with another root, and vice versa.
      expect(outcome(() => verifyProvenance(entry, item.subject, item.expected, trust))).toBe(
        'log',
      );
    }
  });
});

describe('provenance: valid evidence', () => {
  it('is accepted, although the signing certificate has expired since', () => {
    const evidence = sigstore.attest(subject, expected);
    expect(outcomes(evidence)).toEqual(['accepted', 'accepted']);
    const verified = verifyProvenance(
      parseLogResponse(evidence.log, evidence.logIndex),
      subject,
      expected,
      trust,
    );
    expect(verified.signedAt).toEqual(SIGNED_AT);
    expect(verified.workflow).toBe(
      'https://github.com/Mahipkaushal/yoursearch/.github/workflows/release.yml@refs/tags/v0.1.0',
    );
  });

  it('is accepted for any attempt only when no attempt is expected', () => {
    const evidence = sigstore.attest(subject, { ...expected, runAttempt: 3 });
    expect(outcomes(evidence)).toEqual(['identity', 'identity']);
    const anyAttempt = expectedRelease('0.1.0', expected.commit, expected.runId);
    expect(outcomes(evidence, subject, anyAttempt)).toEqual(['accepted', 'accepted']);
  });
});

describe('provenance: the tarball and the package', () => {
  it('rejects a tarball with one changed bit', () => {
    const changed = Buffer.from(tarball);
    changed.writeUInt8(changed.readUInt8(0) ^ 1, 0);
    const evidence = sigstore.attest(subject, expected);
    expect(outcomes(evidence, { ...subject, sha512: sha512(changed) })).toEqual([
      'statement',
      'statement',
    ]);
  });

  it('rejects an attestation of other bytes, another package, or another version', () => {
    expect(forged({ sha512: sha512(Buffer.from('other')) })).toEqual(['statement', 'statement']);
    const evidence = sigstore.attest(subject, expected);
    for (const other of [{ name: '@yoursearch/ui' }, { version: '0.1.1' }]) {
      expect(outcomes(evidence, { ...subject, ...other })).toEqual(['statement', 'statement']);
    }
  });
});

describe('provenance: signatures', () => {
  it('rejects an attestation signed with another key than the certificate', () => {
    expect(forged({ rogueSigner: true })).toEqual(['signature', 'signature']);
  });

  it('rejects a bundle whose statement, signature, or certificate is not the logged one', () => {
    const changes: Array<(bundle: Evidence['bundle']) => void> = [
      (b) => (b.dsseEnvelope.payload = flip(b.dsseEnvelope.payload)),
      (b) => (b.dsseEnvelope.payloadType = 'text/plain'),
      (b) => {
        b.dsseEnvelope.signatures.forEach((s) => (s.sig = flip(s.sig)));
      },
      (b) => b.dsseEnvelope.signatures.push({ sig: 'AAAA' }),
      (b) => (b.verificationMaterial.certificate.rawBytes = ''),
      (b) => (b.verificationMaterial.tlogEntries = []),
    ];
    for (const change of changes) {
      const { bundle } = sigstore.attest(subject, expected);
      change(bundle);
      expect(outcome(() => bundleLogEntry(bundle))).toBe('entry');
    }
    expect(outcome(() => bundleLogEntry(undefined))).toBe('entry');
  });
});

describe('provenance: the transparency log', () => {
  it('rejects a missing inclusion proof, checkpoint, or signed timestamp', () => {
    expect(altered((e) => delete e.verification.inclusionProof)).toBe('entry');
    expect(altered((e) => delete e.verification.signedEntryTimestamp)).toBe('entry');
    expect(
      altered((e) => {
        if (e.verification.inclusionProof) e.verification.inclusionProof.checkpoint = '';
      }),
    ).toBe('entry');
  });

  it('rejects an inclusion proof that does not verify', () => {
    const proof = (
      change: (p: NonNullable<Evidence['log'][string]['verification']['inclusionProof']>) => void,
    ): string =>
      altered((e) => {
        if (e.verification.inclusionProof) change(e.verification.inclusionProof);
      });
    expect(proof((p) => (p.hashes[0] = 'ab'.repeat(32)))).toBe('log');
    expect(proof((p) => p.hashes.pop())).toBe('log');
    expect(proof((p) => p.hashes.push('ab'.repeat(32)))).toBe('log');
    expect(proof((p) => (p.hashes = []))).toBe('log');
    expect(proof((p) => (p.logIndex = 4))).toBe('log');
    expect(proof((p) => (p.logIndex = 11))).toBe('log');
    expect(proof((p) => (p.treeSize = 12))).toBe('log');
    expect(proof((p) => (p.rootHash = 'ab'.repeat(32)))).toBe('log');
  });

  it('rejects a checkpoint that the log did not sign', () => {
    const rogue = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey;
    const checkpoint = (change: (old: string, root: Buffer) => string): string =>
      altered((e) => {
        const p = e.verification.inclusionProof;
        if (p) p.checkpoint = change(p.checkpoint, Buffer.from(p.rootHash, 'hex'));
      });
    expect(checkpoint((_, root) => sigstore.checkpoint(11, root, rogue))).toBe('log');
    expect(checkpoint((old) => old.replace('\n11\n', '\n12\n'))).toBe('log');
    expect(checkpoint((old) => old.replaceAll('rekor.sigstore.dev', 'rekor.example'))).toBe('log');
    expect(checkpoint((old) => old.replace('\n\n', '\n'))).toBe('log');
    expect(checkpoint((old) => old.slice(0, old.indexOf('\n\n') + 2))).toBe('log');
    // Correctly signed, but for another tree than the proof's.
    expect(checkpoint((_, root) => sigstore.checkpoint(12, root))).toBe('log');
    expect(checkpoint(() => sigstore.checkpoint(11, Buffer.alloc(32)))).toBe('log');
  });

  it('rejects an entry whose body, time, index, or log was changed', () => {
    expect(altered((e) => (e.body = flip(e.body)))).toBe('log');
    expect(altered((e) => (e.integratedTime += 1))).toBe('log');
    expect(altered((e) => (e.logID = 'ab'.repeat(32)))).toBe('log');
    expect(altered((e) => (e.logIndex += 1))).toBe('entry');
    const { log, logIndex } = sigstore.attest(subject, expected);
    expect(outcome(() => parseLogResponse(log, logIndex + 1))).toBe('entry');
  });

  it('rejects correctly logged entries that are not one attestation', () => {
    for (const body of ['not json', '{}', '{"kind":"hashedrekord","apiVersion":"0.0.1"}']) {
      const { log, logIndex } = sigstore.record(Buffer.from(body));
      const entry = parseLogResponse(log, logIndex);
      expect(outcome(() => verifyProvenance(entry, subject, expected, trust))).toBe('entry');
    }
  });

  it('rejects a missing entry, an unreachable log, and an unreadable answer', async () => {
    const answers: Array<() => Promise<Response>> = [
      () => Promise.resolve(new Response('{"code":404}', { status: 404 })),
      () => Promise.reject(new TypeError('fetch failed')),
      () => Promise.resolve(new Response('<html>')),
      () => Promise.resolve(Response.json({})),
    ];
    for (const answer of answers) {
      await expect(fetchLogEntry(7, answer)).rejects.toMatchObject({ code: 'entry' });
    }
  });

  it('follows inclusion proofs of every position in trees of 1 to 33 entries', () => {
    for (let size = 1; size <= 33; size++) {
      const leaves = Array.from({ length: size }, (_, i) => Buffer.from(`leaf ${String(i)}`));
      for (const [index, leaf] of leaves.entries()) {
        const { root, proof } = merkle(leaves, index);
        expect(inclusionRoot(leaf, index, size, proof).equals(root)).toBe(true);
        if (proof.length > 0) {
          const short = (): Buffer => inclusionRoot(leaf, index, size, proof.slice(0, -1));
          expect(short).toThrow(/too short/);
        }
      }
    }
  });
});

describe('provenance: the signing certificate', () => {
  it('rejects one that was expired or not yet valid at the logged signing time', () => {
    expect(forged({ validity: [-20, -10] })).toEqual(['certificate', 'certificate']);
    expect(forged({ validity: [10, 20] })).toEqual(['certificate', 'certificate']);
  });

  it('rejects an untrusted authority, even one with the trusted name', () => {
    expect(forged({ rogueAuthority: true })).toEqual(['certificate', 'certificate']);
  });

  it('rejects a broken chain, a non-authority issuer, and no authority at that time', () => {
    const evidence = sigstore.attest(subject, expected);
    const entry = parseLogResponse(evidence.log, evidence.logIndex);
    const [authority] = sigstore.trustJson.certificateAuthorities;
    const chain = authority?.certChain.certificates ?? [];
    const validFor = authority?.validFor ?? { start: '' };
    const withAuthority = (
      certificates: ReadonlyArray<{ rawBytes: string }>,
      period = validFor,
    ): string =>
      outcome(() =>
        verifyProvenance(
          entry,
          subject,
          expected,
          parseTrustedRoot({
            ...sigstore.trustJson,
            certificateAuthorities: [{ certChain: { certificates }, validFor: period }],
          }),
        ),
      );
    expect(withAuthority(chain)).toBe('accepted');
    expect(withAuthority(chain.slice(0, 1))).toBe('certificate'); // no root
    expect(withAuthority(chain.slice(1))).toBe('certificate'); // no intermediate
    expect(withAuthority([...chain].reverse())).toBe('certificate');
    expect(withAuthority([])).toBe('certificate');
    expect(withAuthority(chain, { ...validFor, end: '2026-01-01T00:00:00Z' })).toBe('certificate');

    const demoted = new TestSigstore({ intermediateIsAuthority: false });
    const other = demoted.attest(subject, expected);
    expect(
      outcome(() =>
        verifyProvenance(
          parseLogResponse(other.log, other.logIndex),
          subject,
          expected,
          parseTrustedRoot(demoted.trustJson),
        ),
      ),
    ).toBe('certificate');
  });

  it('rejects one that is not for signing code or has an unknown critical extension', () => {
    expect(forged({ noCodeSigning: true })).toEqual(['certificate', 'certificate']);
    expect(forged({ criticalExtension: true })).toEqual(['certificate', 'certificate']);
  });

  it('rejects one that no trusted certificate log timestamped', () => {
    expect(forged({ noCertificateTimestamp: true })).toEqual(['certificate', 'certificate']);
    expect(forged({ rogueCertificateLog: true })).toEqual(['certificate', 'certificate']);
  });
});

describe('provenance: the release identity', () => {
  const repository = 'https://github.com/Mahipkaushal/yoursearch';
  const workflow = `${repository}/.github/workflows/release.yml@refs/tags/v0.1.0`;
  const cases: Array<[string, Forgery]> = [
    ['another issuer', { claims: { 8: 'https://accounts.example.com' } }],
    ['another repository', { claims: { 12: 'https://github.com/someone/yoursearch' } }],
    ['a repository that differs only in case', { claims: { 12: repository.toLowerCase() } }],
    ['another workflow file', { identity: workflow.replace('release.yml', 'ci.yml') }],
    ['a called workflow', { claims: { 9: workflow.replace('release.yml', 'called.yml') } }],
    ['a calling workflow', { claims: { 18: workflow.replace('release.yml', 'caller.yml') } }],
    ['a longer identity', { identity: `${workflow}-rc.1` }],
    ['another tag', { claims: { 14: 'refs/tags/v0.1.1' } }],
    ['a branch', { claims: { 14: 'refs/heads/v0.1.0' } }],
    ['another commit', { claims: { 13: 'b'.repeat(40) } }],
    ['another workflow commit', { claims: { 10: 'b'.repeat(40) } }],
    ['another calling workflow commit', { claims: { 19: 'b'.repeat(40) } }],
    ['another event', { claims: { 20: 'push' } }],
    ['a self-hosted runner', { claims: { 11: 'self-hosted' } }],
    ['another run', { claims: { 21: `${repository}/actions/runs/12345/attempts/1` } }],
    ['another attempt', { claims: { 21: `${repository}/actions/runs/1234/attempts/2` } }],
    ['a missing issuer', { claims: { 8: undefined } }],
    ['a missing run', { claims: { 21: undefined } }],
    ['a missing repository id', { claims: { 15: undefined } }],
  ];
  it.each(cases)('rejects %s', (_, forgery) => {
    expect(forged(forgery)).toEqual(['identity', 'identity']);
  });

  it('rejects evidence of a whole other release', () => {
    for (const other of [
      { repository: 'someone/yoursearch' },
      { workflow: '.github/workflows/other.yml' },
      { ref: 'refs/heads/main' },
      { commit: 'b'.repeat(40) },
      { runId: 99 },
    ]) {
      const evidence = sigstore.attest(subject, { ...expected, ...other });
      expect(outcomes(evidence)).toEqual(['identity', 'identity']);
    }
  });
});

describe('provenance: trust data', () => {
  it('pins the trusted root byte for byte and reads its logs and authorities', () => {
    const bytes = readFileSync(TRUSTED_ROOT_FILE);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(
      '6494e21ea73fa7ee769f85f57d5a3e6a08725eae1e38c755fc3517c9e6bc0b66',
    );
    const root = loadTrustedRoot();
    expect(root.logs.map((log) => log.host)).toEqual(['rekor.sigstore.dev']);
    expect(root.certificateLogs).toHaveLength(2);
    expect(root.authorities).toHaveLength(2);
  });

  it('is rejected when Sigstore serves another root, or none', async () => {
    const pinned = Buffer.from('pinned');
    const serve =
      (sha256: string): typeof fetch =>
      (url) => {
        const file = (url as string).split('/').at(-1);
        const signed = {
          'timestamp.json': { meta: { 'snapshot.json': { version: 7 } } },
          '7.snapshot.json': { meta: { 'targets.json': { version: 3 } } },
          '3.targets.json': { targets: { 'trusted_root.json': { hashes: { sha256 } } } },
        }[file ?? ''];
        return Promise.resolve(
          signed === undefined ? new Response('', { status: 404 }) : Response.json({ signed }),
        );
      };
    const current = createHash('sha256').update(pinned).digest('hex');
    await expect(assertTrustedRootCurrent(serve(current), pinned)).resolves.toBeUndefined();
    await expect(assertTrustedRootCurrent(serve('ab'.repeat(32)), pinned)).rejects.toMatchObject({
      code: 'trust',
    });
    for (const answer of [
      () => Promise.reject(new TypeError('fetch failed')),
      () => Promise.resolve(new Response('', { status: 500 })),
      () => Promise.resolve(Response.json({ signed: {} })),
    ]) {
      await expect(assertTrustedRootCurrent(answer, pinned)).rejects.toMatchObject({
        code: 'trust',
      });
    }
  });
});

describe('provenance: DER', () => {
  it('reads what it writes, for short and long lengths', () => {
    for (const size of [0, 1, 127, 128, 255, 256, 65_536]) {
      const node = derElement(encodeDer(TAG.octetString, Buffer.alloc(size, 1)), TAG.octetString);
      expect(node.content).toHaveLength(size);
    }
    const id = Buffer.from('060a2b0601040183bf300108', 'hex');
    expect(derOid(derElement(id))).toBe('1.3.6.1.4.1.57264.1.8');
  });

  it('rejects anything that is not strict DER', () => {
    const invalid = {
      empty: '',
      'truncated content': '0405aabb',
      'truncated length': '0482',
      'trailing bytes': '0401aabb',
      'indefinite length': '30800000',
      'length not minimal': '048101aa',
      'length with a leading zero': `04820080${'aa'.repeat(128)}`,
      'multi-byte tag': '1f0100',
    };
    for (const [name, hex] of Object.entries(invalid)) {
      expect(() => derElement(Buffer.from(hex, 'hex')), name).toThrow(/^DER: /);
    }
    expect(() => derElement(Buffer.from('0400', 'hex'), TAG.sequence)).toThrow(/expected 0x30/);
    expect(() => derSequence(Buffer.from('040004', 'hex'))).toThrow(/truncated/);
    expect(() => derOid(derElement(Buffer.from('060181', 'hex')))).toThrow(/truncated OID/);
  });
});

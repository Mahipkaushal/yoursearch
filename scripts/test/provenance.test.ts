import { createHash, generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { parseCertificate } from '../provenance/certificate.ts';
import { derElement, derOid, derSequence, derTime, encodeDer, TAG } from '../provenance/der.ts';
import { ProvenanceError } from '../provenance/error.ts';
import { fetchLogEntry, inclusionRoot, parseLogResponse } from '../provenance/log-entry.ts';
import {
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
  extension,
  generalizedTime,
  KEY_USAGE,
  merkle,
  oid,
  SIGNED_AT,
  TestSigstore,
  uri,
  utf8,
  type Evidence,
  type Forgery,
} from './helpers/sigstore.ts';

const fixtures = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'provenance');

/**
 * The rejection ("code: message"), or 'accepted'. The tests compare the message, because the
 * code alone cannot tell the check under test from another one that fails too. Anything but a
 * ProvenanceError fails the test.
 */
function outcome(check: () => unknown): string {
  try {
    check();
    return 'accepted';
  } catch (error) {
    if (!(error instanceof ProvenanceError)) throw error;
    return error.message;
  }
}

const tarball = Buffer.from('the exact bytes of a release tarball');
const sha512 = (bytes: Uint8Array): string => createHash('sha512').update(bytes).digest('hex');
const subject: Subject = { name: '@yoursearch/core', version: '0.1.0', sha512: sha512(tarball) };
const expected = expectedRelease('0.1.0', 'a'.repeat(40), 1234, 1);
const sigstore = new TestSigstore();
const trust = parseTrustedRoot(sigstore.trustJson);

/** Require one outcome for both forms of the evidence: the log's answer and the bundle. */
function expectOutcome(
  evidence: Evidence,
  message: RegExp,
  { about = subject, release = expected, root = trust } = {},
): void {
  const { log, logIndex, bundle } = evidence;
  const fromLog = outcome(() =>
    verifyProvenance(parseLogResponse(log, logIndex), about, release, root),
  );
  const fromBundle = outcome(() => verifyProvenance(bundleLogEntry(bundle), about, release, root));
  expect(fromLog).toMatch(message);
  expect(fromBundle).toMatch(message);
}
const expectForged = (forgery: Forgery, message: RegExp): void => {
  expectOutcome(sigstore.attest(subject, expected, forgery), message);
};
const accepted = /^accepted$/;

type LogAnswer = Evidence['log'][string];
type InclusionProof = NonNullable<LogAnswer['verification']['inclusionProof']>;

/** Change the log's answer before it is parsed. */
function altered(change: (entry: LogAnswer) => void): string {
  const { log, logIndex } = sigstore.attest(subject, expected);
  for (const entry of Object.values(log)) change(entry);
  return outcome(() => verifyProvenance(parseLogResponse(log, logIndex), subject, expected, trust));
}
const alteredProof = (change: (proof: InclusionProof) => void): string =>
  altered((entry) => {
    if (entry.verification.inclusionProof) change(entry.verification.inclusionProof);
  });
const flip = (base64: string): string => {
  const bytes = Buffer.from(base64, 'base64');
  bytes.writeUInt8(bytes.readUInt8(bytes.length - 1) ^ 1, bytes.length - 1);
  return bytes.toString('base64');
};

describe('provenance: recorded public evidence, against the real Sigstore root', () => {
  // Where the expected values come from (2026-12-25). Digest: the registry's tarball. Ids,
  // workflow, ref, commit, event, and attempt: GitHub's API for the repository and the run.
  // Environment: the publishing job in the workflow file at that commit. Only the run id was
  // found through the evidence itself, as the link to the run.
  const cases: Array<{
    file: string;
    subject: Subject;
    expected: ExpectedRelease;
    logIndex: number;
  }> = [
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
        repositoryId: '35640229',
        ownerId: '12554859',
        workflow: '.github/workflows/build-and-tests.yml',
        ref: 'refs/tags/v5.2.1',
        commit: '62e3d5909dd97aa37c9ffa0e3ad0897e39dc3057',
        event: 'push',
        environment: undefined,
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
        repositoryId: '221981891',
        ownerId: '6154722',
        workflow: '.github/workflows/publish_manual.yml',
        ref: 'refs/heads/release-1.66',
        commit: '1839639ab993d6bdcf1560b028a2673f5fb252f0',
        event: 'workflow_dispatch',
        environment: undefined,
        runId: 50184568332,
      },
      logIndex: 4454523535,
    },
    {
      // Signed by a job with `environment: npm-publish`, the name this project uses too.
      file: 'biome-2.6.12.json',
      subject: {
        name: '@biomejs/biome',
        version: '2.6.12',
        sha512:
          '80e0686e51f5c83c060c1960d2e93c95cf86c329df723dfc1735258d1451fba6c6f26f9e84af858d17f735badcc1147dd2fdffe2506cd3dfd68667f3c7ebe244',
      },
      expected: {
        repository: 'biomejs/biome',
        repositoryId: '671654508',
        ownerId: '140182603',
        workflow: '.github/workflows/release.yml',
        ref: 'refs/heads/main',
        commit: '691c06857888c5107cf320e5441cf38f5b6ec0dc',
        event: 'push',
        environment: 'npm-publish',
        runId: 51151371697,
        runAttempt: 1,
      },
      logIndex: 4550049423,
    },
  ];
  const root = loadTrustedRoot();

  describe.each(cases)('$subject.name', (item) => {
    const { log, bundle } = JSON.parse(readFileSync(join(fixtures, item.file), 'utf8')) as {
      log: Evidence['log'];
      bundle: Evidence['bundle'];
    };
    const evidence = { log, bundle, logIndex: item.logIndex };

    it('is accepted, although its certificate expired long ago', () => {
      expectOutcome(evidence, accepted, { about: item.subject, release: item.expected, root });
      const entry = bundleLogEntry(bundle);
      const verified = verifyProvenance(entry, item.subject, item.expected, root);
      expect(verified.logIndex).toBe(item.logIndex);
      expect(verified.commit).toBe(item.expected.commit);
    });

    it('is rejected for other bytes, and with another trusted root', () => {
      const about = { ...item.subject, sha512: sha512(tarball) };
      expectOutcome(evidence, /^statement: /, { about, release: item.expected, root });
      const release = item.expected;
      expectOutcome(evidence, /^log: log \w+ is not trusted$/, { about: item.subject, release });
    });

    it('is rejected when any one expected identity value differs', () => {
      const changes: Array<[Partial<ExpectedRelease>, RegExp]> = [
        [{ repository: 'someone/else' }, /^identity: repository is /],
        [{ repositoryId: '1' }, /^identity: repository id is /],
        [{ ownerId: '1' }, /^identity: owner id is /],
        [{ workflow: '.github/workflows/other.yml' }, /^identity: workflow identity is /],
        [{ ref: 'refs/tags/v0.0.1' }, /^identity: ref is /],
        [{ commit: 'b'.repeat(40) }, /^identity: commit is /],
        [{ event: 'schedule' }, /^identity: event is /],
        [{ environment: 'staging' }, /^identity: environment is /],
        [
          { environment: item.expected.environment === undefined ? 'npm-publish' : undefined },
          /^identity: environment is /,
        ],
        [{ runId: 1 }, /^identity: run is /],
        [{ runAttempt: 2 }, /^identity: run is /],
      ];
      for (const [change, message] of changes) {
        const release = { ...item.expected, ...change };
        expectOutcome(evidence, message, { about: item.subject, release, root });
      }
    });
  });
});

describe('provenance: valid evidence', () => {
  it('is accepted, although the signing certificate has expired since', () => {
    const evidence = sigstore.attest(subject, expected);
    expectOutcome(evidence, accepted);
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
    expectOutcome(evidence, /^identity: run is /);
    const release = expectedRelease('0.1.0', expected.commit, expected.runId);
    expectOutcome(evidence, accepted, { release });
  });
});

describe('provenance: the tarball and the package', () => {
  it('rejects a tarball with one changed bit', () => {
    const changed = Buffer.from(tarball);
    changed.writeUInt8(changed.readUInt8(0) ^ 1, 0);
    const about = { ...subject, sha512: sha512(changed) };
    expectOutcome(sigstore.attest(subject, expected), /^statement: /, { about });
  });

  it('rejects an attestation of other bytes, another package, or another version', () => {
    expectForged({ sha512: sha512(Buffer.from('other')) }, /^statement: /);
    const evidence = sigstore.attest(subject, expected);
    for (const other of [{ name: '@yoursearch/ui' }, { version: '0.1.1' }]) {
      expectOutcome(evidence, /^statement: /, { about: { ...subject, ...other } });
    }
  });

  it('refuses to work with anything but a SHA-512', () => {
    const { log, logIndex } = sigstore.attest(subject, expected);
    const entry = parseLogResponse(log, logIndex);
    for (const digest of ['', 'ab', subject.sha512.toUpperCase()]) {
      const about = { ...subject, sha512: digest };
      expect(() => verifyProvenance(entry, about, expected, trust)).toThrow(/not SHA-512 hex/);
    }
  });
});

describe('provenance: signatures', () => {
  it('rejects an attestation signed with another key than the certificate', () => {
    expectForged({ rogueSigner: true }, /^signature: the attestation signature is invalid$/);
  });

  it('rejects a bundle whose statement, signature, or certificate is not the logged one', () => {
    const different = /^entry: the bundle and its log entry describe different attestations$/;
    const incomplete = /^entry: expected one log entry and one signature in the bundle$/;
    const changes: Array<[(bundle: Evidence['bundle']) => void, RegExp]> = [
      [(b) => (b.dsseEnvelope.payload = flip(b.dsseEnvelope.payload)), different],
      [(b) => (b.dsseEnvelope.payloadType = 'text/plain'), different],
      [
        (b) => {
          b.dsseEnvelope.signatures.forEach((s) => (s.sig = flip(s.sig)));
        },
        different,
      ],
      [(b) => (b.verificationMaterial.certificate.rawBytes = ''), different],
      [(b) => b.dsseEnvelope.signatures.push({ sig: 'AAAA' }), incomplete],
      [(b) => (b.dsseEnvelope.signatures = []), incomplete],
      [(b) => (b.dsseEnvelope.payload = undefined as never), incomplete],
      [(b) => (b.verificationMaterial.tlogEntries = []), incomplete],
      [
        (b) => b.verificationMaterial.tlogEntries.push(...b.verificationMaterial.tlogEntries),
        incomplete,
      ],
    ];
    for (const [change, message] of changes) {
      const { bundle } = sigstore.attest(subject, expected);
      change(bundle);
      expect(outcome(() => bundleLogEntry(bundle))).toMatch(message);
    }
    expect(outcome(() => bundleLogEntry(undefined))).toMatch(incomplete);
  });
});

describe('provenance: the transparency log', () => {
  it('rejects a missing inclusion proof, checkpoint, or signed timestamp', () => {
    expect(altered((e) => delete e.verification.inclusionProof)).toMatch(/inclusion proof is miss/);
    expect(altered((e) => delete e.verification.signedEntryTimestamp)).toMatch(
      /^entry: signed entry timestamp is missing$/,
    );
    expect(alteredProof((p) => (p.checkpoint = ''))).toMatch(/^entry: checkpoint is missing$/);
  });

  it('rejects numbers and lists that are none', () => {
    const missing = /^entry: inclusion proof (?:tree size|index) is missing$/;
    for (const value of [-1, 1.5, 2 ** 53, '11 ', '-1', '1e1', null, true] as number[]) {
      expect(alteredProof((p) => (p.treeSize = value))).toMatch(missing);
      expect(alteredProof((p) => (p.logIndex = value))).toMatch(missing);
    }
    const noProof = /^entry: inclusion proof is missing$/;
    expect(alteredProof((p) => (p.hashes = 'abcd' as never))).toMatch(noProof);
    expect(altered((e) => (e.verification.inclusionProof = [] as never))).toMatch(noProof);
  });

  it('rejects an inclusion proof that does not verify', () => {
    const other = 'ab'.repeat(32);
    const notIncluded = /^log: the inclusion proof does not lead to the checkpoint$/;
    const otherTree = /^log: the inclusion proof and the checkpoint name different trees$/;
    expect(alteredProof((p) => (p.hashes[0] = other))).toMatch(notIncluded);
    expect(alteredProof((p) => (p.logIndex = 4))).toMatch(notIncluded);
    expect(alteredProof((p) => p.hashes.pop())).toMatch(/^log: inclusion proof is too short$/);
    expect(alteredProof((p) => (p.hashes = []))).toMatch(/^log: inclusion proof is too short$/);
    expect(alteredProof((p) => p.hashes.push(other))).toMatch(/^log: inclusion proof is too long$/);
    expect(alteredProof((p) => (p.hashes[0] = 'ab'.repeat(31)))).toMatch(/^log: malformed incl/);
    expect(alteredProof((p) => (p.hashes[0] = 'ab'.repeat(33)))).toMatch(/^log: malformed incl/);
    expect(alteredProof((p) => (p.logIndex = 11))).toMatch(/^log: .* index out of range$/);
    expect(alteredProof((p) => (p.treeSize = 12))).toMatch(otherTree);
    expect(alteredProof((p) => (p.rootHash = other))).toMatch(otherTree);
  });

  it('rejects a checkpoint that the log did not sign, under its own name and key', () => {
    const key = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey;
    const checkpoint = (change: (old: string, root: Buffer) => string): string =>
      alteredProof((p) => (p.checkpoint = change(p.checkpoint, Buffer.from(p.rootHash, 'hex'))));
    const unsigned = /^log: the checkpoint is not signed by the trusted log$/;
    expect(checkpoint((_, root) => sigstore.checkpoint(11, root))).toBe('accepted');
    expect(checkpoint((_, root) => sigstore.checkpoint(11, root, { key }))).toMatch(unsigned);
    expect(checkpoint((old) => old.replace('\n11\n', '\n12\n'))).toMatch(unsigned);
    expect(checkpoint((old) => old.slice(0, old.indexOf('\n\n') + 2))).toMatch(unsigned);
    // Signed with the right key, but in another log's name or with another key's hint.
    for (const change of [{ signer: 'rekor.example' }, { hint: Buffer.alloc(4) }]) {
      expect(checkpoint((_, root) => sigstore.checkpoint(11, root, change))).toMatch(unsigned);
    }
    const malformed = /^log: malformed checkpoint$/;
    expect(checkpoint((old) => old.replace('\n\n', '\n'))).toMatch(malformed);
    for (const origin of ['rekor.example - 1', 'rekor.sigstore.dev.example - 1', '']) {
      expect(checkpoint((_, root) => sigstore.checkpoint(11, root, { origin }))).toMatch(malformed);
    }
    // A size that is not written as the log writes it, and a signature line with more on it.
    const note = (size: string) => (old: string) => old.replace('\n11\n', `\n${size}\n`);
    for (const size of ['011', '11 ', '0x0b', '']) {
      expect(checkpoint(note(size))).toMatch(unsigned);
    }
    expect(checkpoint((old) => old.replace(/\n$/, ' more\n'))).toMatch(unsigned);
    expect(checkpoint((old) => old.replace(/ \S+\n$/, '\n'))).toMatch(unsigned);
    // Correctly signed, but for another tree than the proof's.
    const otherTree = /^log: the inclusion proof and the checkpoint name different trees$/;
    expect(checkpoint((_, root) => sigstore.checkpoint(12, root))).toMatch(otherTree);
    expect(checkpoint(() => sigstore.checkpoint(11, Buffer.alloc(32)))).toMatch(otherTree);
  });

  it('rejects an entry whose body, time, index, or log was changed', () => {
    const timestamp = /^log: the signed entry timestamp is invalid$/;
    expect(altered((e) => (e.body = flip(e.body)))).toMatch(timestamp);
    expect(altered((e) => (e.integratedTime += 1))).toMatch(timestamp);
    expect(altered((e) => (e.logID = 'ab'.repeat(32)))).toMatch(/^log: log \w+ is not trusted$/);
    expect(altered((e) => (e.logIndex += 1))).toMatch(/^entry: the log answered with another/);
    const { log, logIndex } = sigstore.attest(subject, expected);
    const other = outcome(() => parseLogResponse(log, logIndex + 1));
    expect(other).toMatch(/^entry: the log answered with another/);
    const { bundle } = sigstore.attest(subject, expected);
    for (const entry of bundle.verificationMaterial.tlogEntries) entry.logIndex = '4000000006';
    expect(
      outcome(() => verifyProvenance(bundleLogEntry(bundle), subject, expected, trust)),
    ).toMatch(timestamp);
  });

  it('trusts a log key only while it was valid', () => {
    const evidence = sigstore.attest(subject, expected);
    for (const validFor of [
      { start: '2025-01-01T00:00:00Z', end: '2026-01-15T11:59:59Z' },
      { start: '2026-01-15T12:00:01Z' },
    ]) {
      const tlogs = sigstore.trustJson.tlogs.map((log) => ({
        ...log,
        publicKey: { ...log.publicKey, validFor },
      }));
      const root = parseTrustedRoot({ ...sigstore.trustJson, tlogs });
      expectOutcome(evidence, /^log: log \w+ is not trusted$/, { root });
    }
  });

  it('rejects correctly logged entries that are not one npm attestation', () => {
    for (const body of ['not json', 'null', '{}', '{"kind":"dsse","apiVersion":"0.0.1"}']) {
      const { log, logIndex } = sigstore.record(Buffer.from(body));
      const entry = parseLogResponse(log, logIndex);
      const result = outcome(() => verifyProvenance(entry, subject, expected, trust));
      expect(result, body).toMatch(/^entry: /);
    }
    const kind = /^entry: the log entry is not a single-signature DSSE attestation$/;
    expectForged({ entry: (e) => (e.kind = 'intoto') }, kind);
    expectForged({ entry: (e) => (e.apiVersion = '0.0.2') }, kind);
    expectForged({ entry: (e) => (e.spec.payloadHash.algorithm = 'sha512') }, kind);
    expectForged({ entry: (e) => (e.spec.signatures = []) }, kind);
    expectForged({ entry: (e) => (e.spec.payloadHash.value = undefined as never) }, kind);
    for (const field of ['signature', 'verifier'] as const) {
      const entry: Forgery['entry'] = (e) => {
        e.spec.signatures.forEach((s) => (s[field] = undefined as never));
      };
      expectForged({ entry }, kind);
    }
    expectForged({ entry: (e) => e.spec.signatures.push(...e.spec.signatures) }, kind);
    // Two certificates, of which a reader could pick either.
    const twice = (pem: string): string => {
      const text = Buffer.from(pem, 'base64').toString();
      return Buffer.from(text + text).toString('base64');
    };
    expectForged(
      {
        entry: (e) => {
          e.spec.signatures.forEach((s) => (s.verifier = twice(s.verifier)));
        },
      },
      /^certificate: expected exactly one PEM certificate$/,
    );
  });

  it('rejects an answer with two entries, and one that the log calls an error', async () => {
    const { log, logIndex } = sigstore.attest(subject, expected);
    const answer = (json: unknown, status: number) => () =>
      Promise.resolve(Response.json(json, { status }));
    await expect(fetchLogEntry(logIndex, answer(log, 200))).resolves.toMatchObject({ logIndex });
    await expect(fetchLogEntry(logIndex, answer(log, 500))).rejects.toThrow(/HTTP 500/);
    const other = sigstore.attest(subject, expected).log;
    await expect(fetchLogEntry(logIndex, answer({ ...log, ...other }, 200))).rejects.toThrow(
      /expected exactly one log entry/,
    );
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
  /** Evidence from a Sigstore whose own authorities are forged. */
  const expectAuthority = (
    forgery: ConstructorParameters<typeof TestSigstore>[0],
    message: RegExp,
  ): void => {
    const other = new TestSigstore(forgery);
    const root = parseTrustedRoot(other.trustJson);
    expectOutcome(other.attest(subject, expected), message, { root });
  };

  it('must have been valid at the logged signing time', () => {
    const message = /signing certificate is not valid at the logged signing time/;
    expectForged({ validity: [-20, -10] }, message);
    expectForged({ validity: [10, 20] }, message);
    expectForged({ validity: [0, 0] }, accepted);
  });

  it('must have dates that exist, whatever they would be compared with', () => {
    const from = generalizedTime('20260115115900Z');
    const until = (text: string): Forgery => ({ dates: [from, generalizedTime(text)] });
    expectForged(until('20260115120900Z'), accepted);
    // Month 13 and more, day 30 of February, and hour 24, which OpenSSL lets pass.
    for (const text of [
      '20261315115000Z',
      '99999999999999Z',
      '20260230115000Z',
      '20260115240000Z',
    ]) {
      expectForged(until(text), /^certificate: DER: invalid time$/);
    }
    // A fraction, an offset, and no seconds: whichever parser refuses them first.
    for (const text of ['20260115120900.5Z', '20260115120900+0000', '202601151209Z']) {
      expectForged(until(text), /^certificate: /);
    }
  });

  it('must come from a trusted authority, not from one with the same name', () => {
    expectForged({ rogueAuthority: true }, /signing certificate: signature is invalid/);
    const message = /signing certificate was not issued by the next certificate in the chain/;
    expectForged({ issuer: 'another-authority' }, message);
    expectForged({ authorityKey: Buffer.alloc(20) }, message);
    expectAuthority(
      { intermediate: { issuer: 'another-root' } },
      /authority certificate 1 was not issued by the next certificate/,
    );
  });

  it('needs a complete chain, in order, that is trusted at that time', () => {
    const evidence = sigstore.attest(subject, expected);
    const [authority] = sigstore.trustJson.certificateAuthorities;
    const chain = authority?.certChain.certificates ?? [];
    const validFor = authority?.validFor ?? { start: '' };
    const withAuthority = (
      certificates: ReadonlyArray<{ rawBytes: string }>,
      message: RegExp,
      period = validFor,
    ): void => {
      const root = parseTrustedRoot({
        ...sigstore.trustJson,
        certificateAuthorities: [{ certChain: { certificates }, validFor: period }],
      });
      expectOutcome(evidence, message, { root });
    };
    const notIssued = /was not issued by the next certificate in the chain/;
    withAuthority(chain, accepted);
    withAuthority(chain.slice(0, 1), notIssued); // no root
    withAuthority(chain.slice(1), notIssued); // no intermediate
    withAuthority([...chain].reverse(), notIssued);
    const none = /^certificate: no trusted authority at 2026-01-15T12:00:00\.000Z$/;
    withAuthority([], none);
    withAuthority(chain, none, { ...validFor, end: '2026-01-01T00:00:00Z' });
  });

  it('must have authorities that may issue it, and were valid themselves', () => {
    expectAuthority({}, accepted);
    const mayNot = /authority certificate 1 may not issue certificates/;
    expectAuthority({ intermediate: { ca: false } }, mayNot);
    expectAuthority({ intermediate: { keyUsage: KEY_USAGE.crlSign } }, mayNot);
    // The root allows no authority below it, but there is one.
    expectAuthority({ root: { pathLength: 0 } }, /authority certificate 2: path is too long/);
    expectAuthority({ root: { pathLength: 1 } }, accepted);
    for (const days of [
      [-365, -1],
      [1, 365],
    ] as const) {
      expectAuthority(
        { intermediate: { days } },
        /authority certificate 1 is not valid at the logged signing time/,
      );
      expectAuthority(
        { root: { days } },
        /authority certificate 2 is not valid at the logged signing time/,
      );
    }
  });

  it('must be for signing code, and not an authority itself', () => {
    const message = /^certificate: not a code-signing certificate$/;
    expectForged({ noCodeSigning: true }, message);
    expectForged({ keyUsage: KEY_USAGE.keyCertSign }, message);
    expectForged({ authority: true }, /signing certificate is an authority certificate/);
  });

  it('must have no unknown critical extension and no extension twice', () => {
    const critical = extension('1.2.3.4', utf8('x'), true);
    expectForged({ extensions: [critical] }, /unknown critical extension 1\.2\.3\.4/);
    expectForged({ extensions: [extension('1.2.3.4', utf8('x'))] }, accepted);
    const second = extension('1.3.6.1.4.1.57264.1.12', utf8('https://github.com/someone/else'));
    expectForged(
      { extensions: [second] },
      /^certificate: duplicate extension 1\.3\.6\.1\.4\.1\.57264\.1\.12$/,
    );
  });

  it('must have exactly the structure that Sigstore issues', () => {
    const { bundle } = sigstore.attest(subject, expected);
    const der = Buffer.from(bundle.verificationMaterial.certificate.rawBytes, 'base64');
    const [body, ...signature] = derSequence(derElement(der).content).map((node) => node.bytes);
    const fields = derSequence(derElement(body ?? der).content).map((node) => node.bytes);
    const rebuilt = (change: (fields: Buffer[]) => void): Buffer => {
      const changed = [...fields];
      change(changed);
      return encodeDer(TAG.sequence, encodeDer(TAG.sequence, ...changed), ...signature);
    };
    expect(rebuilt(() => undefined).equals(der)).toBe(true);
    expect(() => parseCertificate(der)).not.toThrow();
    const structure = /^not a version 3 certificate with extensions$/;
    const version2 = encodeDer(0xa0, encodeDer(TAG.integer, Buffer.from([1])));
    const uniqueId = encodeDer(0x81, Buffer.from([0, 1]));
    for (const changed of [
      rebuilt((f) => f.splice(0, 1, version2)),
      rebuilt((f) => f.splice(0, 1)),
      rebuilt((f) => f.splice(7, 0, uniqueId)),
      rebuilt((f) => f.splice(7, 1)),
    ]) {
      expect(() => parseCertificate(changed)).toThrow(structure);
    }
    // "Not critical" is the default, and DER never writes a default.
    const written = encodeDer(
      TAG.sequence,
      oid('1.2.3.4'),
      encodeDer(TAG.boolean, Buffer.from([0])),
      encodeDer(TAG.octetString, utf8('x')),
    );
    expectForged({ extensions: [written] }, /^certificate: malformed critical flag$/);
  });

  it('must have been timestamped by a certificate log that was trusted then', () => {
    const invalid = /^certificate: invalid certificate-transparency timestamp$/;
    expectForged({ noCertificateTimestamp: true }, /no certificate-transparency timestamp$/);
    expectForged({ rogueCertificateLog: true }, invalid);
    const change = (at: number, value: number) => (timestamp: Buffer) => {
      const changed = Buffer.from(timestamp);
      changed.writeUInt8(value, at);
      return changed;
    };
    const invert = (at: number) => (timestamp: Buffer) =>
      change(at, timestamp.readUInt8(at) ^ 1)(timestamp);
    const malformed = /^certificate: malformed certificate timestamp$/;
    const algorithm = /^certificate: unsupported certificate timestamp signature$/;
    expectForged({ certificateTimestamp: change(0, 1) }, malformed);
    expectForged({ certificateTimestamp: (t) => t.subarray(0, 40) }, malformed);
    expectForged({ certificateTimestamp: invert(1) }, invalid); // another log
    expectForged({ certificateTimestamp: invert(40) }, invalid); // another time
    expectForged({ certificateTimestamp: change(43, 2) }, algorithm);
    expectForged({ certificateTimestamp: change(44, 1) }, algorithm);
    expectForged({ certificateTimestamp: (t) => Buffer.concat([t, t]) }, algorithm);
    // An extension that is there but holds no timestamp must not pass as "none is wrong".
    const list = /^certificate: malformed timestamp list$/;
    expectForged({ certificateTimestampList: () => Buffer.alloc(2) }, list);
    expectForged({ certificateTimestampList: (l) => Buffer.concat([l, Buffer.alloc(1)]) }, list);
    const truncated = /^certificate: truncated certificate timestamp$/;
    expectForged({ certificateTimestampList: (l) => l.subarray(0, -1) }, truncated);
    expectForged({ certificateTimestampList: () => Buffer.alloc(1) }, truncated);

    const evidence = sigstore.attest(subject, expected);
    for (const validFor of [
      { start: '2025-01-01T00:00:00Z', end: '2026-01-15T11:59:59Z' },
      { start: '2026-01-15T12:00:01Z' },
    ]) {
      const ctlogs = sigstore.trustJson.ctlogs.map((log) => ({
        ...log,
        publicKey: { ...log.publicKey, validFor },
      }));
      expectOutcome(evidence, invalid, {
        root: parseTrustedRoot({ ...sigstore.trustJson, ctlogs }),
      });
    }
  });
});

describe('provenance: the release identity', () => {
  const owner = 'https://github.com/Mahipkaushal';
  const repository = `${owner}/yoursearch`;
  const workflow = `${repository}/.github/workflows/release.yml@refs/tags/v0.1.0`;
  // The name of the rejected claim, what is wrong with it, and the forgery.
  const cases: Array<[string, string, Forgery]> = [
    ['issuer', 'another one', { claims: { 8: 'https://accounts.example.com' } }],
    ['repository', 'another one', { claims: { 12: 'https://github.com/someone/yoursearch' } }],
    ['repository', 'another case', { claims: { 12: repository.toLowerCase() } }],
    ['repository id', 'another one', { claims: { 15: '999999999' } }],
    ['owner', 'another one', { claims: { 16: 'https://github.com/someone' } }],
    ['owner id', 'another one', { claims: { 17: '888888888' } }],
    ['workflow identity', 'another file', { identity: workflow.replace('release.yml', 'ci.yml') }],
    ['workflow identity', 'a longer one', { identity: `${workflow}-rc.1` }],
    [
      'signing workflow',
      'a called one',
      { claims: { 9: workflow.replace('release.yml', 'called.yml') } },
    ],
    [
      'top-level workflow',
      'a calling one',
      { claims: { 18: workflow.replace('release.yml', 'caller.yml') } },
    ],
    ['ref', 'another tag', { claims: { 14: 'refs/tags/v0.1.1' } }],
    ['ref', 'a branch', { claims: { 14: 'refs/heads/v0.1.0' } }],
    ['commit', 'another one', { claims: { 13: 'b'.repeat(40) } }],
    ['signing workflow commit', 'another one', { claims: { 10: 'b'.repeat(40) } }],
    ['top-level workflow commit', 'another one', { claims: { 19: 'b'.repeat(40) } }],
    ['event', 'another one', { claims: { 20: 'push' } }],
    ['runner', 'a self-hosted one', { claims: { 11: 'self-hosted' } }],
    ['environment', 'none', { claims: { 23: undefined } }],
    ['environment', 'another one', { claims: { 23: 'staging' } }],
    ['environment', 'another case', { claims: { 23: 'NPM-publish' } }],
    ['environment', 'an empty one', { claims: { 23: '' } }],
    ['run', 'another one', { claims: { 21: `${repository}/actions/runs/12345/attempts/1` } }],
    ['run', 'another attempt', { claims: { 21: `${repository}/actions/runs/1234/attempts/2` } }],
    ['run', 'no attempt', { claims: { 21: `${repository}/actions/runs/1234/attempts/` } }],
  ];
  it.each(cases)('rejects the %s when it is %s', (claim, _, forgery) => {
    expectForged(forgery, new RegExp(`^identity: ${claim} is "`));
  });

  it('rejects a certificate without one of the claims', () => {
    for (const id of [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21]) {
      expectForged({ claims: { [id]: undefined } }, /^identity: no .* in the certificate$/);
    }
  });

  it('rejects more or other names than one URI', () => {
    const message = /^identity: expected exactly one URI identity$/;
    const dns = encodeDer(0x82, Buffer.from(workflow));
    for (const names of [[], [dns], [uri(workflow), uri(workflow)], [uri(workflow), dns]]) {
      expectForged({ names }, message);
    }
  });

  it('rejects evidence of a whole other release, however consistent it is', () => {
    const others: Array<[Partial<ExpectedRelease>, RegExp]> = [
      [{ repository: 'someone/yoursearch' }, /^identity: repository is /],
      // The names were given up and registered again by someone else.
      [{ repositoryId: '999999999' }, /^identity: repository id is /],
      [{ ownerId: '888888888' }, /^identity: owner id is /],
      [{ workflow: '.github/workflows/other.yml' }, /^identity: workflow identity is /],
      [{ ref: 'refs/heads/main' }, /^identity: ref is /],
      [{ commit: 'b'.repeat(40) }, /^identity: commit is /],
      // Another job of the same run, which the environment does not protect.
      [{ environment: undefined }, /^identity: environment is "undefined", expected "npm-publ/],
      [{ runId: 99 }, /^identity: run is /],
    ];
    for (const [other, message] of others) {
      expectOutcome(sigstore.attest(subject, { ...expected, ...other }), message);
    }
  });
});

describe('provenance: the pinned trusted root', () => {
  it('is pinned byte for byte, and its logs and authorities are read', () => {
    const bytes = readFileSync(TRUSTED_ROOT_FILE);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(
      '6494e21ea73fa7ee769f85f57d5a3e6a08725eae1e38c755fc3517c9e6bc0b66',
    );
    const root = loadTrustedRoot();
    expect(root.logs.map((log) => log.host)).toEqual(['rekor.sigstore.dev']);
    expect(root.certificateLogs).toHaveLength(2);
    expect(root.authorities).toHaveLength(2);
  });

  it('must have readable validity periods', () => {
    const [log] = sigstore.trustJson.tlogs;
    if (log === undefined) throw new Error('no log');
    for (const validFor of [{ start: '' }, { start: '2025-01-01T00:00:00Z', end: 'never' }]) {
      const tlogs = [{ ...log, publicKey: { ...log.publicKey, validFor } }];
      expect(outcome(() => parseTrustedRoot({ ...sigstore.trustJson, tlogs }))).toMatch(
        /^trust: invalid validity period in the trusted root$/,
      );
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
      'length of five bytes': `04850000000001aa`,
    };
    for (const [name, hex] of Object.entries(invalid)) {
      expect(() => derElement(Buffer.from(hex, 'hex')), name).toThrow(/^DER: /);
    }
    expect(() => derElement(Buffer.from('0400', 'hex'), TAG.sequence)).toThrow(/expected 0x30/);
    expect(() => derSequence(Buffer.from('040004', 'hex'))).toThrow(/truncated/);
    expect(() => derOid(derElement(Buffer.from('060181', 'hex')))).toThrow(/truncated OID/);
    expect(() => derOid(derElement(Buffer.from('0c0155', 'hex')))).toThrow(/not an OID/);
    expect(() => derOid(derElement(Buffer.from('0600', 'hex')))).toThrow(/not an OID/);
    const large = derElement(Buffer.from(`060a55${'ff'.repeat(8)}7f`, 'hex'));
    expect(() => derOid(large)).toThrow(/arc too large/);
    // 2.5.29.15 written with a padded arc.
    expect(() => derOid(derElement(Buffer.from('060480551d0f', 'hex')))).toThrow(/not minimal/);
    expect(() => derOid(derElement(Buffer.from('060455801d0f', 'hex')))).toThrow(/not minimal/);
  });

  it('reads both kinds of time, and only dates that exist', () => {
    const read = (tag: number, text: string): string =>
      derTime(derElement(encodeDer(tag, Buffer.from(text)))).toISOString();
    expect(read(TAG.utcTime, '261222184426Z')).toBe('2026-12-22T18:44:26.000Z');
    expect(read(TAG.utcTime, '491231235959Z')).toBe('2049-12-31T23:59:59.000Z');
    expect(read(TAG.utcTime, '500101000000Z')).toBe('1950-01-01T00:00:00.000Z');
    expect(read(TAG.generalizedTime, '20500228000000Z')).toBe('2050-02-28T00:00:00.000Z');
    for (const [tag, text] of [
      [TAG.utcTime, '20261222184426Z'],
      [TAG.utcTime, '261322184426Z'],
      [TAG.utcTime, '260229000000Z'],
      [TAG.utcTime, '2612221844Z'],
      [TAG.generalizedTime, '261222184426Z'],
      [TAG.generalizedTime, '20260101000060Z'],
      [TAG.generalizedTime, '20260101000000.5Z'],
      [TAG.utf8String, '20260101000000Z'],
    ] as const) {
      expect(() => read(tag, text), text).toThrow(/^DER: invalid time$/);
    }
  });
});

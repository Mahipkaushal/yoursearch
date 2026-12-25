/**
 * A miniature Sigstore for tests: its own certificate authority, certificate log, and
 * transparency log, so that every part of the evidence can be forged one at a time and signed
 * correctly otherwise. Nothing here is trusted outside the tests.
 */
import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  sign,
  type KeyObject,
  type KeyPairKeyObjectResult,
} from 'node:crypto';

import {
  certificateTimestampPayload,
  parseCertificate,
  type Certificate,
} from '../../provenance/certificate.ts';
import { encodeDer, TAG } from '../../provenance/der.ts';
import type { TrustedRootJson } from '../../provenance/trusted-root.ts';
import {
  dssePayload,
  npmProvenanceStatement,
  type ExpectedRelease,
  type Subject,
} from '../../provenance/verify.ts';

const EM_DASH = String.fromCodePoint(0x2014);
const HOST = 'rekor.sigstore.dev';
const SCT_OID = '1.3.6.1.4.1.11129.2.4.2';

const ec = (curve = 'P-256'): KeyPairKeyObjectResult =>
  generateKeyPairSync('ec', { namedCurve: curve });
const spki = (key: KeyObject): Buffer => key.export({ format: 'der', type: 'spki' });
const sha256 = (...parts: Uint8Array[]): Buffer =>
  createHash('sha256').update(Buffer.concat(parts)).digest();
const uint = (value: number | bigint, bytes: number): Buffer =>
  Buffer.from(value.toString(16).padStart(bytes * 2, '0'), 'hex');

function oid(dotted: string): Buffer {
  const [first = 0, second = 0, ...rest] = dotted.split('.').map(Number);
  const bytes = [first * 40 + second, ...rest].flatMap((arc) => {
    const digits = [arc & 0x7f];
    for (let left = Math.floor(arc / 128); left > 0; left = Math.floor(left / 128)) {
      digits.unshift((left & 0x7f) | 0x80);
    }
    return digits;
  });
  return encodeDer(TAG.oid, Buffer.from(bytes));
}
const utf8 = (text: string): Buffer => encodeDer(TAG.utf8String, Buffer.from(text));
const sequence = (...parts: Buffer[]): Buffer => encodeDer(TAG.sequence, ...parts);
const name = (cn: string): Buffer => sequence(encodeDer(0x31, sequence(oid('2.5.4.3'), utf8(cn))));
const time = (date: Date): Buffer =>
  encodeDer(0x18, Buffer.from(`${date.toISOString().replace(/[-:T]/g, '').slice(0, 14)}Z`));
const extension = (id: string, value: Buffer, critical = false): Buffer =>
  sequence(
    oid(id),
    ...(critical ? [encodeDer(TAG.boolean, Buffer.from([0xff]))] : []),
    encodeDer(TAG.octetString, value),
  );
const keyUsage = (bits: number): Buffer =>
  extension('2.5.29.15', encodeDer(TAG.bitString, Buffer.from([0, bits])), true);

interface CertificateInput {
  readonly subject: string;
  readonly issuer: string;
  readonly publicKey: KeyObject;
  readonly signer: KeyObject;
  readonly notBefore: Date;
  readonly notAfter: Date;
  readonly extensions: readonly Buffer[];
}

function issue(input: CertificateInput): Buffer {
  const algorithm = sequence(oid('1.2.840.10045.4.3.2')); // ecdsa-with-SHA256
  const body = sequence(
    encodeDer(0xa0, encodeDer(TAG.integer, Buffer.from([2]))),
    encodeDer(TAG.integer, Buffer.concat([Buffer.from([1]), randomBytes(8)])),
    algorithm,
    name(input.issuer),
    sequence(time(input.notBefore), time(input.notAfter)),
    name(input.subject),
    spki(input.publicKey),
    encodeDer(0xa3, sequence(...input.extensions)),
  );
  const signature = sign('sha256', body, input.signer);
  return sequence(body, algorithm, encodeDer(TAG.bitString, Buffer.from([0]), signature));
}

const authorityExtensions = (options: { ca?: boolean; pathLength?: number } = {}): Buffer[] => [
  keyUsage(0x06), // keyCertSign, cRLSign
  extension(
    '2.5.29.19',
    sequence(
      ...(options.ca === false ? [] : [encodeDer(TAG.boolean, Buffer.from([0xff]))]),
      ...(options.pathLength === undefined
        ? []
        : [encodeDer(TAG.integer, Buffer.from([options.pathLength]))]),
    ),
    true,
  ),
];

/** The Merkle root of `leaves`, and the inclusion proof of `index` (RFC 6962 section 2.1). */
export function merkle(
  leaves: readonly Buffer[],
  index: number,
): { root: Buffer; proof: Buffer[] } {
  if (leaves.length === 1)
    return { root: sha256(Buffer.from([0]), leaves[0] as Buffer), proof: [] };
  let split = 1;
  while (split * 2 < leaves.length) split *= 2;
  const inLeft = index < split;
  const left = merkle(leaves.slice(0, split), inLeft ? index : 0);
  const right = merkle(leaves.slice(split), inLeft ? 0 : index - split);
  return {
    root: sha256(Buffer.from([1]), left.root, right.root),
    proof: inLeft ? [...left.proof, right.root] : [...right.proof, left.root],
  };
}

const DAY = 24 * 60 * 60 * 1000;
/** When the test evidence is signed: long ago, so every signing certificate has expired. */
export const SIGNED_AT = new Date('2026-01-15T12:00:00Z');

export interface Forgery {
  /** Fulcio claims to replace, by the last arc of their OID; undefined removes one. */
  readonly claims?: Readonly<Record<number, string | undefined>>;
  /** The certificate's subject alternative name. */
  readonly identity?: string;
  /** Validity of the signing certificate, in minutes from the signing time. */
  readonly validity?: readonly [number, number];
  /** Sign the certificate with an authority of the same name that is not trusted. */
  readonly rogueAuthority?: boolean;
  readonly rogueCertificateLog?: boolean;
  readonly noCertificateTimestamp?: boolean;
  readonly noCodeSigning?: boolean;
  readonly criticalExtension?: boolean;
  /** Sign the attestation with another key than the certificate's. */
  readonly rogueSigner?: boolean;
  /** Attest these bytes instead of the subject's. */
  readonly sha512?: string;
}

export interface Evidence {
  /** The log API's answer. */
  readonly log: Record<string, LogResponse>;
  /** The registry's Sigstore bundle. */
  readonly bundle: ReturnType<TestSigstore['attest']>['bundle'];
  readonly logIndex: number;
}
export interface LogResponse {
  body: string;
  integratedTime: number;
  logID: string;
  logIndex: number;
  verification: {
    inclusionProof?: {
      checkpoint: string;
      hashes: string[];
      logIndex: number;
      rootHash: string;
      treeSize: number;
    };
    signedEntryTimestamp?: string;
  };
}

export class TestSigstore {
  readonly #root = ec();
  readonly #intermediate = ec();
  readonly #log = ec();
  readonly #certificateLog = ec();
  readonly #intermediateDer: Buffer;
  readonly #issuer: Certificate;
  readonly trustJson: TrustedRootJson;

  constructor(options: { intermediateIsAuthority?: boolean } = {}) {
    const period = {
      notBefore: new Date(SIGNED_AT.getTime() - 365 * DAY),
      notAfter: new Date(SIGNED_AT.getTime() + 365 * DAY),
    };
    const rootDer = issue({
      subject: 'test-root',
      issuer: 'test-root',
      publicKey: this.#root.publicKey,
      signer: this.#root.privateKey,
      ...period,
      extensions: authorityExtensions(),
    });
    this.#intermediateDer = issue({
      subject: 'test-intermediate',
      issuer: 'test-root',
      publicKey: this.#intermediate.publicKey,
      signer: this.#root.privateKey,
      ...period,
      extensions: authorityExtensions({
        ca: options.intermediateIsAuthority ?? true,
        ...(options.intermediateIsAuthority === false ? {} : { pathLength: 0 }),
      }),
    });
    this.#issuer = parseCertificate(this.#intermediateDer);
    const validFor = { start: period.notBefore.toISOString() };
    const logJson = (host: string, key: KeyObject): TrustedRootJson['tlogs'][number] => ({
      baseUrl: `https://${host}`,
      publicKey: {
        rawBytes: spki(key).toString('base64'),
        keyDetails: 'PKIX_ECDSA_P256_SHA_256',
        validFor,
      },
    });
    this.trustJson = {
      tlogs: [logJson(HOST, this.#log.publicKey)],
      ctlogs: [logJson('ctfe.sigstore.dev', this.#certificateLog.publicKey)],
      certificateAuthorities: [
        {
          certChain: {
            certificates: [this.#intermediateDer, rootDer].map((der) => ({
              rawBytes: der.toString('base64'),
            })),
          },
          validFor,
        },
      ],
    };
  }

  #signingCertificate(expected: ExpectedRelease, key: KeyObject, forgery: Forgery): Buffer {
    const repository = `https://github.com/${expected.repository}`;
    const workflow = `${repository}/${expected.workflow}@${expected.ref}`;
    const claims: Record<number, string | undefined> = {
      8: 'https://token.actions.githubusercontent.com',
      9: workflow,
      10: expected.commit,
      11: 'github-hosted',
      12: repository,
      13: expected.commit,
      14: expected.ref,
      15: '123456',
      17: '654321',
      18: workflow,
      19: expected.commit,
      20: expected.event,
      21: `${repository}/actions/runs/${String(expected.runId)}/attempts/${String(expected.runAttempt ?? 1)}`,
      ...forgery.claims,
    };
    const minutes = (value: number): Date => new Date(SIGNED_AT.getTime() + value * 60_000);
    const [from, to] = forgery.validity ?? [-1, 9];
    const signer =
      forgery.rogueAuthority === true ? ec().privateKey : this.#intermediate.privateKey;
    const build = (extra: readonly Buffer[]): Buffer =>
      issue({
        subject: '',
        issuer: 'test-intermediate',
        publicKey: key,
        signer,
        notBefore: minutes(from),
        notAfter: minutes(to),
        extensions: [
          keyUsage(0x80), // digitalSignature
          ...(forgery.noCodeSigning === true
            ? []
            : [extension('2.5.29.37', sequence(oid('1.3.6.1.5.5.7.3.3')))]),
          ...(forgery.criticalExtension === true ? [extension('1.2.3.4', utf8('x'), true)] : []),
          extension(
            '2.5.29.17',
            sequence(encodeDer(0x86, Buffer.from(forgery.identity ?? workflow))),
            true,
          ),
          ...Object.entries(claims).flatMap(([id, value]) =>
            value === undefined ? [] : [extension(`1.3.6.1.4.1.57264.1.${id}`, utf8(value))],
          ),
          ...extra,
        ],
      });
    if (forgery.noCertificateTimestamp === true) return build([]);

    // The log signs the certificate body without the timestamp extension. The serial number is
    // random, so sign a body that already holds a placeholder and then replace the placeholder.
    const placeholder = Buffer.alloc(72, 0xaa);
    const timestamp = uint(BigInt(SIGNED_AT.getTime()), 8);
    const list = (signature: Buffer): Buffer => {
      const sct = Buffer.concat([
        Buffer.from([0]),
        sha256(spki(this.#certificateLog.publicKey)),
        timestamp,
        uint(0, 2),
        Buffer.from([4, 3]),
        uint(signature.length, 2),
        signature,
      ]);
      const listed = Buffer.concat([uint(sct.length + 2, 2), uint(sct.length, 2), sct]);
      return extension(SCT_OID, encodeDer(TAG.octetString, listed));
    };
    const draft = parseCertificate(build([list(placeholder)]));
    const payload = certificateTimestampPayload(draft, this.#issuer, timestamp, Buffer.alloc(0));
    const logKey =
      forgery.rogueCertificateLog === true ? ec().privateKey : this.#certificateLog.privateKey;
    const body = sequence(
      ...draft.fields.slice(0, -1).map((field) => field.bytes),
      encodeDer(
        0xa3,
        sequence(
          ...[...draft.extensions.values()]
            .filter((item) => item.oid !== SCT_OID)
            .map((item) => item.bytes),
          list(sign('sha256', payload, logKey)),
        ),
      ),
    );
    return sequence(
      body,
      sequence(oid('1.2.840.10045.4.3.2')),
      encodeDer(TAG.bitString, Buffer.from([0]), sign('sha256', body, signer)),
    );
  }

  /** Sign and log provenance for `subject`, forging what `forgery` names. */
  attest(subject: Subject, expected: ExpectedRelease, forgery: Forgery = {}) {
    const key = ec();
    const certificate = this.#signingCertificate(expected, key.publicKey, forgery);
    const statement = npmProvenanceStatement(
      { ...subject, sha512: forgery.sha512 ?? subject.sha512 },
      expected,
      {
        repositoryId: '123456',
        ownerId: '654321',
        run: `https://github.com/${expected.repository}/actions/runs/${String(expected.runId)}/attempts/${String(expected.runAttempt ?? 1)}`,
      },
    );
    const signer = forgery.rogueSigner === true ? ec().privateKey : key.privateKey;
    const signature = sign('sha256', dssePayload(statement), signer).toString('base64');
    const pem = `-----BEGIN CERTIFICATE-----\n${(certificate.toString('base64').match(/.{1,64}/g) ?? []).join('\n')}\n-----END CERTIFICATE-----\n`;
    const body = Buffer.from(
      JSON.stringify({
        apiVersion: '0.0.1',
        kind: 'dsse',
        spec: {
          payloadHash: {
            algorithm: 'sha256',
            value: sha256(Buffer.from(statement)).toString('hex'),
          },
          signatures: [{ signature, verifier: Buffer.from(pem).toString('base64') }],
        },
      }),
    );
    return this.record(body, { statement, signature, certificate });
  }

  /** Log `body`, correctly signed by this log, between other entries. */
  record(
    body: Buffer,
    parts: { statement: string; signature: string; certificate: Buffer } = {
      statement: '',
      signature: '',
      certificate: Buffer.alloc(0),
    },
  ) {
    const logIndex = 4_000_000_005;
    const integratedTime = SIGNED_AT.getTime() / 1000;
    const logId = sha256(spki(this.#log.publicKey));
    const leaves: Buffer[] = Array.from({ length: 11 }, (_, i) =>
      Buffer.from(`entry ${String(i)}`),
    );
    const index = 5;
    leaves[index] = body;
    const { root, proof } = merkle(leaves, index);
    const checkpoint = this.checkpoint(leaves.length, root);
    const promise = JSON.stringify({
      body: body.toString('base64'),
      integratedTime,
      logID: logId.toString('hex'),
      logIndex,
    });
    const timestamp = sign('sha256', Buffer.from(promise), this.#log.privateKey).toString('base64');
    const log: Record<string, LogResponse> = {
      [randomBytes(40).toString('hex')]: {
        body: body.toString('base64'),
        integratedTime,
        logID: logId.toString('hex'),
        logIndex,
        verification: {
          inclusionProof: {
            checkpoint,
            hashes: proof.map((hash) => hash.toString('hex')),
            logIndex: index,
            rootHash: root.toString('hex'),
            treeSize: leaves.length,
          },
          signedEntryTimestamp: timestamp,
        },
      },
    };
    const bundle = {
      mediaType: 'application/vnd.dev.sigstore.bundle.v0.3+json',
      verificationMaterial: {
        certificate: { rawBytes: parts.certificate.toString('base64') },
        tlogEntries: [
          {
            logIndex: String(logIndex),
            logId: { keyId: logId.toString('base64') },
            kindVersion: { kind: 'dsse', version: '0.0.1' },
            integratedTime: String(integratedTime),
            inclusionPromise: { signedEntryTimestamp: timestamp },
            inclusionProof: {
              logIndex: String(index),
              rootHash: root.toString('base64'),
              treeSize: String(leaves.length),
              hashes: proof.map((hash) => hash.toString('base64')),
              checkpoint: { envelope: checkpoint },
            },
            canonicalizedBody: body.toString('base64'),
          },
        ],
      },
      dsseEnvelope: {
        payload: Buffer.from(parts.statement).toString('base64'),
        payloadType: 'application/vnd.in-toto+json',
        signatures: [{ sig: parts.signature }],
      },
    };
    return { log, bundle, logIndex };
  }

  /** A checkpoint signed by this log, or by `key`. */
  checkpoint(size: number, root: Buffer, key: KeyObject = this.#log.privateKey): string {
    const note = `${HOST} - 1234567890\n${String(size)}\n${root.toString('base64')}\n`;
    const hint = sha256(spki(this.#log.publicKey)).subarray(0, 4);
    const signature = Buffer.concat([hint, sign('sha256', Buffer.from(note), key)]);
    return `${note}\n${EM_DASH} ${HOST} ${signature.toString('base64')}\n`;
  }
}

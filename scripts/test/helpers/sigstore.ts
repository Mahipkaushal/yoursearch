/**
 * A miniature Sigstore for tests: its own certificate authority, certificate log, and
 * transparency log, so that every part of the evidence can be forged one at a time and signed
 * correctly otherwise. Nothing here is trusted outside the tests.
 *
 * It shares two things with the verifier: the DER encoder and the provenance statement. An
 * error in those would not show here, only in the tests with recorded public evidence.
 */
import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  sign,
  type KeyObject,
  type KeyPairKeyObjectResult,
} from 'node:crypto';

import { encodeDer, TAG } from '../../provenance/der.ts';
import type { TrustedRootJson } from '../../provenance/trusted-root.ts';
import {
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

export function oid(dotted: string): Buffer {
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
export const utf8 = (text: string): Buffer => encodeDer(TAG.utf8String, Buffer.from(text));
/** A URI in a subject alternative name. */
export const uri = (text: string): Buffer => encodeDer(0x86, Buffer.from(text));
const sequence = (...parts: Buffer[]): Buffer => encodeDer(TAG.sequence, ...parts);
const name = (cn: string): Buffer => sequence(encodeDer(0x31, sequence(oid('2.5.4.3'), utf8(cn))));
export const generalizedTime = (text: string): Buffer => encodeDer(0x18, Buffer.from(text));
const time = (date: Date): Buffer =>
  generalizedTime(`${date.toISOString().replace(/[-:T]/g, '').slice(0, 14)}Z`);
export const extension = (id: string, value: Buffer, critical = false): Buffer =>
  sequence(
    oid(id),
    ...(critical ? [encodeDer(TAG.boolean, Buffer.from([0xff]))] : []),
    encodeDer(TAG.octetString, value),
  );
/** Bits of the KeyUsage extension. */
export const KEY_USAGE = { digitalSignature: 0x80, keyCertSign: 0x04, crlSign: 0x02 } as const;
const keyUsage = (bits: number): Buffer =>
  extension('2.5.29.15', encodeDer(TAG.bitString, Buffer.from([0, bits])), true);
const basicConstraints = (ca: boolean, pathLength?: number): Buffer =>
  extension(
    '2.5.29.19',
    sequence(
      ...(ca ? [encodeDer(TAG.boolean, Buffer.from([0xff]))] : []),
      ...(pathLength === undefined ? [] : [encodeDer(TAG.integer, Buffer.from([pathLength]))]),
    ),
    true,
  );
const keyId = (key: KeyObject): Buffer => sha256(spki(key)).subarray(0, 20);
const subjectKey = (id: Buffer): Buffer => extension('2.5.29.14', encodeDer(TAG.octetString, id));
const authorityKey = (id: Buffer): Buffer => extension('2.5.29.35', sequence(encodeDer(0x80, id)));

interface CertificateInput {
  readonly subject: string;
  readonly issuer: string;
  readonly publicKey: KeyObject;
  readonly validity: readonly [Buffer, Buffer];
}

const ECDSA_SHA256 = sequence(oid('1.2.840.10045.4.3.2'));

/** The part of a certificate that is signed, for any list of extensions. */
function certificateBody(input: CertificateInput): (extensions: readonly Buffer[]) => Buffer {
  const serial = encodeDer(TAG.integer, Buffer.concat([Buffer.from([1]), randomBytes(8)]));
  return (extensions) =>
    sequence(
      encodeDer(0xa0, encodeDer(TAG.integer, Buffer.from([2]))),
      serial,
      ECDSA_SHA256,
      name(input.issuer),
      sequence(...input.validity),
      name(input.subject),
      spki(input.publicKey),
      encodeDer(0xa3, sequence(...extensions)),
    );
}
const signed = (body: Buffer, signer: KeyObject): Buffer =>
  sequence(
    body,
    ECDSA_SHA256,
    encodeDer(TAG.bitString, Buffer.from([0]), sign('sha256', body, signer)),
  );

/** What to change in a certificate authority's own certificate. */
export interface AuthorityForgery {
  readonly ca?: boolean;
  readonly pathLength?: number;
  readonly keyUsage?: number;
  /** The issuer's name, for a certificate that its issuer signed nevertheless. */
  readonly issuer?: string;
  /** Validity, in days from the signing time. */
  readonly days?: readonly [number, number];
}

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
  /** The same dates as DER, to write ones that do not exist. */
  readonly dates?: readonly [Buffer, Buffer];
  /** Sign the certificate with an authority of the same name that is not trusted. */
  readonly rogueAuthority?: boolean;
  readonly issuer?: string;
  /** The authority key identifier. */
  readonly authorityKey?: Buffer;
  readonly rogueCertificateLog?: boolean;
  readonly noCertificateTimestamp?: boolean;
  /** Change the certificate timestamp after it was signed. */
  readonly certificateTimestamp?: (timestamp: Buffer) => Buffer;
  /** Change the list that holds the certificate timestamp. */
  readonly certificateTimestampList?: (list: Buffer) => Buffer;
  readonly noCodeSigning?: boolean;
  readonly keyUsage?: number;
  /** Make the signing certificate an authority itself. */
  readonly authority?: boolean;
  /** Every name in the subject alternative name, instead of the identity. */
  readonly names?: readonly Buffer[];
  /** Extensions to add. */
  readonly extensions?: readonly Buffer[];
  /** Change the entry before it is logged. */
  readonly entry?: (entry: DsseEntry) => void;
  readonly logIndex?: number;
  /** Sign the attestation with another key than the certificate's. */
  readonly rogueSigner?: boolean;
  /** Attest these bytes instead of the subject's. */
  readonly sha512?: string;
}

/** The log entry that npm's attestations get. */
export interface DsseEntry {
  apiVersion: string;
  kind: string;
  spec: {
    payloadHash: { algorithm: string; value: string };
    signatures: Array<{ signature: string; verifier: string }>;
  };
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
  readonly #issuer: { readonly key: KeyObject; readonly id: Buffer };
  readonly trustJson: TrustedRootJson;

  constructor(forgery: { root?: AuthorityForgery; intermediate?: AuthorityForgery } = {}) {
    const authority = (
      subject: string,
      issuer: string,
      publicKey: KeyObject,
      change: AuthorityForgery = {},
      pathLength?: number,
    ): Buffer => {
      const [from, to] = (change.days ?? [-365, 365]).map((days) =>
        time(new Date(SIGNED_AT.getTime() + days * DAY)),
      ) as [Buffer, Buffer];
      const body = certificateBody({
        subject,
        issuer: change.issuer ?? issuer,
        publicKey,
        validity: [from, to],
      });
      const extensions = [
        keyUsage(change.keyUsage ?? KEY_USAGE.keyCertSign | KEY_USAGE.crlSign),
        basicConstraints(change.ca ?? true, change.pathLength ?? pathLength),
        subjectKey(keyId(publicKey)),
        authorityKey(keyId(this.#root.publicKey)),
      ];
      return signed(body(extensions), this.#root.privateKey);
    };
    const rootDer = authority('test-root', 'test-root', this.#root.publicKey, forgery.root);
    const intermediateDer = authority(
      'test-intermediate',
      'test-root',
      this.#intermediate.publicKey,
      forgery.intermediate,
      0,
    );
    this.#issuer = {
      key: this.#intermediate.publicKey,
      id: keyId(this.#intermediate.publicKey),
    };
    const validFor = { start: new Date(SIGNED_AT.getTime() - 365 * DAY).toISOString() };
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
            certificates: [intermediateDer, rootDer].map((der) => ({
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
      15: expected.repositoryId,
      16: repository.slice(0, repository.lastIndexOf('/')),
      17: expected.ownerId,
      18: workflow,
      19: expected.commit,
      20: expected.event,
      21: `${repository}/actions/runs/${String(expected.runId)}/attempts/${String(expected.runAttempt ?? 1)}`,
      23: expected.environment,
      ...forgery.claims,
    };
    const minutes = (value: number): Date => new Date(SIGNED_AT.getTime() + value * 60_000);
    const [from, to] = forgery.validity ?? [-1, 9];
    const signer =
      forgery.rogueAuthority === true ? ec().privateKey : this.#intermediate.privateKey;
    const body = certificateBody({
      subject: '',
      issuer: forgery.issuer ?? 'test-intermediate',
      publicKey: key,
      validity: forgery.dates ?? [time(minutes(from)), time(minutes(to))],
    });
    const extensions = [
      keyUsage(forgery.keyUsage ?? KEY_USAGE.digitalSignature),
      ...(forgery.noCodeSigning === true
        ? []
        : [extension('2.5.29.37', sequence(oid('1.3.6.1.5.5.7.3.3')))]),
      ...(forgery.authority === true ? [basicConstraints(true)] : []),
      authorityKey(forgery.authorityKey ?? this.#issuer.id),
      extension(
        '2.5.29.17',
        sequence(...(forgery.names ?? [uri(forgery.identity ?? workflow)])),
        true,
      ),
      ...Object.entries(claims).flatMap(([id, value]) =>
        value === undefined ? [] : [extension(`1.3.6.1.4.1.57264.1.${id}`, utf8(value))],
      ),
      ...(forgery.extensions ?? []),
    ];
    if (forgery.noCertificateTimestamp === true) return signed(body(extensions), signer);

    // RFC 6962 section 3.2: the certificate log signs the body without this extension.
    const logged = body(extensions);
    const timestamp = uint(BigInt(SIGNED_AT.getTime()), 8);
    const payload = Buffer.concat([
      Buffer.from([0, 0]),
      timestamp,
      Buffer.from([0, 1]),
      sha256(spki(this.#issuer.key)),
      uint(logged.length, 3),
      logged,
      uint(0, 2),
    ]);
    const logKey =
      forgery.rogueCertificateLog === true ? ec().privateKey : this.#certificateLog.privateKey;
    const signature = sign('sha256', payload, logKey);
    const plain = Buffer.concat([
      Buffer.from([0]),
      sha256(spki(this.#certificateLog.publicKey)),
      timestamp,
      uint(0, 2),
      Buffer.from([4, 3]),
      uint(signature.length, 2),
      signature,
    ]);
    const sct = forgery.certificateTimestamp?.(plain) ?? plain;
    const one = Buffer.concat([uint(sct.length + 2, 2), uint(sct.length, 2), sct]);
    const list = forgery.certificateTimestampList?.(one) ?? one;
    const stamp = extension(SCT_OID, encodeDer(TAG.octetString, list));
    return signed(body([...extensions, stamp]), signer);
  }

  /** Sign and log provenance for `subject`, forging what `forgery` names. */
  attest(subject: Subject, expected: ExpectedRelease, forgery: Forgery = {}) {
    const key = ec();
    const certificate = this.#signingCertificate(expected, key.publicKey, forgery);
    const statement = npmProvenanceStatement(
      { ...subject, sha512: forgery.sha512 ?? subject.sha512 },
      expected,
      `https://github.com/${expected.repository}/actions/runs/${String(expected.runId)}/attempts/${String(expected.runAttempt ?? 1)}`,
    );
    const type = 'application/vnd.in-toto+json';
    const envelope = Buffer.from(
      `DSSEv1 ${String(type.length)} ${type} ${String(Buffer.byteLength(statement))} ${statement}`,
    );
    const signer = forgery.rogueSigner === true ? ec().privateKey : key.privateKey;
    const signature = sign('sha256', envelope, signer).toString('base64');
    const pem = `-----BEGIN CERTIFICATE-----\n${(certificate.toString('base64').match(/.{1,64}/g) ?? []).join('\n')}\n-----END CERTIFICATE-----\n`;
    const entry: DsseEntry = {
      apiVersion: '0.0.1',
      kind: 'dsse',
      spec: {
        payloadHash: {
          algorithm: 'sha256',
          value: sha256(Buffer.from(statement)).toString('hex'),
        },
        signatures: [{ signature, verifier: Buffer.from(pem).toString('base64') }],
      },
    };
    forgery.entry?.(entry);
    return this.record(
      Buffer.from(JSON.stringify(entry)),
      { statement, signature, certificate },
      forgery.logIndex,
    );
  }

  /** Log `body`, correctly signed by this log, between other entries. */
  record(
    body: Buffer,
    parts: { statement: string; signature: string; certificate: Buffer } = {
      statement: '',
      signature: '',
      certificate: Buffer.alloc(0),
    },
    logIndex = 4_000_000_005,
  ) {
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

  /** A checkpoint signed by this log, unless a part of it is replaced. */
  checkpoint(
    size: number,
    root: Buffer,
    change: { key?: KeyObject; origin?: string; signer?: string; hint?: Buffer } = {},
  ): string {
    const note = `${change.origin ?? `${HOST} - 1234567890`}\n${String(size)}\n${root.toString('base64')}\n`;
    const signature = Buffer.concat([
      change.hint ?? sha256(spki(this.#log.publicKey)).subarray(0, 4),
      sign('sha256', Buffer.from(note), change.key ?? this.#log.privateKey),
    ]);
    return `${note}\n${EM_DASH} ${change.signer ?? HOST} ${signature.toString('base64')}\n`;
  }
}

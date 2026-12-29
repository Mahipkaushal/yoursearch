/**
 * X.509 checks for Sigstore signing certificates: the chain to a trusted root, the constraints
 * of every certificate in it, validity at a given time, and the certificate-transparency
 * timestamps (RFC 6962) that prove the authority logged the certificate. Signatures are
 * verified by Node.js; only the fields it does not expose are read here.
 */
import { createHash, verify, X509Certificate } from 'node:crypto';

import { derElement, derOid, derSequence, derTime, encodeDer, TAG, type DerNode } from './der.ts';
import { ProvenanceError } from './error.ts';
import type { CertificateAuthority, TrustedLog } from './trusted-root.ts';

export interface Period {
  readonly start: Date;
  readonly end?: Date;
}

export function during(period: Period, at: Date): boolean {
  return at >= period.start && (period.end === undefined || at <= period.end);
}

const OID = {
  subjectKeyId: '2.5.29.14',
  keyUsage: '2.5.29.15',
  subjectAltName: '2.5.29.17',
  basicConstraints: '2.5.29.19',
  authorityKeyId: '2.5.29.35',
  extendedKeyUsage: '2.5.29.37',
  signedCertificateTimestamps: '1.3.6.1.4.1.11129.2.4.2',
  codeSigning: '1.3.6.1.5.5.7.3.3',
} as const;

/** The extensions whose meaning is checked here; any other critical one is a rejection. */
const UNDERSTOOD: ReadonlySet<string> = new Set([
  OID.keyUsage,
  OID.subjectAltName,
  OID.basicConstraints,
  OID.extendedKeyUsage,
]);

interface Extension {
  readonly oid: string;
  readonly critical: boolean;
  readonly value: Buffer;
  readonly bytes: Buffer;
}

export interface Certificate {
  readonly x509: X509Certificate;
  readonly notBefore: Date;
  readonly notAfter: Date;
  /** The fields of the certificate body, in order; the last one holds the extensions. */
  readonly fields: readonly DerNode[];
  readonly issuer: Buffer;
  readonly subject: Buffer;
  readonly publicKeyInfo: Buffer;
  readonly extensions: ReadonlyMap<string, Extension>;
}

function parseExtension(node: DerNode): Extension {
  const parts = derSequence(node.content);
  const [id, second, third] = parts;
  const value = third ?? second;
  if (id === undefined || value?.tag !== TAG.octetString || parts.length > 3) {
    throw new Error('malformed extension');
  }
  const critical = third !== undefined && second?.tag === TAG.boolean && second.content[0] === 0xff;
  if (third !== undefined && !critical) throw new Error('malformed critical flag');
  return { oid: derOid(id), critical, value: value.content, bytes: node.bytes };
}

export function parseCertificate(der: Buffer): Certificate {
  const x509 = new X509Certificate(der);
  const body = derSequence(derElement(der, TAG.sequence).content)[0];
  if (body === undefined || !x509.raw.equals(der)) throw new Error('malformed certificate');
  const fields = derSequence(body.content);
  const [version, , , issuer, validity, subject, publicKeyInfo] = fields;
  const last = fields.at(-1);
  // [0] version 3, then exactly the mandatory fields and [3] extensions (no unique identifiers).
  if (
    version?.tag !== 0xa0 ||
    !version.content.equals(Buffer.from([TAG.integer, 1, 2])) ||
    last?.tag !== 0xa3 ||
    fields.length !== 8 ||
    issuer === undefined ||
    validity?.tag !== TAG.sequence ||
    subject === undefined ||
    publicKeyInfo === undefined
  ) {
    throw new Error('not a version 3 certificate with extensions');
  }
  const [notBefore, notAfter, ...others] = derSequence(validity.content);
  if (notBefore === undefined || notAfter === undefined || others.length > 0) {
    throw new Error('malformed validity period');
  }
  const extensions = new Map<string, Extension>();
  for (const node of derSequence(derElement(last.content, TAG.sequence).content)) {
    const extension = parseExtension(node);
    if (extensions.has(extension.oid)) throw new Error(`duplicate extension ${extension.oid}`);
    extensions.set(extension.oid, extension);
  }
  return {
    x509,
    notBefore: derTime(notBefore),
    notAfter: derTime(notAfter),
    fields,
    issuer: issuer.bytes,
    subject: subject.bytes,
    publicKeyInfo: publicKeyInfo.bytes,
    extensions,
  };
}

/** The single certificate in a PEM text. */
export function parsePemCertificate(pem: string): Certificate {
  const match =
    /^-----BEGIN CERTIFICATE-----\r?\n([A-Za-z0-9+/=\r\n]+)-----END CERTIFICATE-----\s*$/.exec(pem);
  if (match?.[1] === undefined) throw new Error('expected exactly one PEM certificate');
  return parseCertificate(Buffer.from(match[1], 'base64'));
}

/** Whether bit `index` of the KeyUsage extension is set. */
function hasKeyUsage(certificate: Certificate, index: number): boolean {
  const extension = certificate.extensions.get(OID.keyUsage);
  if (extension === undefined) return false;
  const bits = derElement(extension.value, TAG.bitString).content;
  return ((bits[1 + (index >> 3)] ?? 0) & (0x80 >> (index & 7))) !== 0;
}

function basicConstraints(certificate: Certificate): { ca: boolean; pathLength?: number } {
  const extension = certificate.extensions.get(OID.basicConstraints);
  if (extension === undefined) return { ca: false };
  const [first, second] = derSequence(derElement(extension.value, TAG.sequence).content);
  const ca = first?.tag === TAG.boolean && first.content[0] === 0xff;
  if (second === undefined) return { ca };
  if (second.tag !== TAG.integer || second.content.length !== 1) {
    throw new Error('unsupported path length');
  }
  return { ca, pathLength: second.content[0] ?? 0 };
}

/** The authority key identifier of `child` must name `parent`'s subject key identifier. */
function keyIdentifiersMatch(child: Certificate, parent: Certificate): boolean {
  const authority = child.extensions.get(OID.authorityKeyId);
  const subject = parent.extensions.get(OID.subjectKeyId);
  if (authority === undefined || subject === undefined) return true;
  const named = derSequence(derElement(authority.value, TAG.sequence).content).find(
    (node) => node.tag === 0x80,
  );
  return named?.content.equals(derElement(subject.value, TAG.octetString).content) ?? true;
}

function pathProblem(path: readonly Certificate[], at: Date): string | undefined {
  for (const [depth, certificate] of path.entries()) {
    const name = depth === 0 ? 'signing certificate' : `authority certificate ${String(depth)}`;
    if (!during({ start: certificate.notBefore, end: certificate.notAfter }, at)) {
      return `${name} is not valid at the logged signing time ${at.toISOString()}`;
    }
    for (const extension of certificate.extensions.values()) {
      if (extension.critical && !UNDERSTOOD.has(extension.oid)) {
        return `${name} has an unknown critical extension ${extension.oid}`;
      }
    }
    // The last certificate is the trusted root and must be self-signed.
    const issuer = path[depth + 1] ?? certificate;
    if (!certificate.issuer.equals(issuer.subject) || !keyIdentifiersMatch(certificate, issuer)) {
      return `${name} was not issued by the next certificate in the chain`;
    }
    if (!certificate.x509.verify(issuer.x509.publicKey)) return `${name}: signature is invalid`;
    const { ca, pathLength } = basicConstraints(certificate);
    if (depth === 0) {
      if (ca) return `${name} is an authority certificate`;
      continue;
    }
    if (!ca || !hasKeyUsage(certificate, 5)) return `${name} may not issue certificates`;
    if (pathLength !== undefined && pathLength < depth - 1) return `${name}: path is too long`;
  }
  return undefined;
}

/**
 * Verify that `leaf` is a code-signing certificate that chains to a trusted authority, with
 * every certificate valid at `at`. Returns the issuing certificate.
 */
export function verifyCertificateChain(
  leaf: Certificate,
  authorities: readonly CertificateAuthority[],
  at: Date,
): Certificate {
  const usage = leaf.extensions.get(OID.extendedKeyUsage);
  const usages =
    usage === undefined ? [] : derSequence(derElement(usage.value, TAG.sequence).content);
  if (!usages.some((node) => derOid(node) === OID.codeSigning) || !hasKeyUsage(leaf, 0)) {
    throw new ProvenanceError('certificate', 'not a code-signing certificate');
  }
  const problems: string[] = [];
  for (const { chain, validFor } of authorities) {
    const issuer = chain[0];
    if (issuer === undefined || !during(validFor, at)) continue;
    const problem = pathProblem([leaf, ...chain], at);
    if (problem === undefined) return issuer;
    problems.push(problem);
  }
  throw new ProvenanceError(
    'certificate',
    problems.length === 0
      ? `no trusted authority at ${at.toISOString()}`
      : `no chain to a trusted root: ${problems.join('; ')}`,
  );
}

/** A length-prefixed block of a TLS structure, and the rest. */
function tlsBlock(buffer: Buffer): { block: Buffer; rest: Buffer } {
  if (buffer.length < 2) throw new Error('truncated certificate timestamp');
  const end = 2 + buffer.readUInt16BE(0);
  if (end > buffer.length) throw new Error('truncated certificate timestamp');
  return { block: buffer.subarray(2, end), rest: buffer.subarray(end) };
}

/** RFC 6962 section 3.2: what a log signs for a certificate logged before it was issued. */
export function certificateTimestampPayload(
  leaf: Certificate,
  issuer: Certificate,
  timestamp: Buffer,
  extensions: Buffer,
): Buffer {
  const others = [...leaf.extensions.values()]
    .filter((extension) => extension.oid !== OID.signedCertificateTimestamps)
    .map((extension) => extension.bytes);
  const body = encodeDer(
    TAG.sequence,
    ...leaf.fields.slice(0, -1).map((field) => field.bytes),
    encodeDer(0xa3, encodeDer(TAG.sequence, ...others)),
  );
  const length = Buffer.alloc(3);
  length.writeUIntBE(body.length, 0, 3);
  const extensionLength = Buffer.alloc(2);
  extensionLength.writeUInt16BE(extensions.length);
  return Buffer.concat([
    Buffer.from([0, 0]), // version 1, certificate_timestamp
    timestamp,
    Buffer.from([0, 1]), // precert_entry
    createHash('sha256').update(issuer.publicKeyInfo).digest(),
    length,
    body,
    extensionLength,
    extensions,
  ]);
}

/** Verify that at least one trusted log, and no unknown one, timestamped the certificate. */
export function verifyCertificateTimestamps(
  leaf: Certificate,
  issuer: Certificate,
  logs: readonly TrustedLog[],
): void {
  const extension = leaf.extensions.get(OID.signedCertificateTimestamps);
  if (extension === undefined) {
    throw new ProvenanceError('certificate', 'no certificate-transparency timestamp');
  }
  const list = tlsBlock(derElement(extension.value, TAG.octetString).content);
  if (list.rest.length > 0 || list.block.length === 0) throw new Error('malformed timestamp list');
  let rest = list.block;
  while (rest.length > 0) {
    const item = tlsBlock(rest);
    rest = item.rest;
    // version (1), log id (32), timestamp (8), extensions, hash and signature algorithm (2)
    const sct = item.block;
    if (sct.length < 43 || sct[0] !== 0) throw new Error('malformed certificate timestamp');
    const timestamp = sct.subarray(33, 41);
    const { block: extensions, rest: signed } = tlsBlock(sct.subarray(41));
    const { block: signature, rest: extra } = tlsBlock(signed.subarray(2));
    if (signed[0] !== 4 || signed[1] !== 3 || extra.length > 0) {
      throw new Error('unsupported certificate timestamp signature');
    }
    const at = new Date(Number(timestamp.readBigUInt64BE()));
    const logId = sct.subarray(1, 33).toString('hex');
    const log = logs.find((entry) => entry.logId === logId && during(entry.validFor, at));
    const payload = certificateTimestampPayload(leaf, issuer, timestamp, extensions);
    if (log === undefined || !verify('sha256', payload, log.publicKey, signature)) {
      throw new ProvenanceError('certificate', 'invalid certificate-transparency timestamp');
    }
  }
}

/** The one URI in the subject alternative name: the identity the certificate was issued to. */
export function subjectUri(certificate: Certificate): string {
  const extension = certificate.extensions.get(OID.subjectAltName);
  if (extension === undefined) throw new Error('no subject alternative name');
  const names = derSequence(derElement(extension.value, TAG.sequence).content);
  const [name] = names;
  if (names.length !== 1 || name?.tag !== 0x86)
    throw new Error('expected exactly one URI identity');
  return name.content.toString('latin1');
}

/** A UTF8String extension value, or undefined when the extension is absent. */
export function textExtension(certificate: Certificate, oid: string): string | undefined {
  const extension = certificate.extensions.get(oid);
  if (extension === undefined) return undefined;
  return derElement(extension.value, TAG.utf8String).content.toString('utf8');
}

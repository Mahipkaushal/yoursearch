/**
 * The Sigstore trust data the verifier uses: which transparency logs, certificate authorities,
 * and certificate logs are trusted, and when.
 *
 * `trusted-root.json` is the `trusted_root.json` target of Sigstore's TUF repository, byte for
 * byte. It was authenticated once, with a TUF client, when it was pinned
 * (docs/reviews/M5_S3_RELEASE_READINESS_PLAN.md section 19). Nothing fetched at run time can
 * add trust: `assertTrustedRootCurrent` compares the pinned file with what the repository's
 * signed metadata names today (tuf.ts), and a difference only blocks the verification until
 * the file is reviewed.
 */
import { createHash, createPublicKey, type KeyObject } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseCertificate, type Certificate, type Period } from './certificate.ts';
import { ProvenanceError } from './error.ts';
import { currentTargetDigest } from './tuf.ts';

/** A transparency log or a certificate-transparency log. */
export interface TrustedLog {
  readonly host: string;
  /** SHA-256 of the log's public key (SPKI), hexadecimal. */
  readonly logId: string;
  readonly publicKey: KeyObject;
  readonly validFor: Period;
}

export interface CertificateAuthority {
  /** From the issuing certificate up to the self-signed root. */
  readonly chain: readonly Certificate[];
  readonly validFor: Period;
}

export interface TrustedRoot {
  readonly logs: readonly TrustedLog[];
  readonly certificateLogs: readonly TrustedLog[];
  readonly authorities: readonly CertificateAuthority[];
}

interface JsonPeriod {
  readonly start: string;
  readonly end?: string;
}
interface JsonLog {
  readonly baseUrl: string;
  readonly publicKey: {
    readonly rawBytes: string;
    readonly keyDetails: string;
    readonly validFor: JsonPeriod;
  };
}
export interface TrustedRootJson {
  readonly tlogs: readonly JsonLog[];
  readonly ctlogs: readonly JsonLog[];
  readonly certificateAuthorities: ReadonlyArray<{
    readonly certChain: { readonly certificates: ReadonlyArray<{ readonly rawBytes: string }> };
    readonly validFor: JsonPeriod;
  }>;
}

function toPeriod(json: JsonPeriod): Period {
  const start = new Date(json.start);
  const end = json.end === undefined ? undefined : new Date(json.end);
  if (Number.isNaN(start.getTime()) || (end !== undefined && Number.isNaN(end.getTime()))) {
    throw new ProvenanceError('trust', 'invalid validity period in the trusted root');
  }
  return end === undefined ? { start } : { start, end };
}

/** Logs with the only key type that npm's attestations use today; others stay untrusted. */
function toLogs(logs: readonly JsonLog[]): TrustedLog[] {
  return logs
    .filter((log) => log.publicKey.keyDetails === 'PKIX_ECDSA_P256_SHA_256')
    .map((log) => {
      const spki = Buffer.from(log.publicKey.rawBytes, 'base64');
      return {
        host: new URL(log.baseUrl).host,
        logId: createHash('sha256').update(spki).digest('hex'),
        publicKey: createPublicKey({ key: spki, format: 'der', type: 'spki' }),
        validFor: toPeriod(log.publicKey.validFor),
      };
    });
}

export function parseTrustedRoot(json: TrustedRootJson): TrustedRoot {
  return {
    logs: toLogs(json.tlogs),
    certificateLogs: toLogs(json.ctlogs),
    authorities: json.certificateAuthorities.map((authority) => ({
      chain: authority.certChain.certificates.map((certificate) =>
        parseCertificate(Buffer.from(certificate.rawBytes, 'base64')),
      ),
      validFor: toPeriod(authority.validFor),
    })),
  };
}

const folder = dirname(fileURLToPath(import.meta.url));
export const TRUSTED_ROOT_FILE = join(folder, 'trusted-root.json');
/** Where trust in the repository's metadata starts: its root file, version 16. */
export const TUF_ROOT_FILE = join(folder, 'tuf-root.json');

export function loadTrustedRoot(): TrustedRoot {
  return parseTrustedRoot(JSON.parse(readFileSync(TRUSTED_ROOT_FILE, 'utf8')) as TrustedRootJson);
}

/**
 * Reject when Sigstore's TUF repository no longer names the pinned trusted root (a rotated or
 * revoked key, for example), or when that cannot be determined: the repository is unreachable,
 * or its metadata is expired or not signed by Sigstore's keys.
 */
export async function assertTrustedRootCurrent(
  fetcher: typeof fetch = fetch,
  now: Date = new Date(),
  pinned: Uint8Array = readFileSync(TRUSTED_ROOT_FILE),
  tufRoot: string = readFileSync(TUF_ROOT_FILE, 'utf8'),
): Promise<void> {
  let current: string;
  try {
    current = await currentTargetDigest('trusted_root.json', tufRoot, fetcher, now);
  } catch (error) {
    throw new ProvenanceError(
      'trust',
      `cannot check that the pinned trusted root is current: ${(error as Error).message}`,
      { cause: error },
    );
  }
  const expected = createHash('sha256').update(pinned).digest('hex');
  if (current !== expected) {
    throw new ProvenanceError(
      'trust',
      `Sigstore now serves another trusted root (${current}, pinned ${expected}); review and update scripts/provenance/trusted-root.json`,
    );
  }
}

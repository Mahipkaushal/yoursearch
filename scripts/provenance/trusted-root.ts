/**
 * The Sigstore trust data the verifier uses: which transparency logs, certificate authorities,
 * and certificate logs are trusted, and when.
 *
 * `trusted-root.json` is the `trusted_root.json` target of Sigstore's TUF repository, byte for
 * byte. It was authenticated once, with a TUF client, when it was pinned
 * (docs/reviews/M5_S3_RELEASE_READINESS_PLAN.md section 19). Nothing fetched at run time can
 * add trust: `assertTrustedRootCurrent` compares the pinned file with what the repository
 * serves today, and a difference only blocks the verification until the file is reviewed.
 */
import { createHash, createPublicKey, type KeyObject } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseCertificate, type Certificate, type Period } from './certificate.ts';
import { ProvenanceError } from './error.ts';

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

export const TRUSTED_ROOT_FILE = join(dirname(fileURLToPath(import.meta.url)), 'trusted-root.json');

export function loadTrustedRoot(): TrustedRoot {
  return parseTrustedRoot(JSON.parse(readFileSync(TRUSTED_ROOT_FILE, 'utf8')) as TrustedRootJson);
}

const TUF_REPOSITORY = 'https://tuf-repo-cdn.sigstore.dev';

/**
 * Reject when Sigstore's TUF repository no longer serves the pinned trusted root (a rotated or
 * revoked key, for example), or when that cannot be determined. The metadata signatures are
 * not checked here, because the answer is never used to extend trust.
 */
export async function assertTrustedRootCurrent(
  fetcher: typeof fetch = fetch,
  pinned: Uint8Array = readFileSync(TRUSTED_ROOT_FILE),
): Promise<void> {
  const metadata = async (file: string): Promise<Record<string, unknown>> => {
    const response = await fetcher(`${TUF_REPOSITORY}/${file}`, {
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`${file}: HTTP ${String(response.status)}`);
    return ((await response.json()) as { signed: Record<string, unknown> }).signed;
  };
  const version = (signed: Record<string, unknown>, file: string): number => {
    const value = (signed.meta as Record<string, { version?: unknown }> | undefined)?.[file]
      ?.version;
    if (!Number.isSafeInteger(value)) throw new Error(`no version for ${file}`);
    return value as number;
  };
  let current: string | undefined;
  try {
    const timestamp = await metadata('timestamp.json');
    const snapshot = await metadata(`${String(version(timestamp, 'snapshot.json'))}.snapshot.json`);
    const targets = await metadata(`${String(version(snapshot, 'targets.json'))}.targets.json`);
    current = (targets.targets as Record<string, { hashes?: { sha256?: string } }> | undefined)?.[
      'trusted_root.json'
    ]?.hashes?.sha256;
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
      `Sigstore now serves another trusted root (${String(current)}, pinned ${expected}); review and update scripts/provenance/trusted-root.json`,
    );
  }
}

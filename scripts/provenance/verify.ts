/**
 * Complete verification of npm provenance for one exact tarball
 * (docs/reviews/M5_S3_RELEASE_READINESS_PLAN.md section 6.7; TECHNICAL_DECISIONS TD-31).
 *
 * The transparency log stores a hash of the attestation, not the attestation. So the
 * attestation is rebuilt here from the tarball's digest and the expected release, and it
 * must match the logged hash and the logged signature. Every check must pass:
 *
 * 1. the log recorded the entry (signed timestamp, signed checkpoint, inclusion proof);
 * 2. the signing certificate chains to Sigstore's root, was valid at the logged time (these
 *    certificates live for minutes, so today's date is irrelevant), and was itself logged;
 * 3. it was issued to the expected workflow, repository (by name and by id), tag, commit, run,
 *    and deployment environment, by GitHub's issuer, on a GitHub-hosted runner;
 * 4. the attestation rebuilt for this tarball is the one that was signed.
 *
 * The expected values come from the release, never from the evidence; only the run attempt may
 * be left open. The checks need no package: only Node.js's cryptography. How they relate to
 * the unresolved questions U-14 and U-15 is recorded in the plan.
 */
import { createHash, verify } from 'node:crypto';

import {
  parsePemCertificate,
  subjectUri,
  textExtension,
  verifyCertificateChain,
  verifyCertificateTimestamps,
  type Certificate,
} from './certificate.ts';
import { guarded, ProvenanceError } from './error.ts';
import { parseBundleLogEntry, verifyLogEntry, type LogEntry } from './log-entry.ts';
import type { TrustedRoot } from './trusted-root.ts';

export interface ExpectedRelease {
  /** `owner/name`. */
  readonly repository: string;
  /** GitHub's numeric ids. A name can be registered again by someone else, an id cannot. */
  readonly repositoryId: string;
  readonly ownerId: string;
  /** Path of the workflow file in the repository. */
  readonly workflow: string;
  /** Full ref, for example `refs/tags/v0.1.0`. */
  readonly ref: string;
  readonly commit: string;
  readonly event: string;
  /**
   * The deployment environment that the signing job named, or undefined when it named none. It
   * shows which job signed, not that the environment had protection rules.
   */
  readonly environment: string | undefined;
  readonly runId: number;
  /** When omitted, any attempt of the run is accepted. */
  readonly runAttempt?: number;
}

export interface Subject {
  readonly name: string;
  readonly version: string;
  /** SHA-512 of the exact tarball, hexadecimal. */
  readonly sha512: string;
}

export interface VerifiedProvenance {
  readonly logIndex: number;
  readonly signedAt: Date;
  readonly workflow: string;
  readonly commit: string;
  readonly run: string;
}

const ISSUER = 'https://token.actions.githubusercontent.com';
const PAYLOAD_TYPE = 'application/vnd.in-toto+json';

/** Fulcio's certificate extensions for GitHub Actions (1.3.6.1.4.1.57264.1.x). */
const FULCIO = '1.3.6.1.4.1.57264.1';

/** Check every identity claim, and return the run with its attempt. */
function verifyIdentity(certificate: Certificate, expected: ExpectedRelease): string {
  const claim = (id: number, name: string): string => {
    const value = textExtension(certificate, `${FULCIO}.${String(id)}`);
    if (value === undefined) throw new ProvenanceError('identity', `no ${name} in the certificate`);
    return value;
  };
  const same = (name: string, actual: string | undefined, wanted: string | undefined): void => {
    if (actual !== wanted) {
      throw new ProvenanceError(
        'identity',
        `${name} is "${String(actual)}", expected "${String(wanted)}"`,
      );
    }
  };
  const repository = `https://github.com/${expected.repository}`;
  const workflow = `${repository}/${expected.workflow}@${expected.ref}`;
  same('issuer', claim(8, 'issuer'), ISSUER);
  same('repository', claim(12, 'repository'), repository);
  same('repository id', claim(15, 'repository id'), expected.repositoryId);
  same('owner', claim(16, 'owner'), repository.slice(0, repository.lastIndexOf('/')));
  same('owner id', claim(17, 'owner id'), expected.ownerId);
  same('ref', claim(14, 'ref'), expected.ref);
  same('commit', claim(13, 'commit'), expected.commit);
  same('workflow identity', subjectUri(certificate), workflow);
  same('signing workflow', claim(9, 'signing workflow'), workflow);
  same('signing workflow commit', claim(10, 'signing workflow commit'), expected.commit);
  same('top-level workflow', claim(18, 'top-level workflow'), workflow);
  same('top-level workflow commit', claim(19, 'top-level workflow commit'), expected.commit);
  same('event', claim(20, 'event'), expected.event);
  same('runner', claim(11, 'runner'), 'github-hosted');
  // Fulcio copies GitHub's `environment` claim, and leaves the extension out without one.
  same('environment', textExtension(certificate, `${FULCIO}.23`), expected.environment);

  const run = claim(21, 'run');
  const prefix = `${repository}/actions/runs/${String(expected.runId)}/attempts/`;
  const attempt = run.startsWith(prefix) ? run.slice(prefix.length) : '';
  if (
    !/^[1-9]\d*$/.test(attempt) ||
    (expected.runAttempt !== undefined && attempt !== String(expected.runAttempt))
  ) {
    throw new ProvenanceError(
      'identity',
      `run is "${run}", expected "${prefix}${String(expected.runAttempt ?? '<any>')}"`,
    );
  }
  return run;
}

/** The provenance statement exactly as npm writes it (libnpmpublish `provenance.js`). */
export function npmProvenanceStatement(
  subject: Subject,
  expected: ExpectedRelease,
  run: string,
): string {
  const repository = `https://github.com/${expected.repository}`;
  return JSON.stringify({
    _type: 'https://in-toto.io/Statement/v1',
    subject: [
      {
        name: `pkg:npm/${subject.name.replace(/^@/, '%40')}@${subject.version}`,
        digest: { sha512: subject.sha512 },
      },
    ],
    predicateType: 'https://slsa.dev/provenance/v1',
    predicate: {
      buildDefinition: {
        buildType: 'https://slsa-framework.github.io/github-actions-buildtypes/workflow/v1',
        externalParameters: {
          workflow: { ref: expected.ref, repository, path: expected.workflow },
        },
        internalParameters: {
          github: {
            event_name: expected.event,
            repository_id: expected.repositoryId,
            repository_owner_id: expected.ownerId,
          },
        },
        resolvedDependencies: [
          { uri: `git+${repository}@${expected.ref}`, digest: { gitCommit: expected.commit } },
        ],
      },
      runDetails: {
        builder: { id: 'https://github.com/actions/runner/github-hosted' },
        metadata: { invocationId: run },
      },
    },
  });
}

/** DSSE pre-authentication encoding: the bytes the signature covers. */
export function dssePayload(statement: string): Buffer {
  const payload = Buffer.from(statement, 'utf8');
  return Buffer.concat([
    Buffer.from(`DSSEv1 ${String(PAYLOAD_TYPE.length)} ${PAYLOAD_TYPE} ${String(payload.length)} `),
    payload,
  ]);
}

interface LoggedAttestation {
  readonly payloadHash: string;
  readonly signature: Buffer;
  readonly certificate: Certificate;
}

/** The logged hash, signature, and certificate. Only the entry kind npm produces is read. */
function loggedAttestation(body: Buffer): LoggedAttestation {
  const { kind, apiVersion, spec } = JSON.parse(body.toString('utf8')) as {
    kind?: string;
    apiVersion?: string;
    spec?: {
      payloadHash?: { algorithm?: string; value?: string };
      signatures?: ReadonlyArray<{ signature?: string; verifier?: string }>;
    };
  };
  const signatures = spec?.signatures ?? [];
  const [first] = signatures;
  const hash = spec?.payloadHash;
  if (
    kind !== 'dsse' ||
    apiVersion !== '0.0.1' ||
    hash?.algorithm !== 'sha256' ||
    hash.value === undefined ||
    signatures.length !== 1 ||
    first?.signature === undefined ||
    first.verifier === undefined
  ) {
    throw new ProvenanceError('entry', 'the log entry is not a single-signature DSSE attestation');
  }
  const pem = Buffer.from(first.verifier, 'base64').toString('utf8');
  return {
    payloadHash: hash.value,
    signature: Buffer.from(first.signature, 'base64'),
    certificate: guarded('certificate', () => parsePemCertificate(pem)),
  };
}

/** Verify everything for one tarball, or throw a `ProvenanceError`. */
export function verifyProvenance(
  entry: LogEntry,
  subject: Subject,
  expected: ExpectedRelease,
  trust: TrustedRoot,
): VerifiedProvenance {
  if (!/^[0-9a-f]{128}$/.test(subject.sha512)) throw new Error('subject.sha512 is not SHA-512 hex');
  const signedAt = guarded('log', () => verifyLogEntry(entry, trust.logs));
  const logged = guarded('entry', () => loggedAttestation(entry.body));
  const { certificate } = logged;
  guarded('certificate', () => {
    const issuer = verifyCertificateChain(certificate, trust.authorities, signedAt);
    verifyCertificateTimestamps(certificate, issuer, trust.certificateLogs);
  });
  const run = guarded('identity', () => verifyIdentity(certificate, expected));

  const statement = npmProvenanceStatement(subject, expected, run);
  if (createHash('sha256').update(statement).digest('hex') !== logged.payloadHash) {
    throw new ProvenanceError(
      'statement',
      `the logged attestation is not the one for ${subject.name}@${subject.version} with this tarball digest`,
    );
  }
  const valid = guarded('signature', () =>
    verify('sha256', dssePayload(statement), certificate.x509.publicKey, logged.signature),
  );
  if (!valid) throw new ProvenanceError('signature', 'the attestation signature is invalid');
  return {
    logIndex: entry.logIndex,
    signedAt,
    workflow: subjectUri(certificate),
    commit: expected.commit,
    run,
  };
}

interface Bundle {
  readonly verificationMaterial?: {
    readonly certificate?: { readonly rawBytes?: string };
    readonly tlogEntries?: readonly unknown[];
  };
  readonly dsseEnvelope?: {
    readonly payload?: string;
    readonly payloadType?: string;
    readonly signatures?: ReadonlyArray<{ readonly sig?: string }>;
  };
}

/**
 * The log entry of a Sigstore bundle, as the registry serves it. The bundle repeats the
 * statement, the signature, and the certificate; all three must be the logged ones, so that
 * verifying the entry verifies the bundle.
 */
export function bundleLogEntry(json: unknown): LogEntry {
  const { verificationMaterial, dsseEnvelope } = (json ?? {}) as Bundle;
  const entries = verificationMaterial?.tlogEntries ?? [];
  const signatures = dsseEnvelope?.signatures ?? [];
  if (entries.length !== 1 || signatures.length !== 1 || dsseEnvelope?.payload === undefined) {
    throw new ProvenanceError('entry', 'expected one log entry and one signature in the bundle');
  }
  const entry = parseBundleLogEntry(entries[0]);
  const logged = guarded('entry', () => loggedAttestation(entry.body));
  const payload = Buffer.from(dsseEnvelope.payload, 'base64');
  const certificate = Buffer.from(verificationMaterial?.certificate?.rawBytes ?? '', 'base64');
  if (
    dsseEnvelope.payloadType !== PAYLOAD_TYPE ||
    createHash('sha256').update(payload).digest('hex') !== logged.payloadHash ||
    !Buffer.from(signatures[0]?.sig ?? '', 'base64').equals(logged.signature) ||
    !certificate.equals(logged.certificate.x509.raw)
  ) {
    throw new ProvenanceError(
      'entry',
      'the bundle and its log entry describe different attestations',
    );
  }
  return entry;
}

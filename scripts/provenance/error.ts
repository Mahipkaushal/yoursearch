/** Which part of the evidence failed. */
export type ProvenanceFailure =
  /** No usable log entry: missing, unreachable, or not the expected kind. */
  | 'entry'
  /** The log did not provably record the entry (proof, checkpoint, or signed timestamp). */
  | 'log'
  /** The signing certificate is malformed, untrusted, or not valid at the signing time. */
  | 'certificate'
  /** The certificate was not issued for the expected GitHub Actions run. */
  | 'identity'
  /** The attestation does not describe these exact bytes and this release. */
  | 'statement'
  /** The signature over the attestation does not verify. */
  | 'signature'
  /** The pinned Sigstore trust data is unusable or no longer current. */
  | 'trust';

export class ProvenanceError extends Error {
  readonly code: ProvenanceFailure;
  constructor(code: ProvenanceFailure, message: string, options?: ErrorOptions) {
    super(`${code}: ${message}`, options);
    this.name = 'ProvenanceError';
    this.code = code;
  }
}

/** Run `check`, turning any unexpected error (a parser, for example) into a rejection. */
export function guarded<T>(code: ProvenanceFailure, check: () => T): T {
  try {
    return check();
  } catch (error) {
    if (error instanceof ProvenanceError) throw error;
    throw new ProvenanceError(code, (error as Error).message, { cause: error });
  }
}

/**
 * Error codes raised by `@yoursearch/core`.
 *
 * Runtime codes for loading artifacts over the network (`INDEX_FETCH_FAILED`,
 * `INDEX_INTEGRITY_FAILED`, `INDEX_TOO_LARGE`) belong to the browser runtime and are
 * added with it (M3).
 */
export type ErrorCode =
  /** A search or suggest request is malformed or exceeds a limit. */
  | 'QUERY_INVALID'
  /** `buildIndex` received invalid settings. */
  | 'INVALID_SETTINGS'
  /** `buildIndex` received an invalid document, or duplicate ids. */
  | 'INVALID_DOCUMENTS'
  /** A document-store chunk would exceed `maxChunkBytes`. */
  | 'CHUNK_TOO_LARGE'
  /** A manifest or partition is malformed or uses an unsupported format version. */
  | 'INDEX_FORMAT_UNSUPPORTED'
  /** The index was built with an analyzer this runtime cannot reproduce. */
  | 'ANALYZER_MISMATCH'
  /** A document-store chunk did not contain a document the index points to. */
  | 'DOCSTORE_INVALID'
  /** The operation was cancelled through its abort signal. */
  | 'ABORTED';

export class YourSearchError extends Error {
  override readonly name = 'YourSearchError';
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string, options?: { cause?: unknown }) {
    super(`${code}: ${message}`, options);
    this.code = code;
  }
}

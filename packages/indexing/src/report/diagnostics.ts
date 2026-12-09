/** A build diagnostic (CONTENT_MODEL section 4.8). Locations are project-relative POSIX paths. */
export interface Diagnostic {
  readonly level: 'error' | 'warning' | 'info';
  readonly code: string;
  readonly message: string;
  readonly sourceId?: string;
  readonly location?: string;
  readonly pointer?: string;
  readonly line?: number;
  readonly column?: number;
  /** Document id, when the diagnostic concerns one document. */
  readonly documentId?: string;
}

/** Reasons a document is left out of the public index (ARCHITECTURE section 3.4). */
export type ExclusionReason =
  | 'DRAFT'
  | 'INVALID'
  | 'DUPLICATE_ID'
  | 'DUPLICATE_URL'
  | 'NOT_TEXT'
  | 'FILE_TOO_LARGE'
  | 'LIMIT_EXCEEDED';

export interface Exclusion {
  readonly sourceId: string;
  readonly location: string;
  readonly pointer?: string;
  readonly documentId?: string;
  readonly reason: ExclusionReason;
  readonly message: string;
}

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Deterministic order: source, location, pointer, code, then message (ARCHITECTURE 6.3). */
export function sortDiagnostics<T extends Diagnostic>(diagnostics: readonly T[]): T[] {
  return [...diagnostics].sort(
    (a, b) =>
      compare(a.sourceId ?? '', b.sourceId ?? '') ||
      compare(a.location ?? '', b.location ?? '') ||
      compare(a.pointer ?? '', b.pointer ?? '') ||
      compare(a.code, b.code) ||
      compare(a.message, b.message),
  );
}

export function sortExclusions(exclusions: readonly Exclusion[]): Exclusion[] {
  return [...exclusions].sort(
    (a, b) =>
      compare(a.sourceId, b.sourceId) ||
      compare(a.location, b.location) ||
      compare(a.pointer ?? '', b.pointer ?? '') ||
      compare(a.documentId ?? '', b.documentId ?? '') ||
      compare(a.reason, b.reason),
  );
}

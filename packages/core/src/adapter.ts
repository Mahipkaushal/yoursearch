/**
 * Content adapter contract (CONTENT_MODEL section 5). Type declarations only: core has
 * no adapter runtime. `@yoursearch/indexing` implements the context and runs adapters;
 * `@yoursearch/adapters` and third-party packages implement `ContentAdapter`.
 *
 * Added in M2 as an intentional, type-only public API addition (TECHNICAL_DECISIONS TD-26).
 * Capabilities and context members for later milestones (network access, adapter cache)
 * are added with the features that need them, not before.
 */
import type { AbortSignalLike, SourceFormat } from './types.ts';

/** Capabilities an adapter asks the pipeline to grant through its context. */
export type AdapterCapability = 'filesystem';

/**
 * Root-confined, read-only file access. Paths are project-relative POSIX paths. Nothing
 * outside the project root is ever listed or read, and symbolic links that resolve
 * outside it are not followed.
 */
export interface SafeFileSystem {
  /**
   * Files matching any of `patterns` and none of `ignore`, as project-relative POSIX
   * paths, NFC-normalized and sorted by code point. Dotfiles, `node_modules`, the build
   * directory, and the output directory are always excluded.
   */
  glob(
    patterns: readonly string[],
    options?: { readonly ignore?: readonly string[] },
  ): Promise<string[]>;
  /** Reads at most `maxBytes`; a larger file throws an error with code `FILE_TOO_LARGE`. */
  readFile(path: string, options: { readonly maxBytes: number }): Promise<Uint8Array>;
  stat(path: string): Promise<{ readonly size: number }>;
}

/** Ingestion limits that apply to adapters (SECURITY_AND_PERFORMANCE section 3.1). */
export interface IngestionLimits {
  /** Maximum size of a Markdown or MDX file, in bytes. */
  readonly markdownFileBytes: number;
  /** Maximum size of a JSON file, in bytes. */
  readonly jsonFileBytes: number;
  /** Maximum size of a YAML frontmatter block, in bytes. */
  readonly frontmatterBytes: number;
  /** Maximum YAML alias count in frontmatter. */
  readonly yamlAliasCount: number;
  /** Maximum syntax-tree depth; deeper content is dropped with a warning. */
  readonly astDepth: number;
  /** Maximum records in one JSON file. */
  readonly jsonRecordsPerFile: number;
  /** Maximum documents one source may emit. */
  readonly documentsPerSource: number;
}

/** A diagnostic reported by an adapter. `sourceId` is added by the pipeline. */
export interface AdapterDiagnostic {
  /** Stable, upper-case code, e.g. `MDX_SYNTAX_ERROR`. */
  readonly code: string;
  readonly message: string;
  /** Project-relative POSIX path of the file concerned. */
  readonly location?: string;
  /** RFC 6901 JSON Pointer into the file, for JSON sources. */
  readonly pointer?: string;
  /** 1-based line and column, when known. */
  readonly line?: number;
  readonly column?: number;
}

/** Why a file or record produced no document. Reported in the publication report. */
export type SkipReason = 'NOT_TEXT' | 'FILE_TOO_LARGE' | 'LIMIT_EXCEEDED';

export interface DiagnosticLogger {
  info(diagnostic: AdapterDiagnostic): void;
  warn(diagnostic: AdapterDiagnostic): void;
  /** An error that fails the build (for example an unreadable source). */
  error(diagnostic: AdapterDiagnostic): void;
  /**
   * A document that could not be produced because its input is malformed (for example an
   * MDX syntax error). The build's `onInvalid` policy decides whether this fails the build
   * or excludes the document with reason `INVALID`.
   */
  invalid(diagnostic: AdapterDiagnostic & { readonly location: string }): void;
  /** A file or record skipped by a safety limit; always a warning plus an exclusion. */
  skip(
    diagnostic: AdapterDiagnostic & { readonly location: string; readonly reason: SkipReason },
  ): void;
}

export interface AdapterContext<Options> {
  readonly source: { readonly id: string; readonly type?: string; readonly options: Options };
  readonly limits: IngestionLimits;
  readonly logger: DiagnosticLogger;
  /** Check `signal.aborted` between files or records and stop early when set. */
  readonly signal: AbortSignalLike;
  /** Present when the adapter declares the `'filesystem'` capability. */
  readonly fs?: SafeFileSystem;
}

/** A partial, adapter-shaped document. The pipeline normalizes, validates, and bounds it. */
export interface DocumentDraft {
  /** Explicit id from the content, or the adapter's `"<sourceId>:<natural key>"`. */
  readonly id?: string;
  readonly type?: string;
  readonly title?: string;
  readonly description?: string;
  readonly content: string;
  readonly code?: string;
  readonly url?: string;
  readonly tags?: readonly string[];
  readonly headings?: ReadonlyArray<{
    readonly depth: number;
    readonly text: string;
    readonly anchor?: string;
  }>;
  readonly authors?: ReadonlyArray<string | { readonly name: string; readonly url?: string }>;
  readonly publishedAt?: string | Date;
  readonly modifiedAt?: string | Date;
  readonly language?: string;
  readonly metadata?: Readonly<Record<string, unknown>>;
  readonly draft?: boolean;
  readonly source: {
    readonly location: string;
    readonly format: SourceFormat;
    readonly pointer?: string;
    readonly page?: number;
  };
}

export interface ContentAdapter<Options = unknown> {
  /** Unique adapter name used in configuration, e.g. `'markdown'`. */
  readonly name: string;
  /** Recorded in the manifest (`generator.adapters`) and in the input fingerprint. */
  readonly version: string;
  readonly capabilities: readonly AdapterCapability[];
  /** Validate and default raw options from the configuration. Throws on invalid input. */
  parseOptions(raw: unknown): Options;
  /** Emit drafts in a stable order. Must honour `context.signal` and `context.limits`. */
  load(context: AdapterContext<Options>): AsyncIterable<DocumentDraft>;
}

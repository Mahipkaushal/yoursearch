import type { IngestionLimits } from '@yoursearch/core';

const KiB = 1024;
const MiB = 1024 * KiB;

/** Ingestion limits (SECURITY_AND_PERFORMANCE section 3.1) plus the pipeline's own guardrails. */
export interface ResolvedLimits extends IngestionLimits {
  /** Guardrail on the total number of documents in one build. */
  readonly documentsTotal: number;
  /** Indexed `content` characters per document; longer content is truncated with a warning. */
  readonly contentChars: number;
  /** Indexed `code` characters per document; longer code is truncated with a warning. */
  readonly codeChars: number;
}

export const DEFAULT_LIMITS: ResolvedLimits = {
  markdownFileBytes: 2 * MiB,
  jsonFileBytes: 20 * MiB,
  frontmatterBytes: 64 * KiB,
  yamlAliasCount: 50,
  astDepth: 256,
  jsonRecordsPerFile: 50_000,
  documentsPerSource: 50_000,
  documentsTotal: 100_000,
  contentChars: 200_000,
  codeChars: 100_000,
};

/**
 * Hard ceilings for the limits marked "(capped)" in SECURITY_AND_PERFORMANCE section 3.1. Raising a
 * limit above its ceiling requires the `--allow-unsafe-limits` CLI flag (`allowUnsafeLimits`).
 */
export const HARD_CEILINGS: Readonly<Partial<Record<keyof ResolvedLimits, number>>> = {
  markdownFileBytes: 16 * MiB,
  jsonFileBytes: 160 * MiB,
};

/** Build-time artifact budgets (SECURITY_AND_PERFORMANCE section 3.4). */
export interface BuildBudgets {
  /** Uncompressed index bytes: the build fails above this. */
  readonly maxIndexRawBytes: number;
  /** Uncompressed index bytes: the build warns above this. */
  readonly warnIndexRawBytes: number;
  /** Gzip-compressed index bytes: the build fails above this. */
  readonly maxIndexTransferBytes: number;
  /** Gzip-compressed index bytes: the build warns above this. */
  readonly warnIndexTransferBytes: number;
}

export const DEFAULT_BUDGETS: BuildBudgets = {
  maxIndexRawBytes: 25 * MiB,
  warnIndexRawBytes: 10 * MiB,
  maxIndexTransferBytes: 5 * MiB,
  warnIndexTransferBytes: 2 * MiB,
};

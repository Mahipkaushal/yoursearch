import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

import type { BuildBudgets } from '@yoursearch/config';
import type { IndexManifest, SearchableField, StoredDocument } from '@yoursearch/core';

import type { CollectedDocument } from '../pipeline/collect.ts';
import { canonicalJson } from '../pipeline/canonical.ts';
import { codePointLength } from '../pipeline/text.ts';
import type { Exclusion } from './diagnostics.ts';

export interface PublishedDocument {
  readonly id: string;
  readonly url: string;
  readonly source: string;
  readonly type: string;
  /** Bytes of each field published in the document store (canonical JSON of its value). */
  readonly storedFields: Readonly<Record<string, number>>;
  readonly metadataKeys: readonly string[];
  /** Fields whose terms are in the public inverted index, whether stored or not. */
  readonly indexedFields: readonly SearchableField[];
  readonly truncation: {
    readonly content: {
      readonly original: number;
      readonly indexed: number;
      readonly stored: number;
    };
    readonly description: { readonly original: number; readonly published: number };
    readonly headings: { readonly original: number; readonly published: number };
    /** True when indexed or published text is shorter than the source text. */
    readonly truncated: boolean;
  };
}

export interface FileSize {
  readonly path: string;
  readonly bytes: number;
  readonly gzipBytes: number;
  readonly brotliBytes: number;
}

export interface BudgetStatus {
  readonly name: 'indexRawBytes' | 'indexTransferBytes' | 'largestChunkBytes';
  readonly limit: number;
  readonly warnAt?: number;
  readonly measured: number;
  readonly status: 'ok' | 'warning' | 'exceeded';
}

/** What the public artifacts expose (ARCHITECTURE section 3.4, SECURITY section 2.10). */
export interface PublicationReport {
  readonly documents: readonly PublishedDocument[];
  readonly excluded: readonly Exclusion[];
  readonly totals: {
    readonly documents: number;
    readonly excluded: number;
    readonly truncated: number;
    readonly publishedBytesByField: Readonly<Record<string, number>>;
    readonly docStoreBytes: number;
    readonly indexBytes: number;
    readonly artifactBytes: {
      readonly raw: number;
      readonly gzip: number;
      readonly brotli: number;
    };
    readonly files: readonly FileSize[];
  };
  readonly budgets: readonly BudgetStatus[];
}

/** Default `docStore.maxChunkBytes` of @yoursearch/core (SECURITY section 3.4). */
const DEFAULT_MAX_CHUNK_BYTES = 1024 * 1024;

/** Gzip at level 6 (typical servers) and brotli at quality 11 (typical precompression). */
export function measure(path: string, bytes: Uint8Array): FileSize {
  return {
    path,
    bytes: bytes.length,
    gzipBytes: gzipSync(bytes, { level: 6 }).length,
    brotliBytes: brotliCompressSync(bytes, {
      params: {
        [constants.BROTLI_PARAM_QUALITY]: 11,
        [constants.BROTLI_PARAM_SIZE_HINT]: bytes.length,
      },
    }).length,
  };
}

export function budgetStatus(
  name: BudgetStatus['name'],
  measured: number,
  limit: number,
  warnAt?: number,
): BudgetStatus {
  const status =
    measured > limit ? 'exceeded' : warnAt !== undefined && measured > warnAt ? 'warning' : 'ok';
  return { name, limit, ...(warnAt === undefined ? {} : { warnAt }), measured, status };
}

export interface PublicationInput {
  readonly manifest: IndexManifest;
  readonly collected: readonly CollectedDocument[];
  readonly exclusions: readonly Exclusion[];
  /** The exact published document store, parsed back from the chunk files. */
  readonly stored: readonly StoredDocument[];
  readonly indexFiles: readonly FileSize[];
  readonly chunkFiles: readonly FileSize[];
  readonly budgets: BuildBudgets;
  readonly maxChunkBytes: number | undefined;
}

export function publicationReport(input: PublicationInput): PublicationReport {
  const storedById = new Map(input.stored.map((d) => [d.id, d]));
  const searchable = Object.keys(input.manifest.fields.searchable) as SearchableField[];
  const bytesByField: Record<string, number> = {};
  const documents = input.collected.map(({ document, truncation }): PublishedDocument => {
    const stored = storedById.get(document.id);
    const storedFields: Record<string, number> = {};
    if (stored !== undefined) {
      for (const [field, value] of Object.entries(stored)) {
        if (value === undefined) continue;
        const bytes = Buffer.byteLength(canonicalJson(value), 'utf8');
        storedFields[field] = bytes;
        bytesByField[field] = (bytesByField[field] ?? 0) + bytes;
      }
    }
    const present: Record<SearchableField, boolean> = {
      title: document.title !== '',
      headings: document.headings.length > 0,
      tags: document.tags.length > 0,
      description: (document.description ?? '') !== '',
      authors: document.authors.length > 0,
      content: document.content !== '',
      code: (document.code ?? '') !== '',
    };
    const storedContent = stored?.content === undefined ? 0 : codePointLength(stored.content);
    return {
      id: document.id,
      url: document.url,
      source: document.source.sourceId,
      type: document.type,
      storedFields,
      metadataKeys: Object.keys(stored?.metadata ?? {}).sort(),
      indexedFields: searchable.filter((field) => present[field]),
      truncation: {
        content: { ...truncation.contentChars, stored: storedContent },
        description: truncation.descriptionChars,
        headings: truncation.headingChars,
        truncated: truncation.truncated,
      },
    };
  });

  const files = [...input.indexFiles, ...input.chunkFiles];
  const sum = (list: readonly FileSize[], key: 'bytes' | 'gzipBytes' | 'brotliBytes'): number =>
    list.reduce((n, f) => n + f[key], 0);
  const indexRaw = sum(input.indexFiles, 'bytes');
  const indexGzip = sum(input.indexFiles, 'gzipBytes');
  const largestChunk = Math.max(0, ...input.chunkFiles.map((f) => f.bytes));
  return {
    documents,
    excluded: input.exclusions,
    totals: {
      documents: documents.length,
      excluded: input.exclusions.length,
      truncated: documents.filter((d) => d.truncation.truncated).length,
      publishedBytesByField: Object.fromEntries(
        Object.entries(bytesByField).sort(([a], [b]) => (a < b ? -1 : 1)),
      ),
      docStoreBytes: sum(input.chunkFiles, 'bytes'),
      indexBytes: indexRaw,
      artifactBytes: {
        raw: sum(files, 'bytes'),
        gzip: sum(files, 'gzipBytes'),
        brotli: sum(files, 'brotliBytes'),
      },
      files,
    },
    budgets: [
      budgetStatus(
        'indexRawBytes',
        indexRaw,
        input.budgets.maxIndexRawBytes,
        input.budgets.warnIndexRawBytes,
      ),
      budgetStatus(
        'indexTransferBytes',
        indexGzip,
        input.budgets.maxIndexTransferBytes,
        input.budgets.warnIndexTransferBytes,
      ),
      budgetStatus(
        'largestChunkBytes',
        largestChunk,
        input.maxChunkBytes ?? DEFAULT_MAX_CHUNK_BYTES,
      ),
    ],
  };
}

import { ANALYZER_ID, ANALYZER_VERSION, createAnalyzer } from './analysis/analyzer.ts';
import { buildCompletionData, type FieldTexts } from './completion.ts';
import type { IndexableRecord } from './engine/engine.ts';
import {
  createMiniSearchBuilder,
  ENGINE_ID,
  ENGINE_SERIALIZATION_VERSION,
  ENGINE_VERSION,
} from './engine/minisearch.ts';
import { YourSearchError } from './errors.ts';
import { FORMAT, FORMAT_VERSION, type ManifestDraft } from './manifest.ts';
import { serializePartition, type DocTuple, type PartitionData } from './partition.ts';
import {
  isMetadataKey,
  resolveSettings,
  type IndexSettings,
  type ResolvedSettings,
} from './settings.ts';
import {
  SEARCHABLE_FIELDS,
  type FilterField,
  type MetadataValue,
  type SearchableField,
  type SearchDocument,
  type StoredDocument,
  type StoredField,
} from './types.ts';
import { canonicalJson } from './util/canonical-json.ts';
import {
  compareCodePoints,
  filterKey,
  truncateCodePoints,
  uniqueInOrder,
  utf8ByteLength,
} from './util/text.ts';

export interface BuiltPartition {
  readonly id: string;
  /** Text of the partition index file (opaque format). */
  readonly index: string;
  /** Text of each document-store chunk: a JSON array of `StoredDocument`. */
  readonly docStoreChunks: readonly string[];
}

export interface BuiltIndex {
  readonly manifest: ManifestDraft;
  readonly partitions: readonly BuiltPartition[];
}

const DAY_MS = 86_400_000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const DEFAULT_PARTITION = 'default';

/**
 * Build an index from normalized documents. Pure and deterministic: no I/O, no clock,
 * no randomness. Input order does not matter; documents are sorted by id (code point).
 * Hashing, file naming, and publication are the build pipeline's job (M2).
 */
export function buildIndex(
  documents: readonly SearchDocument[],
  settings: IndexSettings = {},
): BuiltIndex {
  const resolved = resolveSettings(settings);
  documents.forEach(validateDocument);
  const docs = [...documents].sort((a, b) => compareCodePoints(a.id, b.id));
  for (let i = 1; i < docs.length; i++) {
    if (docs[i - 1]?.id === docs[i]?.id) {
      throw new YourSearchError(
        'INVALID_DOCUMENTS',
        `duplicate document id ${JSON.stringify(docs[i]?.id)}`,
      );
    }
  }

  const analyzer = createAnalyzer(resolved.analyzer);
  const fields = SEARCHABLE_FIELDS.filter((field) => resolved.fields[field] !== undefined);

  // Document store: stored documents in id order, cut into chunks by size.
  const stored = docs.map((doc) => canonicalJson(toStoredDocument(doc, resolved)));
  const { chunks, chunkOf } = chunkDocuments(stored, resolved);

  // Completion dictionary, built from the analyzer's index terms independently of the
  // engine. Analysis results are kept so the engine reuses them instead of re-analyzing.
  const records = docs.map((doc) => toIndexableRecord(doc, fields));
  const analyzed = new Map<string, readonly string[]>();
  const analyze = (text: string): readonly string[] => {
    let terms = analyzed.get(text);
    if (terms === undefined) {
      terms = analyzer.indexTerms(text);
      analyzed.set(text, terms);
    }
    return terms;
  };
  const completions = buildCompletionData(
    records.map((record): FieldTexts => {
      const texts: Array<[SearchableField, string]> = [];
      for (const field of fields) {
        const text = record[field];
        if (text !== undefined) texts.push([field, text]);
      }
      return texts;
    }),
    resolved.fields,
    analyze,
  );

  // Inverted index.
  const builder = createMiniSearchBuilder(
    {
      fields,
      boosts: resolved.fields,
      bm25: resolved.ranking.bm25,
      maxFuzzy: resolved.query.maxFuzzy,
      weights: resolved.query.weights,
    },
    (text) => [...analyze(text)],
  );
  builder.addAll(records);
  analyzed.clear();

  // Per-document records: chunk, type, exact-title key, recency day, filter values.
  const types = uniqueInOrder(docs.map((d) => d.type)).sort(compareCodePoints);
  const typeIndex = new Map(types.map((type, i) => [type, i]));
  const tables = resolved.filters.map((field) => buildFilterTable(docs, field));
  const recencyField = resolved.ranking.recency?.field;
  const tuples: DocTuple[] = docs.map((doc, i) => {
    const date = recencyField === undefined ? undefined : doc[recencyField];
    return [
      doc.id,
      chunkOf[i] ?? 0,
      typeIndex.get(doc.type) ?? 0,
      uniqueInOrder(analyzer.queryTerms(doc.title)).join(' '),
      date === undefined ? null : Math.floor(Date.parse(date) / DAY_MS),
      tables.map((table, f) =>
        uniqueInOrder(filterValuesOf(doc, resolved.filters[f] as FilterField).map(filterKey))
          .map((key) => table.index.get(key) ?? 0)
          .sort((a, b) => a - b),
      ),
    ];
  });
  const data: PartitionData = {
    types,
    filterValues: tables.map((t) => t.values),
    docs: tuples,
    completions,
  };

  const byType: Record<string, number> = {};
  for (const doc of docs) byType[doc.type] = (byType[doc.type] ?? 0) + 1;
  let referenceDate: string | undefined;
  if (recencyField !== undefined) {
    for (const doc of docs) {
      const date = doc[recencyField];
      if (date !== undefined && (referenceDate === undefined || date > referenceDate))
        referenceDate = date;
    }
  }

  const manifest: ManifestDraft = {
    format: FORMAT,
    formatVersion: FORMAT_VERSION,
    engine: {
      id: ENGINE_ID,
      version: ENGINE_VERSION,
      serializationVersion: ENGINE_SERIALIZATION_VERSION,
    },
    analyzer: {
      id: ANALYZER_ID,
      version: ANALYZER_VERSION,
      options: analyzer.options,
      fingerprint: analyzer.fingerprint,
    },
    fields: { searchable: resolved.fields, stored: storedFields(resolved) },
    ranking: resolved.ranking,
    store: resolved.store,
    query: resolved.query,
    filters: resolved.filters,
    partitions: [
      {
        id: DEFAULT_PARTITION,
        selector: {},
        documentCount: docs.length,
        docStore: {
          chunkTargetBytes: resolved.docStore.chunkTargetBytes,
          chunkCount: chunks.length,
        },
      },
    ],
    stats: {
      documentCount: docs.length,
      byType,
      ...(referenceDate === undefined ? {} : { referenceDate }),
    },
  };

  return {
    manifest,
    partitions: [
      {
        id: DEFAULT_PARTITION,
        index: serializePartition(builder.toJSON(), data),
        docStoreChunks: chunks,
      },
    ],
  };
}

function toIndexableRecord(doc: SearchDocument, fields: readonly string[]): IndexableRecord {
  const values: Record<string, string | undefined> = {
    title: doc.title,
    // Joined with newlines: the analyzer never joins tokens across a newline, so no
    // term spans two headings, tags, or authors (ARCHITECTURE section 7.3).
    headings: doc.headings.map((h) => h.text).join('\n'),
    tags: doc.tags.join('\n'),
    description: doc.description,
    authors: doc.authors.map((a) => a.name).join('\n'),
    content: doc.content,
    code: doc.code,
  };
  const record: Record<string, string> = { id: doc.id };
  for (const field of fields) {
    const value = values[field];
    if (value !== undefined && value !== '') record[field] = value;
  }
  return record as IndexableRecord;
}

function storedFields(settings: ResolvedSettings): StoredField[] {
  const fields: StoredField[] = [
    'id',
    'type',
    'title',
    'description',
    'url',
    'tags',
    'headings',
    'authors',
    'publishedAt',
    'modifiedAt',
    'language',
    'source',
  ];
  if (settings.store.metadata.length > 0) fields.push('metadata');
  if (settings.store.content !== 'none') fields.push('content');
  return fields;
}

function toStoredDocument(doc: SearchDocument, settings: ResolvedSettings): StoredDocument {
  let metadata: Record<string, MetadataValue> | undefined;
  if (doc.metadata !== undefined) {
    for (const key of settings.store.metadata) {
      if (Object.prototype.hasOwnProperty.call(doc.metadata, key)) {
        metadata ??= {};
        metadata[key] = doc.metadata[key] as MetadataValue;
      }
    }
  }
  let content: string | undefined;
  if (settings.store.content === 'full') content = doc.content;
  else if (settings.store.content === 'excerpt')
    content = truncateCodePoints(doc.content, settings.store.excerptChars).text;
  return {
    id: doc.id,
    type: doc.type,
    title: doc.title,
    ...(doc.description === undefined ? {} : { description: doc.description }),
    url: doc.url,
    tags: [...doc.tags],
    headings: doc.headings.map((h) =>
      h.anchor === undefined
        ? { depth: h.depth, text: h.text }
        : { depth: h.depth, text: h.text, anchor: h.anchor },
    ),
    authors: doc.authors.map((a) =>
      a.url === undefined ? { name: a.name } : { name: a.name, url: a.url },
    ),
    ...(doc.publishedAt === undefined ? {} : { publishedAt: doc.publishedAt }),
    ...(doc.modifiedAt === undefined ? {} : { modifiedAt: doc.modifiedAt }),
    ...(doc.language === undefined ? {} : { language: doc.language }),
    source: doc.source.sourceId,
    ...(metadata === undefined ? {} : { metadata }),
    ...(content === undefined ? {} : { content }),
  };
}

/** Cut stored documents (canonical JSON, id order) into chunks of at most the target size. */
function chunkDocuments(
  stored: readonly string[],
  settings: ResolvedSettings,
): { chunks: string[]; chunkOf: number[] } {
  const { chunkTargetBytes, maxChunkBytes } = settings.docStore;
  const chunks: string[] = [];
  const chunkOf: number[] = [];
  let current: string[] = [];
  let currentBytes = 2; // "[" and "]"
  const flush = (): void => {
    if (current.length === 0) return;
    if (currentBytes > maxChunkBytes) {
      throw new YourSearchError(
        'CHUNK_TOO_LARGE',
        `a document-store chunk would be ${currentBytes} bytes (max ${maxChunkBytes})`,
      );
    }
    chunks.push(`[${current.join(',')}]`);
    current = [];
    currentBytes = 2;
  };
  for (const json of stored) {
    const size = utf8ByteLength(json);
    // A chunk exceeds the target only when a single document is larger than it.
    if (current.length > 0 && currentBytes + 1 + size > chunkTargetBytes) flush();
    currentBytes += size + (current.length > 0 ? 1 : 0);
    current.push(json);
    chunkOf.push(chunks.length);
  }
  flush();
  return { chunks, chunkOf };
}

interface FilterTable {
  readonly values: string[];
  readonly index: ReadonlyMap<string, number>;
}

/** Display value per filter key: the first spelling in id order. Sorted by key. */
function buildFilterTable(docs: readonly SearchDocument[], field: FilterField): FilterTable {
  const display = new Map<string, string>();
  for (const doc of docs) {
    for (const value of filterValuesOf(doc, field)) {
      const key = filterKey(value);
      if (!display.has(key)) display.set(key, value.normalize('NFC'));
    }
  }
  const keys = [...display.keys()].sort(compareCodePoints);
  return {
    values: keys.map((key) => display.get(key) ?? key),
    index: new Map(keys.map((key, i) => [key, i])),
  };
}

export function filterValuesOf(doc: SearchDocument, field: FilterField): string[] {
  switch (field) {
    case 'type':
      return [doc.type];
    case 'tags':
      return [...doc.tags];
    case 'source':
      return [doc.source.sourceId];
    case 'language':
      return doc.language === undefined ? [] : [doc.language];
    case 'authors':
      return doc.authors.map((a) => a.name);
    default: {
      const key = field.slice('metadata.'.length);
      const value =
        doc.metadata !== undefined && Object.prototype.hasOwnProperty.call(doc.metadata, key)
          ? doc.metadata[key]
          : undefined;
      if (value === undefined || value === null) return [];
      return (Array.isArray(value) ? value : [value]).map(String);
    }
  }
}

function isHeading(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const h = value as Record<string, unknown>;
  return (
    typeof h.depth === 'number' &&
    Number.isInteger(h.depth) &&
    h.depth >= 1 &&
    h.depth <= 6 &&
    typeof h.text === 'string' &&
    (h.anchor === undefined || typeof h.anchor === 'string')
  );
}

function isAuthor(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const a = value as Record<string, unknown>;
  return typeof a.name === 'string' && (a.url === undefined || typeof a.url === 'string');
}

function validateDocument(doc: SearchDocument, index: number): void {
  const bad: (message: string) => never = (message) => {
    const id = typeof (doc as { id?: unknown } | null)?.id === 'string' ? doc.id : `#${index}`;
    throw new YourSearchError('INVALID_DOCUMENTS', `document ${JSON.stringify(id)}: ${message}`);
  };
  if (typeof doc !== 'object' || (doc as unknown) === null) bad('must be an object');
  if (typeof doc.id !== 'string' || doc.id.length === 0) bad('id must be a non-empty string');
  if (typeof doc.type !== 'string' || doc.type.length === 0) bad('type must be a non-empty string');
  for (const key of ['title', 'content', 'url'] as const) {
    if (typeof doc[key] !== 'string') bad(`${key} must be a string`);
  }
  for (const key of ['description', 'code', 'language'] as const) {
    if (doc[key] !== undefined && typeof doc[key] !== 'string') bad(`${key} must be a string`);
  }
  for (const key of ['publishedAt', 'modifiedAt'] as const) {
    const value = doc[key];
    if (
      value !== undefined &&
      (typeof value !== 'string' || !ISO_DATE.test(value) || Number.isNaN(Date.parse(value)))
    ) {
      bad(`${key} must be an ISO 8601 UTC timestamp`);
    }
  }
  if (!Array.isArray(doc.tags) || doc.tags.some((t) => typeof t !== 'string'))
    bad('tags must be an array of strings');
  if (!Array.isArray(doc.headings) || !(doc.headings as readonly unknown[]).every(isHeading)) {
    bad('headings must be an array of { depth: 1-6, text, anchor? }');
  }
  if (!Array.isArray(doc.authors) || !(doc.authors as readonly unknown[]).every(isAuthor)) {
    bad('authors must be an array of { name, url? }');
  }
  if (
    typeof doc.source !== 'object' ||
    typeof doc.source.sourceId !== 'string' ||
    doc.source.sourceId.length === 0
  ) {
    bad('source.sourceId must be a non-empty string');
  }
  if (doc.metadata !== undefined) {
    if (typeof doc.metadata !== 'object' || Array.isArray(doc.metadata))
      bad('metadata must be an object');
    for (const [key, value] of Object.entries(doc.metadata)) {
      if (!isMetadataKey(key)) bad(`metadata key ${JSON.stringify(key)} is invalid`);
      const ok = (v: unknown): boolean =>
        v === null || ['string', 'number', 'boolean'].includes(typeof v);
      if (Array.isArray(value) ? !value.every((v) => v !== null && ok(v)) : !ok(value)) {
        bad(`metadata.${key} must be a primitive or an array of primitives`);
      }
      if (typeof value === 'number' && !Number.isFinite(value))
        bad(`metadata.${key} must be finite`);
    }
  }
}

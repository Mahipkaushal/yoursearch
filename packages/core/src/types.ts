/** Fields the inverted index can search, in their canonical order. */
export type SearchableField =
  'title' | 'headings' | 'tags' | 'description' | 'authors' | 'content' | 'code';

export const SEARCHABLE_FIELDS: readonly SearchableField[] = [
  'title',
  'headings',
  'tags',
  'description',
  'authors',
  'content',
  'code',
];

export interface Heading {
  readonly depth: 1 | 2 | 3 | 4 | 5 | 6;
  readonly text: string;
  /** Fragment id without `#`. Unique within the document (CONTENT_MODEL section 4.6). */
  readonly anchor?: string;
}

export interface Author {
  readonly name: string;
  readonly url?: string;
}

export type SourceFormat = 'markdown' | 'mdx' | 'json' | 'pdf' | 'html' | 'text';

export interface SourceInfo {
  readonly sourceId: string;
  readonly adapter: string;
  readonly format: SourceFormat;
  /** Project-relative POSIX path, or absolute URL for the url adapter. */
  readonly location: string;
  readonly pointer?: string;
  readonly page?: number;
  readonly contentHash: string;
}

export type MetadataValue =
  string | number | boolean | null | ReadonlyArray<string | number | boolean>;

/** A normalized, validated document (CONTENT_MODEL section 2). */
export interface SearchDocument {
  readonly id: string;
  readonly type: string;
  readonly title: string;
  readonly description?: string;
  readonly content: string;
  readonly code?: string;
  readonly url: string;
  readonly tags: readonly string[];
  readonly headings: readonly Heading[];
  readonly authors: readonly Author[];
  readonly publishedAt?: string;
  readonly modifiedAt?: string;
  readonly language?: string;
  readonly source: SourceInfo;
  readonly metadata?: Readonly<Record<string, MetadataValue>>;
}

/** The published subset of a document, stored in document-store chunks (CONTENT_MODEL section 3). */
export interface StoredDocument {
  readonly id: string;
  readonly type: string;
  readonly title: string;
  readonly description?: string;
  readonly url: string;
  readonly tags: readonly string[];
  readonly headings: readonly Heading[];
  readonly authors: readonly Author[];
  readonly publishedAt?: string;
  readonly modifiedAt?: string;
  readonly language?: string;
  /** Source id only; full source locations are never published. */
  readonly source: string;
  readonly metadata?: Readonly<Record<string, MetadataValue>>;
  /** Snippet source; omitted when `store.content` is `'none'`. */
  readonly content?: string;
}

export type StoredField = keyof StoredDocument;

/** Fields that can be used in structured filters and facets. */
export type FilterField =
  'type' | 'tags' | 'source' | 'language' | 'authors' | `metadata.${string}`;

/** Minimal abort-signal shape, so the core needs no DOM or Node typings. */
export interface AbortSignalLike {
  readonly aborted: boolean;
}

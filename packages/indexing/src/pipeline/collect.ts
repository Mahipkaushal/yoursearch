import type { ResolvedConfig, ResolvedSource } from '@yoursearch/config';
import type {
  AdapterDiagnostic,
  ContentAdapter,
  DocumentDraft,
  SafeFileSystem,
  SearchDocument,
} from '@yoursearch/core';

import type { AdapterRegistry } from '../registry.ts';
import type { Diagnostic, Exclusion } from '../report/diagnostics.ts';
import { canonicalJson, sha256 } from './canonical.ts';
import { draftLocation, normalizeDraft, type Truncation } from './normalize.ts';
import { compareCodePoints } from './text.ts';
import { canonicalUrl } from './url.ts';

const SUPPORTED_CAPABILITIES = new Set<string>(['filesystem']);

export interface CollectedDocument {
  readonly document: SearchDocument;
  readonly truncation: Truncation;
}

export interface Collected {
  /** Valid, deduplicated documents sorted by id (code point). */
  readonly documents: readonly CollectedDocument[];
  readonly diagnostics: readonly Diagnostic[];
  readonly exclusions: readonly Exclusion[];
  /** Name, version, and options hash of each source's adapter, in source order. */
  readonly adapters: ReadonlyArray<{
    readonly sourceId: string;
    readonly name: string;
    readonly version: string;
    readonly optionsHash: string;
  }>;
}

interface SourceRun {
  readonly source: ResolvedSource;
  readonly adapter: ContentAdapter | undefined;
  readonly drafts: DocumentDraft[];
  readonly optionsHash: string;
}

/**
 * Run every source's adapter and apply the document lifecycle (CONTENT_MODEL section 4):
 * drafts, normalization, limits, validation, the `onInvalid` policy, deduplication, and
 * sorting. Adapters run concurrently; results are combined in config order, so the output
 * does not depend on timing (ARCHITECTURE section 6.3).
 */
export async function collectDocuments(
  config: ResolvedConfig,
  registry: AdapterRegistry,
  fs: SafeFileSystem,
  signal: AbortSignal | undefined,
): Promise<Collected> {
  const diagnostics: Diagnostic[] = [];
  const exclusions: Exclusion[] = [];
  const abort = signal ?? new AbortController().signal;

  const runs = await Promise.all(
    config.sources.map((source) =>
      runSource(source, config, registry, fs, abort, diagnostics, exclusions),
    ),
  );

  let total = 0;
  for (const run of runs) total += run.drafts.length;
  if (total > config.limits.documentsTotal) {
    diagnostics.push({
      level: 'error',
      code: 'DOCUMENTS_TOTAL_EXCEEDED',
      message: `the sources produced ${total} documents, more than limits.documentsTotal (${config.limits.documentsTotal}). Narrow the sources or raise the limit.`,
    });
  }

  // Lifecycle, in config source order then adapter emission order.
  const candidates: Array<CollectedDocument & { readonly sourceIndex: number }> = [];
  runs.forEach((run, sourceIndex) => {
    const { source, adapter } = run;
    if (adapter === undefined) return;
    for (const draft of run.drafts) {
      const { location, pointer } = draftLocation(draft);
      const where = {
        sourceId: source.id,
        location,
        ...(pointer === undefined ? {} : { pointer }),
      };
      if (draft.draft === true && !config.includeDrafts) {
        exclusions.push({ ...where, ...idOf(draft), reason: 'DRAFT', message: 'draft: true' });
        diagnostics.push({
          level: 'info',
          code: 'DRAFT_EXCLUDED',
          message: 'draft excluded',
          ...where,
          ...idOf(draft),
        });
        continue;
      }
      const warnings: Array<{ code: string; message: string }> = [];
      const result = normalizeDraft(draft, {
        sourceId: source.id,
        adapter: adapter.name,
        sourceType: source.type,
        limits: config.limits,
        allowHttp: config.site.allowHttp,
        warn: (code, message) => warnings.push({ code, message }),
      });
      const documentId = result.ok ? result.document.id : result.documentId;
      for (const w of warnings) {
        diagnostics.push({
          level: 'warning',
          ...w,
          ...where,
          ...(documentId === undefined ? {} : { documentId }),
        });
      }
      if (result.ok) {
        candidates.push({ document: result.document, truncation: result.truncation, sourceIndex });
        continue;
      }
      const skip = source.onInvalid === 'skip';
      diagnostics.push({
        level: skip ? 'warning' : 'error',
        code: result.code,
        message: result.message,
        ...where,
        ...(documentId === undefined ? {} : { documentId }),
      });
      if (skip) {
        exclusions.push({
          ...where,
          ...(documentId === undefined ? {} : { documentId }),
          reason: result.reason,
          message: result.message,
        });
      }
    }
  });

  const documents = dedupe(candidates, config, diagnostics, exclusions);
  documents.sort((a, b) => compareCodePoints(a.document.id, b.document.id));
  return {
    documents,
    diagnostics,
    exclusions,
    adapters: runs
      .filter((r) => r.adapter !== undefined)
      .map((r) => ({
        sourceId: r.source.id,
        name: (r.adapter as ContentAdapter).name,
        version: (r.adapter as ContentAdapter).version,
        optionsHash: r.optionsHash,
      })),
  };
}

async function runSource(
  source: ResolvedSource,
  config: ResolvedConfig,
  registry: AdapterRegistry,
  fs: SafeFileSystem,
  signal: AbortSignal,
  diagnostics: Diagnostic[],
  exclusions: Exclusion[],
): Promise<SourceRun> {
  const fail = (code: string, message: string): SourceRun => {
    diagnostics.push({ level: 'error', code, message, sourceId: source.id });
    return { source, adapter: undefined, drafts: [], optionsHash: '' };
  };
  const adapter = registry.get(source.adapter);
  if (adapter === undefined) {
    return fail(
      'ADAPTER_UNKNOWN',
      `adapter ${JSON.stringify(source.adapter)} is not registered (available: ${registry.names().join(', ') || 'none'})`,
    );
  }
  const unsupported = adapter.capabilities.filter((c) => !SUPPORTED_CAPABILITIES.has(c));
  if (unsupported.length > 0) {
    return fail(
      'ADAPTER_CAPABILITY_UNSUPPORTED',
      `adapter ${adapter.name} needs unsupported capabilities: ${unsupported.join(', ')}`,
    );
  }
  let options: unknown;
  try {
    options = adapter.parseOptions(source.options);
  } catch (error) {
    return fail('ADAPTER_OPTIONS_INVALID', error instanceof Error ? error.message : String(error));
  }

  const drafts: DocumentDraft[] = [];
  const at = (d: AdapterDiagnostic): Omit<Diagnostic, 'level' | 'code' | 'message'> => ({
    sourceId: source.id,
    ...(d.location === undefined ? {} : { location: d.location }),
    ...(d.pointer === undefined ? {} : { pointer: d.pointer }),
    ...(d.line === undefined ? {} : { line: d.line }),
    ...(d.column === undefined ? {} : { column: d.column }),
  });
  const push = (level: Diagnostic['level'], d: AdapterDiagnostic): void => {
    diagnostics.push({ level, code: d.code, message: d.message, ...at(d) });
  };
  const context = {
    source: { id: source.id, ...(source.type === undefined ? {} : { type: source.type }), options },
    limits: config.limits,
    signal,
    logger: {
      info: (d: AdapterDiagnostic) => {
        push('info', d);
      },
      warn: (d: AdapterDiagnostic) => {
        push('warning', d);
      },
      error: (d: AdapterDiagnostic) => {
        push('error', d);
      },
      invalid: (d: AdapterDiagnostic & { location: string }) => {
        const skip = source.onInvalid === 'skip';
        push(skip ? 'warning' : 'error', d);
        if (skip) {
          exclusions.push({
            sourceId: source.id,
            location: d.location,
            ...(d.pointer === undefined ? {} : { pointer: d.pointer }),
            reason: 'INVALID',
            message: d.message,
          });
        }
      },
      skip: (d: AdapterDiagnostic & { location: string; reason: Exclusion['reason'] }) => {
        push('warning', d);
        exclusions.push({
          sourceId: source.id,
          location: d.location,
          ...(d.pointer === undefined ? {} : { pointer: d.pointer }),
          reason: d.reason,
          message: d.message,
        });
      },
    },
    ...(adapter.capabilities.includes('filesystem') ? { fs } : {}),
  };
  try {
    for await (const draft of adapter.load(context)) {
      if (signal.aborted) break;
      drafts.push(draft);
      if (drafts.length > config.limits.documentsPerSource) {
        diagnostics.push({
          level: 'error',
          code: 'DOCUMENTS_PER_SOURCE_EXCEEDED',
          sourceId: source.id,
          message: `source produced more than limits.documentsPerSource (${config.limits.documentsPerSource}) documents. Narrow its include patterns or raise the limit.`,
        });
        break;
      }
    }
  } catch (error) {
    diagnostics.push({
      level: 'error',
      code: 'ADAPTER_FAILED',
      sourceId: source.id,
      message: `adapter ${adapter.name} failed: ${error instanceof Error ? error.message : String(error)}`,
    });
  }
  let optionsHash: string;
  try {
    optionsHash = sha256(canonicalJson(source.options));
  } catch {
    optionsHash = 'unserializable';
  }
  return { source, adapter, drafts, optionsHash };
}

function dedupe(
  candidates: ReadonlyArray<CollectedDocument & { readonly sourceIndex: number }>,
  config: ResolvedConfig,
  diagnostics: Diagnostic[],
  exclusions: Exclusion[],
): CollectedDocument[] {
  // "First" means first in config source order, then by id (CONTENT_MODEL 4.9).
  const ordered = [...candidates].sort(
    (a, b) => a.sourceIndex - b.sourceIndex || compareCodePoints(a.document.id, b.document.id),
  );
  const kept: CollectedDocument[] = [];
  const byId = new Map<string, SearchDocument>();
  const byUrl = new Map<string, SearchDocument>();
  const byHash = new Map<string, SearchDocument>();
  for (const candidate of ordered) {
    const doc = candidate.document;
    const where = {
      sourceId: doc.source.sourceId,
      location: doc.source.location,
      ...(doc.source.pointer === undefined ? {} : { pointer: doc.source.pointer }),
      documentId: doc.id,
    };
    const firstWithId = byId.get(doc.id);
    if (firstWithId !== undefined) {
      const message = `duplicate id ${JSON.stringify(doc.id)} (first defined in ${firstWithId.source.location})`;
      if (config.dedupe.ids === 'error') {
        diagnostics.push({ level: 'error', code: 'DUPLICATE_ID', message, ...where });
      } else {
        diagnostics.push({ level: 'warning', code: 'DUPLICATE_ID', message, ...where });
        exclusions.push({ ...where, reason: 'DUPLICATE_ID', message });
      }
      continue;
    }
    const url = canonicalUrl(doc.url, config.site.baseUrl);
    const firstWithUrl = byUrl.get(url);
    if (firstWithUrl !== undefined) {
      const message = `duplicate url ${doc.url} (same page as ${JSON.stringify(firstWithUrl.id)})`;
      if (config.dedupe.urls === 'error') {
        diagnostics.push({ level: 'error', code: 'DUPLICATE_URL', message, ...where });
      } else {
        diagnostics.push({ level: 'warning', code: 'DUPLICATE_URL', message, ...where });
        exclusions.push({ ...where, reason: 'DUPLICATE_URL', message });
      }
      continue;
    }
    // contentHash includes the url (CONTENT_MODEL 4.10), so duplicate content is compared on
    // the text fields alone: the same text under another id and url is what 4.9 reports.
    const contentKey = sha256(
      canonicalJson({
        title: doc.title,
        description: doc.description,
        content: doc.content,
        code: doc.code,
      }),
    );
    const firstWithHash = byHash.get(contentKey);
    if (firstWithHash !== undefined && config.dedupe.content === 'warn') {
      diagnostics.push({
        level: 'warning',
        code: 'DUPLICATE_CONTENT',
        message: `same content as ${JSON.stringify(firstWithHash.id)}; both are kept`,
        ...where,
      });
    }
    byId.set(doc.id, doc);
    byUrl.set(url, doc);
    if (firstWithHash === undefined) byHash.set(contentKey, doc);
    kept.push({ document: doc, truncation: candidate.truncation });
  }
  return kept;
}

function idOf(draft: DocumentDraft): { documentId?: string } {
  return typeof draft.id === 'string' ? { documentId: draft.id } : {};
}

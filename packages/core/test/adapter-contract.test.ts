/**
 * The adapter contract is a type-only addition to the public API (M2, TD-26). These tests
 * check that a third-party adapter can be written against the exported types alone, and
 * that the addition did not change core's runtime exports.
 */
import { describe, expect, expectTypeOf, it } from 'vitest';

import * as core from '@yoursearch/core';
import type {
  AdapterContext,
  ContentAdapter,
  DiagnosticLogger,
  DocumentDraft,
  IngestionLimits,
  SafeFileSystem,
} from '@yoursearch/core';

interface ChangelogOptions {
  readonly file: string;
}

/** A minimal third-party adapter written only against the public contract types. */
const changelogAdapter: ContentAdapter<ChangelogOptions> = {
  name: 'changelog',
  version: '1.0.0',
  capabilities: ['filesystem'],
  parseOptions(raw: unknown): ChangelogOptions {
    if (
      typeof raw !== 'object' ||
      raw === null ||
      !('file' in raw) ||
      typeof raw.file !== 'string'
    ) {
      throw new Error('options.file must be a string');
    }
    return { file: raw.file };
  },
  async *load(context: AdapterContext<ChangelogOptions>): AsyncIterable<DocumentDraft> {
    const fs = context.fs;
    if (fs === undefined) return;
    const bytes = await fs.readFile(context.source.options.file, {
      maxBytes: context.limits.markdownFileBytes,
    });
    const text = new TextDecoder().decode(bytes);
    for (const [i, entry] of text.split('\n## ').entries()) {
      if (context.signal.aborted) return;
      yield {
        id: `${context.source.id}:${i}`,
        title: entry.split('\n')[0] ?? '',
        content: entry,
        source: { location: context.source.options.file, format: 'markdown' },
      };
    }
  },
};

const limits: IngestionLimits = {
  markdownFileBytes: 1024,
  jsonFileBytes: 1024,
  frontmatterBytes: 64,
  yamlAliasCount: 50,
  astDepth: 256,
  jsonRecordsPerFile: 10,
  documentsPerSource: 10,
};

function memoryFs(files: Record<string, string>): SafeFileSystem {
  return {
    glob: () => Promise.resolve(Object.keys(files).sort()),
    readFile: (path) => Promise.resolve(new TextEncoder().encode(files[path] ?? '')),
    stat: (path) => Promise.resolve({ size: (files[path] ?? '').length }),
  };
}

const silentLogger: DiagnosticLogger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  invalid: () => undefined,
  skip: () => undefined,
};

describe('adapter contract (type-only public API)', () => {
  it('lets a third-party adapter be written and driven with the exported types', async () => {
    const options = changelogAdapter.parseOptions({ file: 'CHANGELOG.md' });
    const drafts: DocumentDraft[] = [];
    for await (const draft of changelogAdapter.load({
      source: { id: 'changelog', options },
      limits,
      logger: silentLogger,
      signal: { aborted: false },
      fs: memoryFs({ 'CHANGELOG.md': '# Changes\n## 1.0.0\nFirst release' }),
    })) {
      drafts.push(draft);
    }
    expect(drafts.map((d) => d.id)).toEqual(['changelog:0', 'changelog:1']);
    expectTypeOf<
      ReturnType<typeof changelogAdapter.parseOptions>
    >().toEqualTypeOf<ChangelogOptions>();
    expectTypeOf<ContentAdapter>().toHaveProperty('load');
  });

  it('rejects drafts without content or source at compile time', () => {
    // @ts-expect-error content and source are required
    const missing: DocumentDraft = { title: 'x' };
    // @ts-expect-error only the filesystem capability exists in v0.1
    const network: ContentAdapter['capabilities'] = ['network'];
    expect([missing, network]).toHaveLength(2);
  });

  it('adds no runtime exports to core', () => {
    expect(Object.keys(core).sort()).toEqual([
      'ANALYZER_ID',
      'ANALYZER_VERSION',
      'DEFAULT_ANALYZER_OPTIONS',
      'DEFAULT_FIELD_WEIGHTS',
      'FORMAT_VERSION',
      'SEARCHABLE_FIELDS',
      'YourSearchError',
      'assembleManifest',
      'buildIndex',
      'createAnalyzer',
      'openIndex',
      'parseManifest',
      'parseSerializedPartition',
      'serializeManifest',
    ]);
  });
});

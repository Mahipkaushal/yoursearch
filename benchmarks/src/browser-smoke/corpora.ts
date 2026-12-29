/**
 * The corpora of the browser harness (run-browser-smoke.ts), each as a set of static files a
 * server can send, with the queries and the words to type.
 *
 * - `documentation`: the index of examples/documentation, real developer documentation, built
 *   by the workspace CLI with the site's own configuration.
 * - `synthetic-1k`, `synthetic-10k`, `synthetic-50k`: the M1 synthetic corpus (synthetic.ts),
 *   built with core's public API. The build budgets of the CLI do not apply there, so sizes
 *   over the defaults can be measured as a diagnostic (TD-31 open item 5).
 * - `project-mixed`: fixtures/project-mixed, built by the workspace CLI.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  assembleManifest,
  buildIndex,
  serializeManifest,
  type FileRef,
  type IndexManifest,
  type SearchRequest,
  type SuggestRequest,
} from '@yoursearch/core';

import { DEV_CORPUS_SETTINGS } from '../../../fixtures/corpus-dev/settings.ts';
import { buildQueries } from '../queries.ts';
import { GENERATOR_VERSION, generateCorpus } from '../synthetic.ts';

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const cli = join(root, 'packages', 'cli', 'dist', 'bin.js');

export interface Corpus {
  readonly name: string;
  readonly description: string;
  readonly documents: number;
  readonly files: ReadonlyMap<string, Uint8Array>;
  readonly manifest: IndexManifest;
  readonly first: SearchRequest;
  readonly searches: ReadonlyArray<{ category: string; request: SearchRequest }>;
  readonly suggestions: ReadonlyArray<{ category: string; request: SuggestRequest }>;
  /** Typed key by key into the search box. */
  readonly words: readonly string[];
  readonly provenance: Record<string, unknown>;
}

export const CORPUS_NAMES = [
  'documentation',
  'synthetic-1k',
  'synthetic-10k',
  'synthetic-50k',
  'project-mixed',
] as const;
export type CorpusName = (typeof CORPUS_NAMES)[number];

export const sha256 = (data: string | Uint8Array): string =>
  createHash('sha256').update(data).digest('hex');

const encoder = new TextEncoder();

export const indexBytes = (corpus: Corpus): number =>
  corpus.manifest.partitions.reduce((sum, p) => sum + p.index.bytes, 0);

/** The M1 synthetic corpus as static artifacts. */
function syntheticCorpus(name: CorpusName, count: number): Corpus {
  const { documents, vocabulary } = generateCorpus(count);
  const queries = buildQueries(documents, vocabulary);
  const built = buildIndex(documents, DEV_CORPUS_SETTINGS);
  const files = new Map<string, Uint8Array>();
  const ref = (id: string, text: string): FileRef => {
    const bytes = encoder.encode(text);
    const hash = sha256(bytes);
    const path = `${id}.${hash.slice(0, 16)}.json`;
    files.set(path, bytes);
    return { path, bytes: bytes.byteLength, sha256: hash };
  };
  const refs = new Map(
    built.partitions.map((p) => [
      p.id,
      {
        index: ref(`${p.id}.index`, p.index),
        chunks: p.docStoreChunks.map((c, i) =>
          ref(`${p.id}.docs.${String(i).padStart(4, '0')}`, c),
        ),
      },
    ]),
  );
  const unidentified = assembleManifest(
    built.manifest,
    { name: 'yoursearch', version: '0.0.0-bench', adapters: [] },
    refs,
  );
  const manifest: IndexManifest = {
    ...unidentified,
    buildId: sha256(serializeManifest(unidentified)),
  };
  files.set('manifest.json', encoder.encode(serializeManifest(manifest)));
  const typeAhead = queries.filter((q) => q.category === 'type-ahead').map((q) => q.request.q);
  return {
    name,
    description: `M1 synthetic corpus, ${String(count)} documents (benchmarks/src/synthetic.ts)`,
    documents: count,
    files,
    manifest,
    first: { q: vocabulary.words[0] ?? 'x' },
    searches: queries
      .filter((q) => q.category !== 'type-ahead')
      .map((q) => ({ category: q.category, request: q.request })),
    suggestions: typeAhead.map((q) => ({ category: 'suggest-type-ahead', request: { q } })),
    // The type-ahead queries are every prefix of 10 words: keep the whole words.
    words: typeAhead.filter((q, i) => !(typeAhead[i + 1] ?? '').startsWith(q)),
    provenance: {
      generatorVersion: GENERATOR_VERSION,
      corpusHash: sha256(JSON.stringify(documents)),
      querySetHash: sha256(JSON.stringify(queries)),
      settings: 'fixtures/corpus-dev/settings.ts (DEV_CORPUS_SETTINGS)',
      builtWith: 'core buildIndex: the build budgets of the CLI do not apply',
    },
  };
}

function run(script: string, args: readonly string[], cwd: string): void {
  const done = spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8' });
  if (done.status !== 0) {
    throw new Error(`${basename(script)} ${args.join(' ')} failed:\n${done.stdout}${done.stderr}`);
  }
}

function readArtifacts(dir: string): { files: Map<string, Uint8Array>; manifest: IndexManifest } {
  const files = new Map<string, Uint8Array>(
    readdirSync(dir).map((name) => [name, readFileSync(join(dir, name))]),
  );
  const bytes = files.get('manifest.json');
  if (bytes === undefined) throw new Error(`no manifest.json in ${dir}`);
  return { files, manifest: JSON.parse(new TextDecoder().decode(bytes)) as IndexManifest };
}

const plain = (category: string, queries: readonly string[]) =>
  queries.map((q) => ({ category, request: { q } }));

/** The documentation site's index, built as the site builds it. */
function documentationCorpus(): Corpus {
  const site = join(root, 'examples', 'documentation');
  run(join(site, 'scripts', 'prepare-content.ts'), [], site);
  run(cli, ['build'], site);
  const { files, manifest } = readArtifacts(join(site, 'public', 'search'));
  const words = [
    'configuration',
    'worker',
    'installation',
    'highlight',
    'accessibility',
    'manifest',
    'markdown',
    'security',
    'debounce',
    'troubleshooting',
  ];
  const searches = [
    ...plain('common-single', ['search', 'index', 'default', 'browser', 'worker', 'document']),
    ...plain('rare-single', ['frontmatter', 'nonce', 'mermaid', 'brotli', 'diacritics', 'nginx']),
    ...plain('multi-term', [
      'web worker fallback',
      'content security policy',
      'keyboard navigation dialog',
      'index too large',
      'markdown front matter',
      'react search provider',
    ]),
    ...plain('typo', ['configuraton', 'instalation', 'higlight', 'worekr', 'accesibility']),
    ...plain('code-identifier', [
      'createSearchClient',
      'maxIndexRawBytes',
      'INDEX_TOO_LARGE',
      'useSearchClient',
      'manifestUrl',
    ]),
    ...['guide', 'doc', 'package'].map((type) => ({
      category: 'filter-heavy',
      request: { q: 'search', filters: { type: [type] } },
    })),
    ...['search', 'index', 'default'].map((q) => ({
      category: 'broad-facets',
      request: { q: `${q} zzqqxx`, facets: true },
    })),
    ...['search', 'index', 'default'].map((q) => ({
      category: 'broad-no-facets',
      request: { q: `${q} zzqqxx`, facets: false },
    })),
    ...plain('zero-result', ['zzqq xxyy', 'qqzzxx']),
  ];
  return {
    name: 'documentation',
    description:
      'examples/documentation: the guide, the project documents, the package READMEs, and the ' +
      'error reference (Markdown, MDX, JSON), built with the workspace CLI',
    documents: manifest.stats.documentCount,
    files,
    manifest,
    first: { q: 'search' },
    searches,
    suggestions: words.flatMap((word) =>
      Array.from({ length: word.length - 1 }, (_, i) => ({
        category: 'suggest-type-ahead',
        request: { q: word.slice(0, i + 2) },
      })),
    ),
    words,
    provenance: {
      source: 'examples/documentation (yoursearch.config.json)',
      querySetHash: sha256(JSON.stringify(searches)),
    },
  };
}

/** fixtures/project-mixed, built in a temporary copy. */
function projectMixedCorpus(): Corpus {
  const dir = mkdtempSync(join(os.tmpdir(), 'yoursearch-smoke-'));
  try {
    cpSync(join(root, 'fixtures', 'project-mixed'), dir, {
      recursive: true,
      filter: (source) => !['public', '.yoursearch'].includes(basename(source)),
    });
    run(cli, ['build'], dir);
    const { files, manifest } = readArtifacts(join(dir, 'public', 'search'));
    return {
      name: 'project-mixed',
      description: 'fixtures/project-mixed (Markdown, MDX, JSON), built with the workspace CLI',
      documents: manifest.stats.documentCount,
      files,
      manifest,
      first: { q: 'search' },
      searches: [
        ...plain('fixture-search', [
          'search',
          'install',
          'configuration',
          'cafe',
          'tide tables',
          'notes',
          'zeta',
        ]),
        { category: 'fixture-facets', request: { q: 'search', facets: true } },
        { category: 'fixture-filter', request: { q: 'search', filters: { type: ['post'] } } },
      ],
      suggestions: ['conf', 'ins', 'se', 'ti', 'caf'].map((q) => ({
        category: 'suggest-fixture',
        request: { q },
      })),
      words: ['configuration', 'install', 'search'],
      provenance: { source: 'fixtures/project-mixed', config: 'unchanged (default chunking)' },
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function buildCorpus(name: CorpusName): Corpus {
  switch (name) {
    case 'documentation':
      return documentationCorpus();
    case 'project-mixed':
      return projectMixedCorpus();
    case 'synthetic-1k':
      return syntheticCorpus(name, 1_000);
    case 'synthetic-10k':
      return syntheticCorpus(name, 10_000);
    case 'synthetic-50k':
      return syntheticCorpus(name, 50_000);
  }
}

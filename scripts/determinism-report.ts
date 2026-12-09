/**
 * Cross-platform determinism report (docs/ARCHITECTURE.md section 6.3).
 *
 *   node scripts/determinism-report.ts <out.json>
 *       Build the fixture corpora with the built @yoursearch/core and record buildIds
 *       and per-file SHA-256 hashes, plus the environment. Compare reports from
 *       several machines with scripts/compare-determinism.ts.
 *
 * It covers the core build step over the M1 corpora and, since M2, the full pipeline
 * (config, adapters, lifecycle, publication) over the fixture projects in fixtures/project-*.
 */
import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';

import { builtinAdapters } from '@yoursearch/adapters';
import { loadConfig } from '@yoursearch/config';

import {
  assembleManifest,
  buildIndex,
  serializeManifest,
  type FileRef,
  type IndexSettings,
  type SearchDocument,
} from '@yoursearch/core';
import { build, createAdapterRegistry } from '@yoursearch/indexing';

import { generateFacetCorpus, toSearchDocument } from '../fixtures/corpus-facets/generate.ts';
import { documents } from '../fixtures/corpus-dev/documents.ts';
import { DEV_CORPUS_SETTINGS } from '../fixtures/corpus-dev/settings.ts';

const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

interface CorpusFingerprint {
  readonly buildId: string;
  readonly files: Record<string, string>;
}

function fingerprint(docs: readonly SearchDocument[], settings: IndexSettings): CorpusFingerprint {
  const built = buildIndex(docs, settings);
  const files: Record<string, string> = {};
  const ref = (name: string, text: string): FileRef => {
    const hash = sha256(text);
    const path = `${name}.${hash.slice(0, 16)}.json`;
    files[path] = hash;
    return { path, bytes: Buffer.byteLength(text, 'utf8'), sha256: hash };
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
    { name: 'yoursearch', version: '0.0.0-determinism', adapters: [] },
    refs,
  );
  return { buildId: sha256(serializeManifest(unidentified)), files };
}

/** Build a fixture project with the full pipeline in a temporary copy; hash every output file. */
async function projectFingerprint(name: string): Promise<CorpusFingerprint> {
  const source = join(import.meta.dirname, '..', 'fixtures', name);
  const root = mkdtempSync(join(os.tmpdir(), `ys-determinism-${name}-`));
  try {
    cpSync(source, root, { recursive: true });
    const config = await loadConfig({ cwd: root });
    const result = await build({ config, adapters: createAdapterRegistry(builtinAdapters) });
    if (!result.ok || result.buildId === undefined) {
      throw new Error(
        `fixture ${name} failed to build: ${JSON.stringify(result.report.diagnostics)}`,
      );
    }
    const outDir = join(root, ...config.outDir.split('/'));
    const files: Record<string, string> = {};
    for (const file of readdirSync(outDir).sort())
      files[file] = sha256(readFileSync(join(outDir, file), 'utf8'));
    return { buildId: result.buildId, files };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const out = process.argv[2];
if (out === undefined) {
  console.error('usage: determinism-report.ts <out.json>');
  process.exit(2);
}
const report = {
  environment: {
    platform: process.platform,
    arch: process.arch,
    node: process.version,
    unicode: process.versions.unicode,
    release: os.release(),
  },
  corpora: {
    dev: fingerprint(documents, DEV_CORPUS_SETTINGS),
    facets: fingerprint(generateFacetCorpus().map(toSearchDocument), {
      filters: ['type', 'tags', 'source', 'language', 'metadata.category'],
      store: { metadata: ['category'] },
    }),
    projectMixed: await projectFingerprint('project-mixed'),
    projectAdversarial: await projectFingerprint('project-adversarial'),
  },
};
writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
console.log(
  `wrote ${out}: ${Object.entries(report.corpora)
    .map(([name, c]) => `${name} ${c.buildId.slice(0, 16)}`)
    .join(', ')}`,
);

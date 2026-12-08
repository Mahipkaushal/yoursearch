/**
 * Cross-platform determinism report (docs/ARCHITECTURE.md section 6.3).
 *
 *   node scripts/determinism-report.ts <out.json>
 *       Build the fixture corpora with the built @yoursearch/core and record buildIds
 *       and per-file SHA-256 hashes, plus the environment. Compare reports from
 *       several machines with scripts/compare-determinism.ts.
 *
 * In M1 this covers the core build step only; the full pipeline joins in M2.
 */
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import os from 'node:os';

import {
  assembleManifest,
  buildIndex,
  serializeManifest,
  type FileRef,
  type IndexSettings,
  type SearchDocument,
} from '@yoursearch/core';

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
  },
};
writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
console.log(
  `wrote ${out}: dev ${report.corpora.dev.buildId.slice(0, 16)}, facets ${report.corpora.facets.buildId.slice(0, 16)}`,
);

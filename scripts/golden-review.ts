/**
 * Generate the human-readable golden relevance review report.
 *
 *   pnpm build && node scripts/golden-review.ts [out.md]
 *
 * Default output: fixtures/corpus-dev/GOLDEN_REVIEW.md. The output is deterministic
 * (no timestamps) so it can be regenerated and diffed. It evaluates the same
 * expectations as packages/core/test/golden.test.ts.
 */
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  assembleManifest,
  buildIndex,
  openIndex,
  parseManifest,
  parseSerializedPartition,
  serializeManifest,
  type FileRef,
  type SearchResponse,
  type StoredDocument,
} from '@yoursearch/core';

import { documents } from '../fixtures/corpus-dev/documents.ts';
import {
  goldenQueries,
  goldenSuggestions,
  type GoldenQuery,
} from '../fixtures/corpus-dev/golden.ts';
import { DEV_CORPUS_SETTINGS } from '../fixtures/corpus-dev/settings.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = process.argv[2] ?? join(root, 'fixtures', 'corpus-dev', 'GOLDEN_REVIEW.md');
const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

const built = buildIndex(documents, DEV_CORPUS_SETTINGS);
const partition = built.partitions[0];
if (partition === undefined) throw new Error('no partition');
const ref = (name: string, text: string): FileRef => ({
  path: `${name}.json`,
  bytes: Buffer.byteLength(text),
  sha256: sha256(text),
});
const unidentified = assembleManifest(
  built.manifest,
  { name: 'yoursearch', version: '0.0.0-review', adapters: [] },
  new Map([
    [
      partition.id,
      {
        index: ref('index', partition.index),
        chunks: partition.docStoreChunks.map((c, i) => ref(`chunk-${i}`, c)),
      },
    ],
  ]),
);
const manifest = parseManifest({
  ...unidentified,
  buildId: sha256(serializeManifest(unidentified)),
});
const chunks = partition.docStoreChunks.map((c) => JSON.parse(c) as StoredDocument[]);
const index = openIndex({
  manifest,
  partitions: new Map([[partition.id, parseSerializedPartition(partition.index)]]),
  docStore: { getChunk: (_p, chunk) => Promise.resolve(chunks[chunk] ?? []) },
});

const cell = (text: string): string => text.replace(/\|/g, '\\|').replace(/\n/g, ' ');
const code = (text: string): string => `\`${text.replace(/`/g, "'")}\``;
const short = (id: string): string => id;

function failures(golden: GoldenQuery, response: SearchResponse): string[] {
  const problems: string[] = [];
  const ranked = response.results.map((r) => r.id);
  const e = golden.expect;
  if (e.total !== undefined && response.total !== e.total)
    problems.push(`total ${response.total} != ${e.total}`);
  if (e.first !== undefined && ranked[0] !== e.first)
    problems.push(`first is ${ranked[0] ?? 'none'}`);
  if (e.top !== undefined) {
    const topK = ranked.slice(0, e.top.k);
    for (const id of e.top.ids)
      if (!topK.includes(id)) problems.push(`${id} not in top ${e.top.k}`);
  }
  if (e.bestHeading !== undefined) {
    const anchor = response.results.find((r) => r.id === e.bestHeading?.id)?.bestHeading?.anchor;
    if (anchor !== e.bestHeading.anchor)
      problems.push(`heading ${anchor ?? 'none'} != ${e.bestHeading.anchor}`);
  }
  for (const [field, values] of Object.entries(golden.filters ?? {})) {
    const wanted = new Set((values ?? []).map((v) => v.toLowerCase()));
    for (const r of response.results) {
      const d = r.document;
      const actual =
        field === 'type'
          ? [d.type]
          : field === 'tags'
            ? d.tags
            : field === 'source'
              ? [d.source]
              : d.authors.map((a) => a.name);
      if (!actual.some((v) => wanted.has(v.toLowerCase())))
        problems.push(`${r.id} violates ${field}`);
    }
  }
  return problems;
}

function expected(golden: GoldenQuery): string {
  const e = golden.expect;
  const parts: string[] = [];
  if (e.total !== undefined) parts.push(`total = ${e.total}`);
  if (e.first !== undefined) parts.push(`first: ${short(e.first)}`);
  if (e.top !== undefined) parts.push(`top ${e.top.k}: ${e.top.ids.map(short).join(', ')}`);
  if (e.bestHeading !== undefined) parts.push(`heading #${e.bestHeading.anchor}`);
  return parts.join('; ');
}

function status(problems: readonly string[], limitation: string | undefined): string {
  if (limitation !== undefined)
    return problems.length > 0
      ? 'Known limitation (fails as expected)'
      : '**Known limitation now passes: promote it**';
  return problems.length === 0 ? 'Pass' : `**FAIL**: ${problems.join('; ')}`;
}

const lines: string[] = [];
const notes: string[] = [];
let pass = 0;
let fail = 0;
let limitations = 0;
for (const golden of goldenQueries) {
  const response = await index.search({
    q: golden.q,
    limit: 10,
    ...(golden.filters ? { filters: golden.filters } : {}),
  });
  const problems = failures(golden, response);
  if (golden.knownLimitation !== undefined) limitations++;
  else if (problems.length === 0) pass++;
  else fail++;
  const actual = response.results
    .slice(0, 3)
    .map((r) => (r.bestHeading?.anchor ? `${r.id} #${r.bestHeading.anchor}` : r.id));
  lines.push(
    `| ${golden.id} | ${golden.category} | ${code(golden.q)}${golden.filters ? ` ${cell(JSON.stringify(golden.filters))}` : ''} | ${cell(expected(golden))} | ${cell(actual.join(', ') || '(none)')} (total ${response.total}${response.query.relaxed ? ', relaxed to OR' : ''}) | ${status(problems, golden.knownLimitation)} |`,
  );
  const noteParts = [
    `**Rationale:** ${golden.rationale}`,
    golden.ambiguity ? `**Ambiguity:** ${golden.ambiguity}` : '',
    golden.knownLimitation ? `**Known limitation:** ${golden.knownLimitation}` : '',
    golden.revised ? `**Revised:** ${golden.revised}` : '',
  ].filter(Boolean);
  if (golden.ambiguity || golden.knownLimitation || golden.revised)
    notes.push(`- **${golden.id}** ${code(golden.q)}: ${noteParts.join(' ')}`);
}

const suggestionLines: string[] = [];
let suggestionPass = 0;
let suggestionFail = 0;
let suggestionLimitations = 0;
for (const golden of goldenSuggestions) {
  const response = await index.suggest({
    q: golden.q,
    ...(golden.filters ? { filters: golden.filters } : {}),
  });
  const texts = response.suggestions.map((s) => s.text);
  const e = golden.expect;
  const problems: string[] = [];
  if (e.exactly !== undefined && JSON.stringify(texts) !== JSON.stringify(e.exactly))
    problems.push('list differs');
  if (e.first !== undefined && texts[0] !== e.first)
    problems.push(`first is ${texts[0] ?? 'none'}`);
  if (e.top !== undefined)
    for (const t of e.top.texts)
      if (!texts.slice(0, e.top.k).includes(t)) problems.push(`${t} not in top ${e.top.k}`);
  if (golden.knownLimitation !== undefined) suggestionLimitations++;
  else if (problems.length === 0) suggestionPass++;
  else suggestionFail++;
  const exp =
    e.exactly !== undefined
      ? `exactly [${e.exactly.join(', ')}]`
      : e.first !== undefined
        ? `first: ${e.first}`
        : `top ${e.top?.k ?? 0}: ${e.top?.texts.join(', ') ?? ''}`;
  suggestionLines.push(
    `| ${golden.id} | ${code(golden.q)}${golden.filters ? ` ${cell(JSON.stringify(golden.filters))}` : ''} | ${cell(exp)} | ${cell(texts.join(', ') || '(none)')} | ${status(problems, golden.knownLimitation)} |`,
  );
  if (golden.ambiguity || golden.knownLimitation) {
    notes.push(
      `- **${golden.id}** ${code(golden.q)}: **Rationale:** ${golden.rationale}${golden.ambiguity ? ` **Ambiguity:** ${golden.ambiguity}` : ''}${golden.knownLimitation ? ` **Known limitation:** ${golden.knownLimitation}` : ''}`,
    );
  }
}

const report = `# Golden relevance review report

> **Status: PENDING HUMAN REVIEW. Not approved.** The suite was authored by the implementer; the maintainer reviews and approves it separately.
> Generated by \`node scripts/golden-review.ts\` (after \`pnpm build\`). Do not edit by hand; regenerate after changing the corpus, the queries, or ranking.

| Item | Value |
| --- | --- |
| Corpus | \`fixtures/corpus-dev/documents.ts\` (${documents.length} documents) |
| Settings | \`${JSON.stringify(DEV_CORPUS_SETTINGS)}\` plus defaults (prefix expansion from ${manifest.query.prefixMinLength} characters, fuzzy from ${manifest.query.fuzzyMinLength}) |
| Index buildId | \`${manifest.buildId}\` |
| Search queries | ${goldenQueries.length}: ${pass} pass, ${fail} fail, ${limitations} known limitations |
| Suggestion queries | ${goldenSuggestions.length}: ${suggestionPass} pass, ${suggestionFail} fail, ${suggestionLimitations} known limitations |

## How to review

For each row, check that the expected documents are the right answer for the query (column "Expected"), and that the actual ranking is acceptable even where the test passes. Rows with notes (ambiguity, known limitation, revision) are listed in the Notes section below.

## Search queries

| ID | Category | Query | Expected | Actual top 3 | Status |
| --- | --- | --- | --- | --- | --- |
${lines.join('\n')}

## Suggestions

| ID | Query | Expected | Actual suggestions | Status |
| --- | --- | --- | --- | --- |
${suggestionLines.join('\n')}

## Notes: ambiguity, known limitations, revisions

${notes.join('\n')}
`;

writeFileSync(out, report);
console.log(
  `wrote ${out}: search ${pass} pass / ${fail} fail / ${limitations} known; suggestions ${suggestionPass} pass / ${suggestionFail} fail / ${suggestionLimitations} known`,
);

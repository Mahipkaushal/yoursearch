import { inspectArtifacts, readBuildReport, type PublicationReport } from '@yoursearch/indexing';

import { loadProject, UsageError, type CliIO } from '../context.ts';
import { bytes, markdownTable, table } from '../format.ts';
import { artifactDir, QUERY_OPTIONS, type QueryFlags } from './query.ts';

export const INSPECT_OPTIONS = {
  config: QUERY_OPTIONS.config,
  'allow-code-config': QUERY_OPTIONS['allow-code-config'],
  index: QUERY_OPTIONS.index,
  publication: { type: 'boolean' },
  format: { type: 'string' },
} as const;

export interface InspectFlags extends QueryFlags {
  readonly publication?: boolean | undefined;
  readonly format?: string | undefined;
}

type Format = 'table' | 'md' | 'json';

function format(value: string | undefined): Format {
  if (value === undefined) return 'table';
  if (value === 'table' || value === 'md' || value === 'json') return value;
  throw new UsageError('--format must be table, md, or json');
}

/** `yoursearch inspect`: index statistics, or the full publication report. */
export async function runInspectCommand(flags: InspectFlags, io: CliIO): Promise<number> {
  const fmt = format(flags.format);
  if (flags.publication === true) return inspectPublication(flags, fmt, io);
  const dir = await artifactDir(flags, io);
  const info = await inspectArtifacts(dir);
  if (fmt === 'json') {
    const { manifest, ...rest } = info;
    io.stdout(
      JSON.stringify(
        { buildId: manifest.buildId, generator: manifest.generator, ...rest },
        null,
        2,
      ),
    );
    return 0;
  }
  const render = fmt === 'md' ? markdownTable : table;
  const counts = (record: Readonly<Record<string, number>>): string =>
    Object.entries(record)
      .map(([k, n]) => `${k} ${n}`)
      .join(', ');
  io.stdout(
    [
      `buildId ${info.manifest.buildId}`,
      `generator ${info.manifest.generator.name} ${info.manifest.generator.version}; adapters ${info.manifest.generator.adapters.map((a) => `${a.name} ${a.version}`).join(', ') || 'none'}`,
      `documents ${info.documentCount} (by type: ${counts(info.byType)}; by source: ${counts(info.bySource)})`,
      '',
      render(
        ['file', 'raw', 'gzip', 'brotli'],
        info.files.map((f) => [f.path, bytes(f.bytes), bytes(f.gzipBytes), bytes(f.brotliBytes)]),
      ),
      '',
      `index ${bytes(info.indexBytes.raw)} raw, ${bytes(info.indexBytes.gzip)} gzip, ${bytes(info.indexBytes.brotli)} brotli: tier ${info.tier}`,
      info.recommendation,
      '',
      'largest documents (stored bytes):',
      render(
        ['id', 'stored'],
        info.largestDocuments.map((d) => [d.id, bytes(d.storedBytes)]),
      ),
    ].join('\n'),
  );
  return 0;
}

async function inspectPublication(flags: InspectFlags, fmt: Format, io: CliIO): Promise<number> {
  const config = await loadProject(flags, io);
  const report = await readBuildReport(config.projectRoot);
  if (report?.publication === undefined) {
    io.stderr(
      'error: no publication report found. Run `yoursearch build` first (it writes .yoursearch/build-report.json).',
    );
    return 1;
  }
  if (report.status === 'failed') {
    io.stderr(
      'warning: the last build failed; this report describes what it would have published, not what is live.',
    );
  }
  if (fmt === 'json') {
    io.stdout(
      JSON.stringify(
        { buildId: report.identity?.buildId, status: report.status, ...report.publication },
        null,
        2,
      ),
    );
    return 0;
  }
  io.stdout(renderPublication(report.publication, fmt, report.identity?.buildId));
  return 0;
}

export function renderPublication(
  p: PublicationReport,
  fmt: 'table' | 'md',
  buildId?: string,
): string {
  const render = fmt === 'md' ? markdownTable : table;
  const heading = (text: string): string => (fmt === 'md' ? `## ${text}` : `${text}:`);
  const t = p.totals;
  const lines = [
    fmt === 'md' ? '# Publication report' : 'Publication report',
    `buildId ${buildId ?? 'unknown'}. Everything below can be downloaded by anyone who can reach the site.`,
    '',
    heading(`Included documents (${t.documents})`),
    render(
      ['id', 'url', 'source', 'type', 'stored bytes', 'metadata', 'indexed fields', 'truncated'],
      p.documents.map((d) => [
        d.id,
        d.url,
        d.source,
        d.type,
        String(Object.values(d.storedFields).reduce((a, b) => a + b, 0)),
        d.metadataKeys.join(' ') || '-',
        d.indexedFields.join(' '),
        d.truncation.truncated
          ? `yes (content ${d.truncation.content.original} -> ${d.truncation.content.indexed} indexed, ${d.truncation.content.stored} stored)`
          : 'no',
      ]),
    ),
    '',
    heading(`Excluded (${t.excluded})`),
    p.excluded.length === 0
      ? 'none'
      : render(
          ['source', 'location', 'reason', 'message'],
          p.excluded.map((e) => [
            e.sourceId,
            `${e.location}${e.pointer === undefined ? '' : `#${e.pointer}`}`,
            e.reason,
            e.message,
          ]),
        ),
    '',
    heading('Published bytes by stored field'),
    render(
      ['field', 'bytes'],
      Object.entries(t.publishedBytesByField).map(([f, n]) => [f, String(n)]),
    ),
    '',
    heading('Totals'),
    render(
      ['measure', 'value'],
      [
        ['document store', bytes(t.docStoreBytes)],
        ['inverted index', bytes(t.indexBytes)],
        ['all artifacts (raw)', bytes(t.artifactBytes.raw)],
        ['all artifacts (gzip)', bytes(t.artifactBytes.gzip)],
        ['all artifacts (brotli)', bytes(t.artifactBytes.brotli)],
        ['truncated documents', String(t.truncated)],
      ],
    ),
    '',
    heading('Size budgets'),
    render(
      ['budget', 'measured', 'limit', 'status'],
      p.budgets.map((b) => [b.name, bytes(b.measured), bytes(b.limit), b.status]),
    ),
  ];
  return lines.join('\n');
}

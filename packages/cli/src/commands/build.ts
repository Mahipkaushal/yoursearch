import { build, validate, type BuildResult } from '@yoursearch/indexing';

import {
  adapterRegistry,
  loadProject,
  PROJECT_OPTIONS,
  type CliIO,
  type ProjectFlags,
} from '../context.ts';
import { bytes, diagnosticLine } from '../format.ts';

export const BUILD_OPTIONS = {
  ...PROJECT_OPTIONS,
  strict: { type: 'boolean' },
  'allow-unsafe-limits': { type: 'boolean' },
  'allow-http': { type: 'boolean' },
  verbose: { type: 'boolean', short: 'v' },
} as const;

export interface BuildFlags extends ProjectFlags {
  readonly strict?: boolean | undefined;
  readonly verbose?: boolean | undefined;
}

/** `yoursearch build` and `yoursearch validate`. Exit code 0 on success, 1 on failure. */
export async function runBuildCommand(
  mode: 'build' | 'validate',
  flags: BuildFlags,
  io: CliIO,
): Promise<number> {
  const config = await loadProject(flags, io);
  const options = {
    config,
    adapters: adapterRegistry(config),
    ...(flags.strict === true ? { strict: true } : {}),
  };
  const result = mode === 'build' ? await build(options) : await validate(options);
  for (const d of result.report.diagnostics) {
    if (d.level === 'info' && flags.verbose !== true) continue;
    (d.level === 'error' ? io.stderr : io.stdout)(diagnosticLine(d));
  }
  io.stdout(summary(mode, result));
  return result.ok ? 0 : 1;
}

function summary(mode: 'build' | 'validate', result: BuildResult): string {
  const { report } = result;
  const errors = report.diagnostics.filter((d) => d.level === 'error').length;
  const warnings = report.diagnostics.filter((d) => d.level === 'warning').length;
  const lines: string[] = [];
  const publication = report.publication;
  if (!result.ok) {
    lines.push(
      `yoursearch ${mode}: failed with ${errors} error${errors === 1 ? '' : 's'}` +
        (mode === 'build' ? '; the previous output was not changed' : ''),
    );
  } else if (mode === 'validate') {
    lines.push(
      `yoursearch validate: ok, ${publication?.totals.documents ?? 0} documents would be published`,
    );
  } else {
    const verb = result.status === 'unchanged' ? 'unchanged' : 'published';
    lines.push(
      `yoursearch build: ${verb} ${publication?.totals.documents ?? 0} documents (buildId ${result.buildId?.slice(0, 16) ?? '?'})`,
    );
    if (result.files !== undefined) {
      lines.push(
        `  output     ${report.outDir} (${result.files.written.length} written, ${result.files.reused.length} unchanged, ${result.files.removed.length} removed)`,
      );
    }
  }
  if (publication !== undefined) {
    const reasons = new Map<string, number>();
    for (const e of publication.excluded) reasons.set(e.reason, (reasons.get(e.reason) ?? 0) + 1);
    const excluded = [...reasons].map(([r, n]) => `${r} ${n}`).join(', ');
    const t = publication.totals;
    lines.push(`  excluded   ${t.excluded}${excluded === '' ? '' : ` (${excluded})`}`);
    lines.push(`  truncated  ${t.truncated}`);
    lines.push(
      `  size       index ${bytes(t.indexBytes)} raw; all files ${bytes(t.artifactBytes.raw)} raw, ` +
        `${bytes(t.artifactBytes.gzip)} gzip, ${bytes(t.artifactBytes.brotli)} brotli`,
    );
    lines.push(
      `  budgets    ${publication.budgets.map((b) => `${b.name} ${b.status}`).join(', ')}`,
    );
  }
  if (warnings > 0) lines.push(`  warnings   ${warnings}`);
  if (result.reportFile !== undefined) {
    lines.push(`  report     ${result.reportFile} (yoursearch inspect --publication)`);
  }
  if (result.ok && mode === 'build') {
    lines.push('  Everything published can be downloaded by anyone who can reach the site.');
  }
  return lines.join('\n');
}

/**
 * Compare determinism reports written by scripts/determinism-report.ts on different
 * operating systems and Node.js versions. Fails unless all artifacts are identical.
 * Has no dependencies, so CI can run it without installing the workspace.
 *
 * Usage: node scripts/compare-determinism.ts <report.json>...
 */
import { readFileSync } from 'node:fs';

const paths = process.argv.slice(2);
if (paths.length === 0) {
  console.error('usage: compare-determinism.ts <report.json>...');
  process.exit(2);
}

interface Report {
  readonly environment: unknown;
  readonly corpora: unknown;
}

const reports = paths.map((path) => ({
  path,
  data: JSON.parse(readFileSync(path, 'utf8')) as Report,
}));
const reference = JSON.stringify(reports[0]?.data.corpora);
const differing = reports.filter((r) => JSON.stringify(r.data.corpora) !== reference);
for (const r of reports) {
  console.log(
    `${differing.includes(r) ? 'DIFFERS' : 'same   '} ${r.path} ${JSON.stringify(r.data.environment)}`,
  );
}
if (differing.length > 0) {
  console.error(
    `Determinism check failed: ${differing.length} of ${reports.length} reports differ.`,
  );
  process.exit(1);
}
console.log(`Determinism check passed: ${reports.length} reports are identical.`);

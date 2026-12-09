/**
 * Concurrent reader for the POSIX publication test (ARCHITECTURE section 6.6): reads the
 * manifest and every file it references in a loop until the stop file argv[3] exists (or
 * two minutes pass), then reports any invalid manifest or missing or mismatched file.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2] ?? '';
const stopFile = process.argv[3] ?? '';
const until = Date.now() + 120_000;
let iterations = 0;
const failures: string[] = [];
while (Date.now() < until && !existsSync(stopFile)) {
  iterations++;
  try {
    const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as {
      partitions: Array<{ index: Ref; docStore: { chunks: Ref[] } }>;
    };
    for (const partition of manifest.partitions) {
      for (const ref of [partition.index, ...partition.docStore.chunks]) {
        const bytes = readFileSync(join(dir, ref.path));
        if (createHash('sha256').update(bytes).digest('hex') !== ref.sha256)
          failures.push(`mismatch ${ref.path}`);
      }
    }
  } catch (error) {
    failures.push(error instanceof Error ? error.message : String(error));
  }
}
interface Ref {
  path: string;
  sha256: string;
}
process.stdout.write(
  JSON.stringify({ iterations, failures: failures.slice(0, 10), failureCount: failures.length }),
);

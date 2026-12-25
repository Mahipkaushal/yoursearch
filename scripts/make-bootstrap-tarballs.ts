/**
 * Writes the seven code-free placeholder tarballs of the first-publication bootstrap
 * (docs/reviews/M5_S3_RELEASE_READINESS_PLAN.md section 6.9, phase A):
 *
 *   node scripts/make-bootstrap-tarballs.ts <new directory>
 *
 * Each holds a package.json and a README only, at a prerelease version that no release uses.
 * This script contacts no registry and publishes nothing. Staging the tarballs needs the
 * maintainer's separate authorization (TECHNICAL_DECISIONS TD-31).
 */
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PUBLISHED } from './check-packages.ts';
import { REPOSITORY, tarballName } from './release-common.ts';

export const BOOTSTRAP_VERSION = '0.0.0-bootstrap.0';

/** Write the tarballs into `directory`, which must not exist yet. Returns their paths. */
export function makeBootstrapTarballs(directory: string): string[] {
  const out = resolve(directory);
  mkdirSync(out);
  const work = mkdtempSync(join(tmpdir(), 'ys-bootstrap-'));
  try {
    for (const { dir, name } of PUBLISHED) {
      const folder = join(work, dir);
      mkdirSync(folder);
      const manifest = {
        name,
        version: BOOTSTRAP_VERSION,
        description: 'Name reserved for YourSearch. No release has been published yet.',
        homepage: `https://github.com/${REPOSITORY}#readme`,
        bugs: { url: `https://github.com/${REPOSITORY}/issues` },
        repository: {
          type: 'git',
          url: `git+https://github.com/${REPOSITORY}.git`,
          directory: `packages/${dir}`,
        },
        license: 'MIT',
        ...(name.startsWith('@') ? { publishConfig: { access: 'public' } } : {}),
      };
      writeFileSync(join(folder, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
      writeFileSync(
        join(folder, 'README.md'),
        `# ${name}\n\nThis name is reserved for [YourSearch](https://github.com/${REPOSITORY}). The first release is pending, and this placeholder contains no code.\n`,
      );
    }
    const folders = PUBLISHED.map(({ dir }) => `"./${dir}"`).join(' ');
    execSync(`npm pack --ignore-scripts --offline --pack-destination "${out}" ${folders}`, {
      cwd: work,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } finally {
    rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  }
  return PUBLISHED.map(({ name }) => join(out, tarballName(name, BOOTSTRAP_VERSION)));
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const directory = process.argv[2];
  if (directory === undefined) throw new Error('name the directory to create');
  for (const file of makeBootstrapTarballs(directory)) {
    console.log(`${createHash('sha256').update(readFileSync(file)).digest('hex')}  ${file}`);
  }
}

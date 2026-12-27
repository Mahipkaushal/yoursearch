/**
 * DOC-1 (M4 planning review section 11.7): prepare-content.ts copies exactly the configured
 * files, unchanged, and its output depends on them only.
 */
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { plannedFiles, prepareContent, REPO_ROOT } from '../scripts/prepare-content.ts';

const dirs: string[] = [];
const tempDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'ys-doc1-'));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const filesIn = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .map((f) => f.split(sep).join('/'))
    .filter((f) => f.includes('.'))
    .sort();

describe('DOC-1 content preparation', () => {
  it('plans the user guide, the six design documents, and the seven package READMEs, never docs/reviews', () => {
    const files = plannedFiles();
    // Every page of the guide is on the site, and nothing else from its folder.
    const guide = readdirSync(join(REPO_ROOT, 'docs', 'guide')).map((name) => `docs/guide/${name}`);
    expect(guide).toHaveLength(12);
    expect(
      files
        .slice(0, 12)
        .map((f) => f.source)
        .sort(),
    ).toEqual(guide.sort());
    expect(files.slice(12).map((f) => f.source)).toEqual([
      'docs/PRODUCT_VISION.md',
      'docs/ARCHITECTURE.md',
      'docs/CONTENT_MODEL.md',
      'docs/SECURITY_AND_PERFORMANCE.md',
      'docs/TECHNICAL_DECISIONS.md',
      'docs/IMPLEMENTATION_ROADMAP.md',
      'packages/core/README.md',
      'packages/runtime-browser/README.md',
      'packages/ui/README.md',
      'packages/cli/README.md',
      'packages/config/README.md',
      'packages/indexing/README.md',
      'packages/adapters/README.md',
    ]);
    expect(files.map((f) => f.target)).toContain('guide/overview.md');
    expect(files.map((f) => f.target)).toContain('docs/security-and-performance.md');
    expect(files.map((f) => f.target)).toContain('packages/runtime-browser.md');
  });

  it('copies exactly those files, byte for byte, and records their sources', () => {
    const out = tempDir();
    const files = prepareContent(REPO_ROOT, out);
    expect(filesIn(out)).toEqual([...files.map((f) => f.target), 'sources.json'].sort());
    for (const file of files) {
      expect(readFileSync(join(out, file.target)), file.target).toEqual(
        readFileSync(join(REPO_ROOT, file.source)),
      );
    }
    expect(JSON.parse(readFileSync(join(out, 'sources.json'), 'utf8'))).toEqual(files);
  });

  it('is reproducible, and replaces the folder: stale files disappear', () => {
    const [a, b] = [tempDir(), tempDir()];
    prepareContent(REPO_ROOT, a);
    writeFileSync(join(a, 'docs', 'stale.md'), '# stale\n');
    prepareContent(REPO_ROOT, a);
    prepareContent(REPO_ROOT, b);
    expect(filesIn(a)).toEqual(filesIn(b));
    for (const file of filesIn(a)) {
      expect(readFileSync(join(a, file)), file).toEqual(readFileSync(join(b, file)));
    }
  });
});

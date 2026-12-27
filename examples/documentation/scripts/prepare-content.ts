/**
 * Copies the repository's documentation into content/generated/ (M4 planning review section
 * 9.3, M4-D18). The example's configuration can only read files inside the example (path
 * confinement), so the user guide, design documents, and package READMEs are copied in at build time,
 * byte for byte, under lowercase names:
 *
 *   docs/guide/styling.md       -> content/generated/guide/styling.md
 *   docs/ARCHITECTURE.md        -> content/generated/docs/architecture.md
 *   packages/ui/README.md       -> content/generated/packages/ui.md
 *
 * Exactly the files listed below are copied (not docs/reviews/, which holds long internal
 * planning records). content/generated/sources.json records where each copy came from, so
 * the page build can resolve relative links from the original location. The folder is
 * replaced on every run, so the output depends on the listed files only.
 *
 *   node scripts/prepare-content.ts
 */
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const exampleDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const REPO_ROOT = resolve(exampleDir, '..', '..');
export const GENERATED_DIR = join(exampleDir, 'content', 'generated');

/** The user guide (docs/guide/*.md), in the order the site lists it. */
export const GUIDE = [
  'README',
  'getting-started',
  'installation',
  'content-sources',
  'configuration',
  'cli',
  'react',
  'browser-runtime',
  'styling',
  'hosting',
  'security',
  'troubleshooting',
] as const;

/** The design documents (docs/*.md), in the order the site lists them. */
export const DOCS = [
  'PRODUCT_VISION',
  'ARCHITECTURE',
  'CONTENT_MODEL',
  'SECURITY_AND_PERFORMANCE',
  'TECHNICAL_DECISIONS',
  'IMPLEMENTATION_ROADMAP',
] as const;

/** The packages whose README is copied. */
export const PACKAGES = [
  'core',
  'runtime-browser',
  'ui',
  'cli',
  'config',
  'indexing',
  'adapters',
] as const;

/** One copied file: repository-relative source and generated-folder-relative target. */
export interface PreparedFile {
  readonly source: string;
  readonly target: string;
}

/** The files to copy, in a fixed order. */
export function plannedFiles(): PreparedFile[] {
  return [
    ...GUIDE.map((name) => ({
      source: `docs/guide/${name}.md`,
      // The README is the start page of the folder on GitHub, and an ordinary page here.
      target: `guide/${name === 'README' ? 'overview' : name}.md`,
    })),
    ...DOCS.map((name) => ({
      source: `docs/${name}.md`,
      target: `docs/${name.toLowerCase().replaceAll('_', '-')}.md`,
    })),
    ...PACKAGES.map((name) => ({
      source: `packages/${name}/README.md`,
      target: `packages/${name}.md`,
    })),
  ];
}

/** Replace `outDir` with copies of the planned files and their sources.json. */
export function prepareContent(
  repoRoot: string = REPO_ROOT,
  outDir: string = GENERATED_DIR,
): PreparedFile[] {
  const files = plannedFiles();
  rmSync(outDir, { recursive: true, force: true });
  for (const file of files) {
    const target = join(outDir, file.target);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(join(repoRoot, file.source), target);
  }
  writeFileSync(join(outDir, 'sources.json'), `${JSON.stringify(files, null, 2)}\n`);
  return files;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = prepareContent();
  console.log(`Copied ${String(files.length)} files into ${GENERATED_DIR}`);
}

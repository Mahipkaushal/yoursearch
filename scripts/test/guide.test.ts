/**
 * The user guide (docs/guide/) against the code it describes: the steps that the consumer
 * journey follows, the configuration examples, and the completeness of the references. Links
 * and anchors are checked by the page build of examples/documentation.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { configJsonSchema, DEFAULT_LIMITS, resolveConfig } from '@yoursearch/config';
import { builtinAdapters } from '@yoursearch/adapters';
import { describe, expect, it } from 'vitest';

import { guideSteps } from '../guide-steps.ts';

const guideDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'guide');
const page = (name: string): string => readFileSync(join(guideDir, `${name}.md`), 'utf8');
const pages = readdirSync(guideDir).map((file) => file.replace(/\.md$/, ''));

describe('getting started', () => {
  it('has the steps that the consumer journey follows', () => {
    const steps = guideSteps(page('getting-started'));
    expect(steps.map((step) => (step.kind === 'file' ? step.path : step.command))).toEqual([
      'npm init -y',
      'npm install react react-dom @yoursearch/ui @yoursearch/runtime-browser',
      'npm install --save-dev yoursearch vite',
      'docs/install.md',
      'docs/theming.md',
      'npx yoursearch init',
      'yoursearch.config.json',
      'npx yoursearch build',
      'npx yoursearch query "dark mode"',
      'index.html',
      'src/main.jsx',
      'npx vite',
      'npx yoursearch build',
      'npx vite build',
    ]);
  });

  it('reads commands and files, and refuses a path that leaves the folder', () => {
    const fence = '```';
    expect(
      guideSteps(
        `${fence}sh\na\n\nb\n${fence}\n\n${fence}text\nc\n${fence}\n${fence}js x/y.js\nd\n${fence}\n`,
      ),
    ).toEqual([
      { kind: 'command', command: 'a' },
      { kind: 'command', command: 'b' },
      { kind: 'file', path: 'x/y.js', content: 'd\n' },
    ]);
    for (const path of ['../x.js', '/x.js', 'a/../../x.js', 'C:/x.js']) {
      expect(() => guideSteps(`${fence}js ${path}\n${fence}\n`), path).toThrow('not a file name');
    }
  });
});

describe('configuration', () => {
  const adapters = new Map(builtinAdapters.map((adapter) => [adapter.name, adapter]));

  it('every complete example is a valid configuration, options included', () => {
    let examples = 0;
    for (const name of pages) {
      for (const step of guideSteps(page(name))) {
        if (step.kind !== 'file' || step.path !== 'yoursearch.config.json') continue;
        examples++;
        const config = resolveConfig(JSON.parse(step.content), { projectRoot: guideDir });
        for (const source of config.sources) {
          const adapter = adapters.get(source.adapter);
          expect(adapter, `${name}: ${source.adapter}`).toBeDefined();
          expect(
            () => adapter?.parseOptions(source.options),
            `${name}: ${source.id}`,
          ).not.toThrow();
        }
      }
    }
    expect(examples).toBeGreaterThanOrEqual(4);
  });

  it('the reference names every key', () => {
    const text = page('configuration');
    const missing: string[] = [];
    const visit = (schema: Record<string, unknown>, path: string): void => {
      for (const [key, value] of Object.entries(
        (schema.properties ?? {}) as Record<string, unknown>,
      )) {
        if (
          !text.includes(`\`${key}\``) &&
          !text.includes(`"${key}"`) &&
          !text.includes(`## ${key}\n`)
        ) {
          missing.push(`${path}${key}`);
        }
        visit(value as Record<string, unknown>, `${path}${key}.`);
      }
    };
    visit(configJsonSchema, '');
    expect(missing).toEqual([]);
  });

  it('states the default limits', () => {
    const text = page('configuration');
    const number = (value: number): string =>
      value % 1024 === 0
        ? value >= 1024 ** 2
          ? `${String(value / 1024 ** 2)} MiB`
          : `${String(value / 1024)} KiB`
        : value.toLocaleString('en-US');
    for (const [key, value] of Object.entries(DEFAULT_LIMITS)) {
      const row = text.split('\n').find((line) => line.startsWith(`| \`${key}\``));
      expect(row, key).toContain(
        `| ${key === 'astDepth' ? String(value) : number(Number(value))} `,
      );
    }
  });
});

describe('troubleshooting', () => {
  it('explains every error code of the browser', () => {
    const file = join(guideDir, '..', '..', 'examples/documentation/content/reference/errors.json');
    const { errors } = JSON.parse(readFileSync(file, 'utf8')) as {
      errors: ReadonlyArray<{ readonly code: string }>;
    };
    // These three are raised while an index is built, by code that calls the core itself.
    const buildOnly = ['INVALID_SETTINGS', 'INVALID_DOCUMENTS', 'CHUNK_TOO_LARGE'];
    const codes = new Set(errors.map((error) => error.code));
    for (const code of buildOnly) codes.delete(code);
    expect(codes.size).toBeGreaterThan(8);
    for (const code of codes) expect(page('troubleshooting'), code).toContain(`| \`${code}\``);
  });
});

/**
 * Tests against the built package, not the sources (M4 planning review section 11.6, B-1 to
 * B-5): the exports and published files, the import graph and content of dist/ and of its
 * bundles, the stylesheets, a consumer project type-checked against the built declarations,
 * and the size report.
 *
 * Needs `pnpm build` first (as `pnpm verify` and CI run it): tsc writes the JavaScript and
 * declarations, scripts/build-ui.ts the stylesheets and the size report. No size is gated:
 * no @yoursearch/ui budget is approved (TD-29 M4-D20).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import * as esbuild from 'esbuild';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  BUNDLE_SETTINGS,
  GZIP_LEVEL,
  importSpecifiers,
} from '../../../scripts/build-runtime-browser.ts';
import {
  bundle,
  bundleUi,
  distJsFiles,
  measureUi,
  REACT_EXTERNALS,
  scanCode,
  scanGraph,
  scanUi,
  UI_BUDGET_POLICY,
  type UiReport,
} from '../../../scripts/build-ui.ts';

const here = dirname(fileURLToPath(import.meta.url));
const pkgDir = resolve(here, '..');
const dist = join(pkgDir, 'dist');
const repoRoot = resolve(pkgDir, '..', '..');
const read = (file: string): string => readFileSync(join(dist, file), 'utf8');

beforeAll(() => {
  for (const file of ['controller/index.js', 'react/index.js', 'styles.css', 'base.css']) {
    if (!existsSync(join(dist, file))) {
      throw new Error(`packages/ui/dist/${file} is not built: run \`pnpm build\` first`);
    }
  }
});

describe('B-1 exports and published files', () => {
  const manifest = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')) as {
    exports: Record<string, unknown>;
    sideEffects: unknown;
  };
  const require = createRequire(join(pkgDir, 'package.json'));

  it('exports exactly the four subpaths and package.json, with no root export', () => {
    expect(Object.keys(manifest.exports)).toEqual([
      './controller',
      './react',
      './styles.css',
      './base.css',
      './package.json',
    ]);
    let code: unknown;
    try {
      require.resolve('@yoursearch/ui');
    } catch (error) {
      code = (error as { code?: unknown }).code;
    }
    expect(code).toBe('ERR_PACKAGE_PATH_NOT_EXPORTED');
  });

  it('resolves every export, through the package name, to a built file', () => {
    const expected: Record<string, string> = {
      '@yoursearch/ui/controller': join(dist, 'controller', 'index.js'),
      '@yoursearch/ui/react': join(dist, 'react', 'index.js'),
      '@yoursearch/ui/styles.css': join(dist, 'styles.css'),
      '@yoursearch/ui/base.css': join(dist, 'base.css'),
    };
    for (const [specifier, file] of Object.entries(expected)) {
      expect(require.resolve(specifier), specifier).toBe(file);
      expect(existsSync(file), file).toBe(true);
    }
    expect(existsSync(join(dist, 'controller', 'index.d.ts'))).toBe(true);
    expect(existsSync(join(dist, 'react', 'index.d.ts'))).toBe(true);
  });

  it('declares side effects for the stylesheets only', () => {
    expect(manifest.sideEffects).toEqual(['**/*.css']);
  });

  it('the JavaScript entries are side-effect-free: importing them changes no global', async () => {
    const before = Object.getOwnPropertyNames(globalThis).sort();
    for (const file of distJsFiles()) await import(pathToFileURL(join(dist, file)).href);
    expect(Object.getOwnPropertyNames(globalThis).sort()).toEqual(before);
  });

  it('publishes the built JavaScript, declarations, and stylesheets, never the sources (npm pack)', () => {
    const npm = spawnSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
      cwd: pkgDir,
      encoding: 'utf8',
      shell: process.platform === 'win32',
    });
    expect(npm.status, npm.stderr).toBe(0);
    const [packed] = JSON.parse(npm.stdout) as Array<{ files: Array<{ path: string }> }>;
    const files = new Set((packed?.files ?? []).map((f) => f.path));
    for (const file of [
      'package.json',
      'README.md',
      'dist/styles.css',
      'dist/base.css',
      ...distJsFiles().map((f) => `dist/${f}`),
      ...distJsFiles().map((f) => `dist/${f.replace(/\.js$/, '.d.ts')}`),
    ]) {
      expect(files, file).toContain(file);
    }
    const unwanted = [...files].filter((f) => /^(?:src|test|e2e)\//.test(f) || f.endsWith('.tsx'));
    expect(unwanted).toEqual([]);
  });
});

describe('B-2 import graph and content (section 10.4)', () => {
  it('the tsc output imports only relative modules and React, and the controller no React', () => {
    const externals: readonly string[] = REACT_EXTERNALS;
    const problems: string[] = [];
    const seen = new Set<string>();
    for (const file of distJsFiles()) {
      for (const specifier of importSpecifiers(read(file))) {
        seen.add(specifier);
        const relative = specifier.startsWith('./') || specifier.startsWith('../');
        const allowed = file.startsWith('react/') && externals.includes(specifier);
        // Covers @yoursearch/core and @yoursearch/runtime-browser: their type-only imports
        // are erased, and any value import would be a bare specifier here.
        if (!relative && !allowed) problems.push(`${file}: ${specifier}`);
        if (file.startsWith('controller/') && specifier.includes('/react/')) {
          problems.push(`${file}: ${specifier}`);
        }
      }
    }
    expect(problems).toEqual([]);
    // The check saw real imports: React's, and the controller from the bindings.
    expect(seen).toContain('react');
    expect(seen).toContain('react/jsx-runtime');
    expect(seen).toContain('../controller/index.js');
  });

  it('the bundles and the tsc output have no finding', async () => {
    expect(scanUi(await bundleUi())).toEqual([]);
  });

  it('the graph check finds React and a workspace package bundled into the controller', async () => {
    const mixed = await bundle({
      stdin: {
        contents: [
          `export * from ${JSON.stringify(join(dist, 'controller', 'index.js').replaceAll('\\', '/'))};`,
          "export { FORMAT_VERSION } from '@yoursearch/core';",
          "export { useState } from 'react';",
        ].join('\n'),
        resolveDir: pkgDir,
        sourcefile: 'mixed.js',
      },
      outdir: join(dist, 'measure'),
      external: ['react'],
    });
    const problems = scanGraph('mixed', mixed, ['controller', 'mixed.js'], []).map(
      (f) => f.problem,
    );
    expect(problems).toContain('imports react');
    expect(problems.some((p) => p.startsWith('bundles packages/core/'))).toBe(true);
  });

  it('the scan finds each forbidden construct', () => {
    const samples: Record<string, string> = {
      'eval(': 'eval("1")',
      'new Function': 'const f = new Function;',
      'Function(': 'Function("return 1")()',
      'node: specifier': 'import("node:fs")',
      dangerouslySetInnerHTML: '({dangerouslySetInnerHTML:{__html:x}})',
      'HTML-string DOM API': 'element.innerHTML = x',
    };
    for (const [problem, code] of Object.entries(samples)) {
      expect(scanCode('sample.js', code), problem).toEqual([{ file: 'sample.js', problem }]);
    }
    expect(scanCode('sample.js', 'element.textContent = x')).toEqual([]);
  });
});

/** The top-level statements and block preludes of a stylesheet, comments removed. */
function topLevel(css: string): string[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const preludes: string[] = [];
  let depth = 0;
  let current = '';
  for (const char of text) {
    if (char === '{') {
      if (depth === 0) preludes.push(current.trim());
      depth++;
      current = '';
    } else if (char === '}') {
      depth--;
      current = '';
    } else if (char === ';' && depth === 0) {
      preludes.push(`${current.trim()};`);
      current = '';
    } else if (depth === 0) {
      current += char;
    }
  }
  expect(depth, 'balanced braces').toBe(0);
  expect(current.trim(), 'nothing after the last rule').toBe('');
  return preludes;
}

const LAYER = /^@layer yoursearch\.(?:base|theme)(?:, yoursearch\.(?:base|theme))*;?$/;

describe('B-3 stylesheets', () => {
  const base = readFileSync(join(pkgDir, 'src', 'styles', 'base.css'), 'utf8');
  const theme = readFileSync(join(pkgDir, 'src', 'styles', 'theme.css'), 'utf8');

  it('base.css is the source; styles.css is base.css followed by theme.css', () => {
    expect(read('base.css')).toBe(base);
    expect(read('styles.css')).toBe(`${base}\n${theme}`);
  });

  it('contain only @layer yoursearch.* rules at the top level', () => {
    expect(topLevel(read('base.css'))).toEqual([
      '@layer yoursearch.base, yoursearch.theme;',
      '@layer yoursearch.base',
    ]);
    expect(topLevel(read('styles.css'))).toEqual([
      '@layer yoursearch.base, yoursearch.theme;',
      '@layer yoursearch.base',
      '@layer yoursearch.base, yoursearch.theme;',
      '@layer yoursearch.theme',
    ]);
    for (const prelude of topLevel(read('styles.css'))) expect(prelude).toMatch(LAYER);
  });

  it('load nothing and never use !important (an unlayered page rule must win)', () => {
    for (const file of ['styles.css', 'base.css']) {
      const css = read(file).replace(/\/\*[\s\S]*?\*\//g, '');
      expect(css, file).not.toMatch(/@import|url\(|!important/i);
    }
  });

  it('the structure check finds an unlayered rule and an @import', () => {
    const preludes = topLevel(
      '@import url("https://example.com/x.css");\n.x { color: red; }\n@layer yoursearch.base { }',
    );
    expect(preludes.filter((p) => !LAYER.test(p))).toEqual([
      '@import url("https://example.com/x.css");',
      '.x',
    ]);
  });

  it('parse without warnings', async () => {
    for (const file of ['styles.css', 'base.css']) {
      const result = await esbuild.transform(read(file), { loader: 'css', logLevel: 'silent' });
      expect(result.warnings, file).toEqual([]);
    }
  });
});

describe('B-4 a consumer type-checks against the built declarations', () => {
  const tsc = join(repoRoot, 'node_modules', 'typescript', 'bin', 'tsc');
  for (const config of ['tsconfig.json', 'tsconfig.nodenext.json']) {
    it(`with ${config} (exactOptionalPropertyTypes, no skipLibCheck)`, () => {
      const run = spawnSync(
        process.execPath,
        [tsc, '-p', join(here, 'consumer', config), '--listFiles'],
        {
          encoding: 'utf8',
        },
      );
      expect(run.status, run.stdout + run.stderr).toBe(0);
      // The package's own files come from dist/, never from src/.
      const own = run.stdout.split(/\r?\n/).filter((line) => line.includes('/packages/ui/'));
      expect(own.some((line) => line.endsWith('/packages/ui/dist/react/index.d.ts'))).toBe(true);
      expect(own.filter((line) => line.includes('/packages/ui/src/'))).toEqual([]);
    });
  }
});

describe('B-5 size report (M4-D20: measured, no budget)', () => {
  const report = JSON.parse(read('bundle-size-report.json')) as UiReport;

  it('is written with the M3 settings and records that no budget exists', () => {
    expect(report.settings).toEqual({ ...BUNDLE_SETTINGS, gzipLevel: GZIP_LEVEL });
    expect(report.budgets).toBeNull();
    expect(report.budgetPolicy).toBe(UI_BUDGET_POLICY);
    expect(UI_BUDGET_POLICY).toMatch(/No @yoursearch\/ui budget is approved/);
    expect(report.groups.map((g) => g.name)).toEqual([
      'ui/controller (bundled)',
      'ui/react (bundled, React external)',
      'first load: ui/react + runtime initial (React external)',
      'first load: runtime fallback (lazy, information)',
      'styles.css',
      'base.css',
    ]);
    for (const group of report.groups) {
      expect(group.gzip, group.name).toBeGreaterThan(0);
      expect(group.gzip, group.name).toBeLessThan(group.raw);
    }
  });

  it('matches a fresh measurement: the bundles are deterministic', async () => {
    const styles = { base: read('base.css'), styles: read('styles.css') };
    const [first, second] = [
      measureUi(await bundleUi(), styles),
      measureUi(await bundleUi(), styles),
    ];
    expect(second.groups).toEqual(first.groups);
    expect(first.groups).toEqual(report.groups);
  });

  it('ui/react includes the controller and no React', async () => {
    const bundles = await bundleUi();
    const inputs = Object.keys(bundles.react.meta.inputs);
    expect(inputs.some((input) => input.includes('dist/controller/'))).toBe(true);
    expect(inputs.filter((input) => input.includes('node_modules'))).toEqual([]);
  });
});

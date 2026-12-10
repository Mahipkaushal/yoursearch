/**
 * The `@yoursearch/core/errors` subpath export (S7 review decision 1, 2026-12-11) and the
 * import boundary it gives the client entry: the client's initial load carries core's error
 * class only, never the search implementation or MiniSearch (M3-D9).
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { YourSearchError as RootYourSearchError } from '@yoursearch/core';
import { YourSearchError } from '@yoursearch/core/errors';
import * as esbuild from 'esbuild';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  BUNDLE_SETTINGS,
  bundleRuntimeBrowser,
  classifyClient,
  type Built,
} from '../../../scripts/build-runtime-browser.ts';
import { toCallerError } from '../src/errors.ts';

const here = dirname(fileURLToPath(import.meta.url));
const coreDir = resolve(here, '..', '..', 'core');
const require = createRequire(import.meta.url);

/** Metafile inputs, as forward-slash paths. */
const inputsOf = (meta: esbuild.Metafile, outputs: readonly string[]): string[] =>
  outputs
    .flatMap((o) => Object.keys(meta.outputs[o]?.inputs ?? {}))
    .map((i) => i.replaceAll('\\', '/'));

describe('@yoursearch/core/errors subpath export', () => {
  it('is declared in core package.json with types and code from dist', () => {
    const manifest = JSON.parse(readFileSync(join(coreDir, 'package.json'), 'utf8')) as {
      exports: Record<string, unknown>;
    };
    expect(manifest.exports['./errors']).toEqual({
      types: './dist/errors.d.ts',
      default: './dist/errors.js',
    });
    expect(require.resolve('@yoursearch/core/errors').replaceAll('\\', '/')).toMatch(
      /packages\/core\/dist\/errors\.js$/,
    );
  });

  it('exports the same YourSearchError class as the package root', () => {
    expect(YourSearchError).toBe(RootYourSearchError);
    const error = new YourSearchError('QUERY_INVALID', 'q is too long');
    expect(error).toBeInstanceOf(RootYourSearchError);
  });

  it('keeps the error behaviour: name, code, prefixed message, and cause', () => {
    const cause = new Error('inner');
    const error = new YourSearchError('INDEX_FORMAT_UNSUPPORTED', 'format 9', { cause });
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('YourSearchError');
    expect(error.code).toBe('INDEX_FORMAT_UNSUPPORTED');
    expect(error.message).toBe('INDEX_FORMAT_UNSUPPORTED: format 9');
    expect(error.cause).toBe(cause);
  });

  it('is what the runtime re-creates core errors as', () => {
    const recreated = toCallerError(new RootYourSearchError('ANALYZER_MISMATCH', 'v2'));
    expect(recreated).toBeInstanceOf(YourSearchError);
    expect(recreated.message).toBe('ANALYZER_MISMATCH: v2');
  });

  it('has no imports: core errors.ts and its build stand alone', () => {
    const importOrReexport = /^\s*(import|export)\s[^;]*\bfrom\s/m;
    expect(readFileSync(join(coreDir, 'src', 'errors.ts'), 'utf8')).not.toMatch(importOrReexport);
    expect(readFileSync(join(coreDir, 'dist', 'errors.js'), 'utf8')).not.toMatch(
      /\bimport\b|\bfrom\s*["']/,
    );
  });

  it('bundles to core errors.js alone, without MiniSearch or the search engine', async () => {
    const result = await esbuild.build({
      ...BUNDLE_SETTINGS,
      stdin: {
        contents: "export { YourSearchError } from '@yoursearch/core/errors';",
        resolveDir: here,
        loader: 'ts',
      },
      write: false,
      metafile: true,
      logLevel: 'silent',
    });
    const inputs = Object.keys(result.metafile.inputs).map((i) => i.replaceAll('\\', '/'));
    expect(inputs.filter((i) => i !== '<stdin>')).toEqual([
      expect.stringMatching(/core\/dist\/errors\.js$/),
    ]);
  });
});

describe('client entry boundary (built standalone client)', () => {
  let outDir: string;
  let built: Built;

  beforeAll(async () => {
    outDir = mkdtempSync(join(tmpdir(), 'ys-boundary-'));
    built = await bundleRuntimeBrowser(outDir);
  });

  afterAll(() => {
    rmSync(outDir, { recursive: true, force: true });
  });

  it('loads no core module but errors.js, and no MiniSearch, initially', () => {
    const { initial } = classifyClient(built.client);
    const inputs = inputsOf(built.client, initial);
    expect(inputs.some((i) => i.includes('runtime-browser/src/client.ts'))).toBe(true);
    expect(inputs.filter((i) => i.includes('minisearch'))).toEqual([]);
    expect(inputs.filter((i) => i.includes('/core/'))).toEqual([
      expect.stringMatching(/core\/dist\/errors\.js$/),
    ]);
    expect(inputs.filter((i) => i.includes('runtime-browser/src/host/'))).toEqual([]);
  });

  it('keeps core, MiniSearch, and the host in the dynamically loaded fallback', () => {
    const { fallback } = classifyClient(built.client);
    const inputs = inputsOf(built.client, fallback);
    expect(inputs.some((i) => i.includes('minisearch'))).toBe(true);
    expect(inputs.some((i) => i.endsWith('core/dist/search-index.js'))).toBe(true);
    expect(inputs.some((i) => i.includes('runtime-browser/src/host/host.ts'))).toBe(true);
    expect(inputs.some((i) => i.includes('runtime-browser/src/executor/local-executor.ts'))).toBe(
      true,
    );
  });
});

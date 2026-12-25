import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { VERSION as ADAPTERS_VERSION } from '@yoursearch/adapters';
import { describe, expect, it } from 'vitest';

import { versionModules } from '../../../scripts/generate-versions.ts';
import { VERSION } from '../src/index.ts';
import { REPO_ROOT } from './helpers.ts';

/** The seven published packages (TD-31). */
const PUBLISHED = ['cli', 'core', 'config', 'adapters', 'indexing', 'runtime-browser', 'ui'];

const version = (pkg: string): string =>
  (
    JSON.parse(readFileSync(join(REPO_ROOT, 'packages', pkg, 'package.json'), 'utf8')) as {
      version: string;
    }
  ).version;

describe('versions recorded in manifests', () => {
  it('match the package.json versions (they are part of buildId)', () => {
    expect(VERSION).toBe(version('indexing'));
    expect(ADAPTERS_VERSION).toBe(version('adapters'));
  });

  it('move in lockstep across the seven published packages (TD-19)', () => {
    expect(new Set(PUBLISHED.map(version))).toEqual(new Set([VERSION]));
  });

  it('come from modules generated from the manifests (scripts/generate-versions.ts)', () => {
    const modules = versionModules();
    expect(modules).toHaveLength(3);
    for (const { file, source } of modules) expect(readFileSync(file, 'utf8')).toBe(source);
  });
});

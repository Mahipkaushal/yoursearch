import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { VERSION as ADAPTERS_VERSION } from '@yoursearch/adapters';
import { describe, expect, it } from 'vitest';

import { VERSION } from '../src/index.ts';
import { REPO_ROOT } from './helpers.ts';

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
    // Packages move in lockstep before 1.0 (TD-19).
    expect(version('cli')).toBe(VERSION);
  });
});

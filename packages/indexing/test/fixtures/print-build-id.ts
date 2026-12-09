/**
 * Child process for the determinism tests: validates the project at argv[2] in memory and
 * prints its buildId, so tests can vary TZ, LANG, and LC_ALL per process.
 */
import { builtinAdapters } from '@yoursearch/adapters';
import { loadConfig } from '@yoursearch/config';

import { createAdapterRegistry, validate } from '../../src/index.ts';

const root = process.argv[2];
if (root === undefined) throw new Error('usage: print-build-id.ts <project root>');
const result = await validate({
  config: await loadConfig({ cwd: root }),
  adapters: createAdapterRegistry(builtinAdapters),
});
process.stdout.write(`${result.buildId ?? 'failed'}\n`);

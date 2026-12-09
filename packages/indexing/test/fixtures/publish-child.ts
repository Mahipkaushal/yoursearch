/**
 * Child process for the kill test (ARCHITECTURE section 6.6): builds the project at argv[2],
 * prints MOVED after the first artifact is moved into outDir, then hangs until killed.
 */
import { builtinAdapters } from '@yoursearch/adapters';
import { loadConfig } from '@yoursearch/config';

import { runBuild } from '../../src/build.ts';
import { createAdapterRegistry } from '../../src/index.ts';

const root = process.argv[2];
if (root === undefined) throw new Error('usage: publish-child.ts <project root>');
await runBuild(
  { config: await loadConfig({ cwd: root }), adapters: createAdapterRegistry(builtinAdapters) },
  'build',
  {
    afterMove: async () => {
      process.stdout.write('MOVED\n');
      await new Promise(() => undefined);
    },
  },
);

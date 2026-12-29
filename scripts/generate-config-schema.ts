/**
 * Write the config JSON Schema from the Zod schema in @yoursearch/config, for editor
 * autocompletion (`"$schema"` in yoursearch.config.json), to two committed files:
 *
 * - packages/config/schema/yoursearch.config.schema.json (export `@yoursearch/config/schema.json`);
 * - packages/cli/schema/yoursearch.config.schema.json, the copy shipped in the `yoursearch`
 *   package, which `yoursearch init` points to (TECHNICAL_DECISIONS TD-31, B-17).
 *
 * Tests fail when the first file drifts from the schema or the copy differs from it.
 *
 * Usage: pnpm build && node scripts/generate-config-schema.ts (then Prettier; see
 * `pnpm config-schema`)
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { configJsonSchema } from '@yoursearch/config';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const text = `${JSON.stringify(configJsonSchema, null, 2)}\n`;
for (const target of [
  join(root, 'packages/config/schema/yoursearch.config.schema.json'),
  join(root, 'packages/cli/schema/yoursearch.config.schema.json'),
]) {
  writeFileSync(target, text);
  console.log(`wrote ${target}`);
}

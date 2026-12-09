/**
 * Write packages/config/schema/yoursearch.config.schema.json from the Zod schema in
 * @yoursearch/config, for editor autocompletion (`"$schema"` in yoursearch.config.json).
 * A test fails when the committed file drifts from the schema.
 *
 * Usage: pnpm build && node scripts/generate-config-schema.ts
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { configJsonSchema } from '@yoursearch/config';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const target = join(root, 'packages/config/schema/yoursearch.config.schema.json');
writeFileSync(target, `${JSON.stringify(configJsonSchema, null, 2)}\n`);
console.log(`wrote ${target}`);

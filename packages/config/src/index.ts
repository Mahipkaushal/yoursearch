// @yoursearch/config public API.
import { z } from 'zod';

import { configSchema } from './schema.ts';

export { ConfigError } from './errors.ts';
export type { ConfigErrorCode, ConfigIssue, ConfigWarning } from './errors.ts';
export { DEFAULT_BUDGETS, DEFAULT_LIMITS, HARD_CEILINGS } from './limits.ts';
export type { BuildBudgets, ResolvedLimits } from './limits.ts';
export { CODE_CONFIG_FILES, JSON_CONFIG_FILE, loadConfig } from './load.ts';
export type { ConfigFileInfo, LoadConfigOptions, LoadedConfig } from './load.ts';
export { isWithin, normalizeProjectPath } from './paths.ts';
export { defineConfig, resolveConfig } from './resolve.ts';
export type { ResolveContext, ResolvedConfig, ResolvedSource, UserConfig } from './resolve.ts';
export type { ConfigInput } from './schema.ts';

/**
 * JSON Schema (draft 2020-12) of `yoursearch.config.json`, generated from the same Zod
 * schema that validates it. Also published as `@yoursearch/config/schema.json`.
 */
export const configJsonSchema: Record<string, unknown> = z.toJSONSchema(configSchema, {
  io: 'input',
  target: 'draft-2020-12',
});

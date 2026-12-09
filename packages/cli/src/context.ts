import { builtinAdapters } from '@yoursearch/adapters';
import { loadConfig, type LoadedConfig } from '@yoursearch/config';
import { createAdapterRegistry, type AdapterRegistry } from '@yoursearch/indexing';

export interface CliIO {
  readonly cwd: string;
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
}

/** A command-line usage problem: printed with a hint, exit code 2. */
export class UsageError extends Error {}

export interface ProjectFlags {
  readonly config?: string | undefined;
  readonly 'allow-code-config'?: boolean | undefined;
  readonly 'allow-unsafe-limits'?: boolean | undefined;
  readonly 'allow-http'?: boolean | undefined;
}

/** Options shared by every command that reads the project configuration. */
export const PROJECT_OPTIONS = {
  config: { type: 'string', short: 'c' },
  'allow-code-config': { type: 'boolean' },
} as const;

/**
 * Load the project configuration. A code configuration runs only with
 * `--allow-code-config`, and a warning is printed before it executes.
 */
export async function loadProject(flags: ProjectFlags, io: CliIO): Promise<LoadedConfig> {
  return loadConfig({
    cwd: io.cwd,
    ...(flags.config === undefined ? {} : { file: flags.config }),
    allowCodeConfig: flags['allow-code-config'] === true,
    allowUnsafeLimits: flags['allow-unsafe-limits'] === true,
    allowHttp: flags['allow-http'] === true,
    beforeExecute: (file) => {
      io.stderr(
        `warning: executing the code configuration ${file} (--allow-code-config). ` +
          'It runs with the full permissions of this process and is not sandboxed. ' +
          'Only load configurations you trust.',
      );
    },
  });
}

/** Built-in adapters plus the custom adapters registered by a code configuration. */
export function adapterRegistry(config: LoadedConfig): AdapterRegistry {
  const builtin = new Set(builtinAdapters.map((a) => a.name));
  const clash = config.adapters.find((a) => builtin.has(a.name));
  if (clash !== undefined) {
    throw new UsageError(
      `the custom adapter ${JSON.stringify(clash.name)} has the name of a built-in adapter`,
    );
  }
  return createAdapterRegistry([...builtinAdapters, ...config.adapters]);
}

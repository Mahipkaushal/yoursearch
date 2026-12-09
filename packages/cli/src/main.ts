import { parseArgs, type ParseArgsConfig } from 'node:util';

import { ConfigError } from '@yoursearch/config';
import { YourSearchError } from '@yoursearch/core';
import { ArtifactError, VERSION } from '@yoursearch/indexing';

import { BUILD_OPTIONS, runBuildCommand } from './commands/build.ts';
import { INIT_OPTIONS, runInitCommand } from './commands/init.ts';
import { INSPECT_OPTIONS, runInspectCommand } from './commands/inspect.ts';
import { QUERY_OPTIONS, runQueryCommand } from './commands/query.ts';
import { UsageError, type CliIO } from './context.ts';

const HELP = `yoursearch ${VERSION}: static search for your content

Usage: yoursearch <command> [options]

Commands:
  init                       Write a starter yoursearch.config.json
      --format json|ts       Configuration format (default json)
      --force                Overwrite an existing configuration
  build                      Build and publish the static index
      --strict               Treat warnings as errors (for CI)
      --allow-unsafe-limits  Allow limits above their hard ceilings
      --allow-http           Confirm site.allowHttp (accepted by --strict)
      -v, --verbose          Also print info diagnostics
  validate                   Check configuration and content; write nothing
                             (accepts the build options)
  query "<text>"             Search the built index
      --explain              Show ranking factors, field matches, heading candidates
      --json                 Print the raw SearchResponse
      --limit <n>, --offset <n>
      --filter field=value   Repeatable; OR within a field, AND across fields
      --index <dir>          Artifact directory (default: the configured outDir)
  inspect                    Index statistics and sizes
      --publication          Show what the last build published (build report)
      --format table|md|json
      --index <dir>          Artifact directory (default: the configured outDir)

Configuration options (all commands except init):
  -c, --config <file>        Configuration file (default: yoursearch.config.json)
      --allow-code-config    Allow a .ts/.mts/.mjs/.js configuration. It is executed with
                             the full permissions of this process; only use trusted files.

  -h, --help                 Show this help
      --version              Print the version
`;

type Options = NonNullable<ParseArgsConfig['options']>;

const HELP_OPTION = { help: { type: 'boolean', short: 'h' } } as const;

function parse<const T extends Options>(args: readonly string[], options: T, positionals: number) {
  const parsed = parseArgs({
    args: [...args],
    options: { ...options, ...HELP_OPTION },
    allowPositionals: true,
    strict: true,
  });
  if (parsed.positionals.length > positionals) {
    throw new UsageError(`unexpected argument ${JSON.stringify(parsed.positionals[positionals])}`);
  }
  return parsed;
}

/** Run the CLI. Returns the exit code: 0 success, 1 failure, 2 usage or configuration error. */
export async function main(argv: readonly string[], io: CliIO): Promise<number> {
  const [command, ...rest] = argv;
  try {
    if (command === undefined || command === '-h' || command === '--help' || command === 'help') {
      io.stdout(HELP);
      return 0;
    }
    if (command === '--version' || command === '-V') {
      io.stdout(VERSION);
      return 0;
    }
    switch (command) {
      case 'init': {
        const { values } = parse(rest, INIT_OPTIONS, 0);
        if (values.help === true) return help(io);
        return await runInitCommand(values, io);
      }
      case 'build':
      case 'validate': {
        const { values } = parse(rest, BUILD_OPTIONS, 0);
        if (values.help === true) return help(io);
        return await runBuildCommand(command, values, io);
      }
      case 'query': {
        const { values, positionals } = parse(rest, QUERY_OPTIONS, 1);
        if (values.help === true) return help(io);
        const q = positionals[0];
        if (q === undefined)
          throw new UsageError('query needs the search text, e.g. yoursearch query "install"');
        return await runQueryCommand(q, values, io);
      }
      case 'inspect': {
        const { values } = parse(rest, INSPECT_OPTIONS, 0);
        if (values.help === true) return help(io);
        return await runInspectCommand(values, io);
      }
      default:
        throw new UsageError(`unknown command ${JSON.stringify(command)}`);
    }
  } catch (error) {
    return report(error, io);
  }
}

function help(io: CliIO): number {
  io.stdout(HELP);
  return 0;
}

function report(error: unknown, io: CliIO): number {
  if (error instanceof UsageError) {
    io.stderr(`error: ${error.message}\nRun \`yoursearch --help\` for usage.`);
    return 2;
  }
  if (error instanceof ConfigError) {
    io.stderr(`error: ${error.message}`);
    return 2;
  }
  if (error instanceof ArtifactError) {
    io.stderr(`error: ${error.message}`);
    return 1;
  }
  if (error instanceof YourSearchError) {
    io.stderr(`error: ${error.message}`);
    return error.code === 'QUERY_INVALID' ? 2 : 1;
  }
  const code = (error as { code?: unknown } | null)?.code;
  if (
    code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION' ||
    code === 'ERR_PARSE_ARGS_INVALID_OPTION_VALUE' ||
    code === 'ERR_PARSE_ARGS_UNEXPECTED_POSITIONAL'
  ) {
    io.stderr(`error: ${(error as Error).message}\nRun \`yoursearch --help\` for usage.`);
    return 2;
  }
  throw error;
}

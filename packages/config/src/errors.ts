export type ConfigErrorCode =
  /** No configuration file was found. */
  | 'CONFIG_NOT_FOUND'
  /** More than one configuration file was found; pass one explicitly. */
  | 'CONFIG_AMBIGUOUS'
  /** The file could not be read or parsed. */
  | 'CONFIG_UNREADABLE'
  /** The configuration does not match the schema. */
  | 'CONFIG_INVALID'
  /** A code configuration was found but code execution was not explicitly allowed. */
  | 'CONFIG_CODE_NOT_ALLOWED'
  /** A configured path escapes the project root or points somewhere forbidden. */
  | 'CONFIG_PATH_INVALID';

export interface ConfigIssue {
  /** Dotted path into the configuration, e.g. `sources[0].id`. Empty for the root. */
  readonly path: string;
  readonly message: string;
}

/** Configuration error with an actionable message and the individual schema issues. */
export class ConfigError extends Error {
  override readonly name = 'ConfigError';
  readonly code: ConfigErrorCode;
  readonly issues: readonly ConfigIssue[];

  constructor(
    code: ConfigErrorCode,
    message: string,
    issues: readonly ConfigIssue[] = [],
    options?: { cause?: unknown },
  ) {
    const details = issues.map((i) => `\n  - ${i.path === '' ? '(root)' : i.path}: ${i.message}`);
    super(`${code}: ${message}${details.join('')}`, options);
    this.code = code;
    this.issues = issues;
  }
}

/** A non-fatal configuration finding, reported as a build diagnostic. */
export interface ConfigWarning {
  readonly code: string;
  readonly message: string;
  /** `'info'` when the risky setting was also confirmed by a CLI flag. */
  readonly level: 'warning' | 'info';
}

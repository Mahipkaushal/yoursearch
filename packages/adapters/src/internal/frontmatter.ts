import { parseDocument } from 'yaml';

export type FrontmatterResult =
  | { readonly ok: true; readonly data: Readonly<Record<string, unknown>> }
  | { readonly ok: false; readonly code: string; readonly message: string; readonly line?: number };

const encoder = new TextEncoder();

/**
 * Parse YAML frontmatter with strict limits (SECURITY_AND_PERFORMANCE section 2.4): a byte
 * cap, a bounded alias count (no "billion laughs"), the YAML 1.2 core schema only, no
 * custom tags, and unique keys. The result must be a mapping.
 */
export function parseFrontmatter(
  source: string,
  limits: { readonly frontmatterBytes: number; readonly yamlAliasCount: number },
): FrontmatterResult {
  if (encoder.encode(source).length > limits.frontmatterBytes) {
    return {
      ok: false,
      code: 'FRONTMATTER_TOO_LARGE',
      message: `frontmatter is larger than ${limits.frontmatterBytes} bytes`,
    };
  }
  const doc = parseDocument(source, {
    schema: 'core',
    customTags: [],
    uniqueKeys: true,
    strict: true,
    prettyErrors: false,
  });
  const problem = doc.errors[0] ?? doc.warnings[0];
  if (problem !== undefined) {
    return {
      ok: false,
      code: 'FRONTMATTER_INVALID',
      message: `invalid frontmatter: ${problem.message.split('\n')[0] ?? ''}`,
      ...(problem.linePos?.[0] === undefined ? {} : { line: problem.linePos[0].line + 1 }),
    };
  }
  let data: unknown;
  try {
    data = doc.toJS({ maxAliasCount: limits.yamlAliasCount });
  } catch (error) {
    return {
      ok: false,
      code: 'FRONTMATTER_INVALID',
      message: `invalid frontmatter: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
  if (data === null || data === undefined) return { ok: true, data: {} };
  if (typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, code: 'FRONTMATTER_INVALID', message: 'frontmatter must be a mapping' };
  }
  return { ok: true, data: data as Record<string, unknown> };
}

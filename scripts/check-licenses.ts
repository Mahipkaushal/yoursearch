/**
 * Licence check for the production dependencies of the seven published packages (M5 S2;
 * TECHNICAL_DECISIONS TD-31 licence allowlist; PRODUCT_VISION section 10). Run:
 * `pnpm check-licenses`.
 *
 * Every production dependency (transitively, as `pnpm licenses list --prod` reports it) must
 * have a licence expression that the allowlist satisfies:
 *
 * - a single identifier on the allowlist (compared case-insensitively, as SPDX does);
 * - `A OR B`: at least one alternative allowed (the consumer may choose it);
 * - `A AND B`: every part allowed;
 * - anything else fails: an unknown or missing licence, `UNLICENSED`, `SEE LICENSE IN ...`, a
 *   custom text, an `or later` identifier (`+`), a `WITH` exception, or a malformed
 *   expression. A failing package passes only as a reviewed exception, recorded in
 *   TECHNICAL_DECISIONS and listed in REVIEWED_EXCEPTIONS by name and version.
 *
 * Development-only dependencies are out of scope: nothing from them is published (their
 * reviewed licences are recorded in TD-29).
 */
import { execSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** TD-31: MIT, ISC, BSD-2-Clause, BSD-3-Clause, Apache-2.0. */
export const ALLOWED_LICENSES = ['MIT', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0'];

/** Reviewed exceptions, `name@version` -> where the review is recorded. None today. */
export const REVIEWED_EXCEPTIONS: Readonly<Record<string, string>> = {};

/** The seven published packages (TD-31). */
export const PUBLISHED_PACKAGES = [
  'yoursearch',
  '@yoursearch/core',
  '@yoursearch/config',
  '@yoursearch/adapters',
  '@yoursearch/indexing',
  '@yoursearch/runtime-browser',
  '@yoursearch/ui',
];

export interface LicenseVerdict {
  readonly allowed: boolean;
  readonly reason?: string;
}

const allowedSet = new Set(ALLOWED_LICENSES.map((l) => l.toLowerCase()));

/** Whether `expression` (an SPDX licence expression) is satisfied by the allowlist. */
export function evaluateLicense(expression: string | undefined): LicenseVerdict {
  const text = (expression ?? '').trim();
  if (text === '') return { allowed: false, reason: 'no licence' };
  const tokens = text.match(/\(|\)|[^\s()]+/g) ?? [];
  let position = 0;
  const fail = (reason: string): never => {
    throw new Error(reason);
  };
  const peek = (): string | undefined => tokens[position];
  // expression := and ("OR" and)*; and := atom ("AND" atom)*; atom := "(" expression ")" | id
  const parseAtom = (): boolean => {
    const token = tokens[position++];
    if (token === undefined) return fail('incomplete expression');
    if (token === '(') {
      const value = parseOr();
      if (tokens[position++] !== ')') fail('unbalanced parentheses');
      return value;
    }
    if (token === ')' || /^(?:AND|OR|WITH)$/i.test(token)) return fail(`unexpected "${token}"`);
    if (peek()?.toUpperCase() === 'WITH')
      fail(`licence exception "${token} WITH ..." needs review`);
    if (token.endsWith('+')) fail(`"${token}" (or later) needs review`);
    return allowedSet.has(token.toLowerCase());
  };
  const parseAnd = (): boolean => {
    let value = parseAtom();
    while (peek()?.toUpperCase() === 'AND') {
      position++;
      const right = parseAtom();
      value = value && right;
    }
    return value;
  };
  function parseOr(): boolean {
    let value = parseAnd();
    while (peek()?.toUpperCase() === 'OR') {
      position++;
      const right = parseAnd();
      value = value || right;
    }
    return value;
  }
  try {
    const value = parseOr();
    if (position !== tokens.length) fail(`unexpected "${tokens[position] ?? ''}"`);
    return value
      ? { allowed: true }
      : { allowed: false, reason: `"${text}" is not on the allowlist` };
  } catch (error) {
    return { allowed: false, reason: (error as Error).message };
  }
}

/** One dependency as `pnpm licenses list --json` reports it. */
export interface LicensedPackage {
  readonly name: string;
  readonly versions: readonly string[];
  readonly license?: string;
}

/** Problems for every package whose licence fails, unless it is a reviewed exception. */
export function licenseProblems(
  report: Readonly<Record<string, readonly LicensedPackage[]>>,
  exceptions: Readonly<Record<string, string>> = REVIEWED_EXCEPTIONS,
): string[] {
  const problems: string[] = [];
  for (const [group, packages] of Object.entries(report)) {
    for (const pkg of packages) {
      const verdict = evaluateLicense(pkg.license ?? group);
      if (verdict.allowed) continue;
      for (const version of pkg.versions) {
        if (exceptions[`${pkg.name}@${version}`] !== undefined) continue;
        problems.push(`${pkg.name}@${version}: ${verdict.reason ?? 'not allowed'}`);
      }
    }
  }
  return problems.sort();
}

function main(): void {
  const args = ['licenses', 'list', '--prod', '--json'];
  for (const name of PUBLISHED_PACKAGES) args.push('--filter', name);
  // One fixed command line (every argument is a constant above), run through the shell so the
  // pnpm shim resolves on every platform.
  const output = execSync(`pnpm ${args.join(' ')}`, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const report = JSON.parse(output) as Record<string, LicensedPackage[]>;
  const counts = Object.entries(report)
    .map(([license, packages]) => `${license} ${String(packages.length)}`)
    .join(', ');
  const total = Object.values(report).reduce((sum, packages) => sum + packages.length, 0);
  const problems = licenseProblems(report);
  if (problems.length > 0) {
    console.error(
      `check-licenses: ${String(problems.length)} production dependency licence(s) need review:`,
    );
    for (const problem of problems) console.error(`  ${problem}`);
    process.exit(1);
  }
  console.log(`check-licenses: ${String(total)} production dependencies, all allowed (${counts})`);
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}

import { describe, expect, it } from 'vitest';

import { ALLOWED_LICENSES, evaluateLicense, licenseProblems } from '../check-licenses.ts';

describe('check-licenses: licence expressions', () => {
  it('allows exactly the TD-31 allowlist, case-insensitively', () => {
    expect(ALLOWED_LICENSES).toEqual(['MIT', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0']);
    for (const license of [...ALLOWED_LICENSES, 'mit', 'apache-2.0']) {
      expect(evaluateLicense(license), license).toEqual({ allowed: true });
    }
  });

  it('allows OR when one alternative is allowed, and AND only when every part is', () => {
    expect(evaluateLicense('(MIT OR GPL-3.0-only)').allowed).toBe(true);
    expect(evaluateLicense('MPL-2.0 OR Apache-2.0').allowed).toBe(true);
    expect(evaluateLicense('MIT AND ISC').allowed).toBe(true);
    expect(evaluateLicense('(MIT AND BSD-3-Clause) OR GPL-2.0-only').allowed).toBe(true);
    expect(evaluateLicense('MIT AND GPL-3.0-only').allowed).toBe(false);
    expect(evaluateLicense('(MIT AND CC-BY-4.0) OR MPL-2.0').allowed).toBe(false);
  });

  it('rejects unknown, missing, custom, and unapproved licences', () => {
    for (const license of [
      undefined,
      '',
      'Unknown',
      'UNLICENSED',
      'SEE LICENSE IN LICENSE.txt',
      'Custom: https://example.com/terms',
      'MPL-2.0',
      'GPL-3.0-only',
      'CC-BY-4.0',
      'BlueOak-1.0.0',
      '0BSD',
      'Python-2.0',
    ]) {
      expect(evaluateLicense(license).allowed, String(license)).toBe(false);
    }
  });

  it('rejects "or later" identifiers, WITH exceptions, and malformed expressions', () => {
    expect(evaluateLicense('Apache-2.0+')).toEqual({
      allowed: false,
      reason: '"Apache-2.0+" (or later) needs review',
    });
    expect(evaluateLicense('Apache-2.0 WITH LLVM-exception').allowed).toBe(false);
    for (const malformed of ['(MIT', 'MIT)', 'MIT OR', 'AND MIT', 'MIT ISC', '()']) {
      expect(evaluateLicense(malformed).allowed, malformed).toBe(false);
    }
  });
});

describe('check-licenses: report evaluation', () => {
  const report = {
    MIT: [{ name: 'a', versions: ['1.0.0'], license: 'MIT' }],
    'GPL-3.0-only': [{ name: 'b', versions: ['2.0.0', '2.1.0'], license: 'GPL-3.0-only' }],
    Unknown: [{ name: 'c', versions: ['0.1.0'] }],
  };

  it('lists every version that fails, the licence group standing in for a missing field', () => {
    expect(licenseProblems(report, {})).toEqual([
      'b@2.0.0: "GPL-3.0-only" is not on the allowlist',
      'b@2.1.0: "GPL-3.0-only" is not on the allowlist',
      'c@0.1.0: "Unknown" is not on the allowlist',
    ]);
  });

  it('accepts a reviewed exception for that exact version only', () => {
    expect(licenseProblems(report, { 'b@2.0.0': 'TD-xx', 'c@0.1.0': 'TD-yy' })).toEqual([
      'b@2.1.0: "GPL-3.0-only" is not on the allowlist',
    ]);
  });
});

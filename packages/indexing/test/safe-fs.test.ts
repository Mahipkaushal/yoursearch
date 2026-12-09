import { existsSync, mkdirSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { compileGlob, normalizePattern } from '../src/io/glob.ts';
import { createSafeFileSystem } from '../src/io/safe-fs.ts';
import { cleanup, tempDir, writeFiles } from './helpers.ts';

afterEach(cleanup);

describe('glob patterns', () => {
  it.each([
    ['docs/**/*.md', 'docs/a.md', true],
    ['docs/**/*.md', 'docs/x/y/a.md', true],
    ['docs/**/*.md', 'docs/a.mdx', false],
    ['docs/*.md', 'docs/x/a.md', false],
    ['**/*.{md,mdx}', 'a/b.mdx', true],
    ['data/p?.json', 'data/p1.json', true],
    ['data/[a-c].json', 'data/b.json', true],
    ['data/[!a-c].json', 'data/d.json', true],
    ['data/[!a-c].json', 'data/a.json', false],
    ['Docs/*.md', 'docs/a.md', false],
    ['docs/**', 'docs/a/b/c.txt', true],
  ])('%s matches %s: %s', (pattern, path, expected) => {
    expect(compileGlob(pattern).regex.test(path)).toBe(expected);
  });

  it('normalizes backslashes, ./ and confined .. in the static prefix', () => {
    expect(normalizePattern('.\\content\\docs\\**\\*.md')).toBe('content/docs/**/*.md');
    expect(normalizePattern('content/../docs/*.md')).toBe('docs/*.md');
    expect(compileGlob('./content/**/x.md').base).toBe('content');
  });

  it.each([
    ['/etc/*.md', /relative/],
    ['C:/docs/*.md', /relative/],
    ['../outside/*.md', /escapes/],
    ['docs/../../x/*.md', /escapes/],
    ['**/../x.md', /after a wildcard/],
    ['docs/a**.md', /whole path segment/],
    ['docs/[ab.md', /unclosed/],
    ['', /empty/],
  ])('rejects %j', (pattern, message) => {
    expect(() => compileGlob(pattern)).toThrow(message);
  });
});

describe('SafeFileSystem', () => {
  function project(): string {
    const root = realpathSync(tempDir());
    writeFiles(root, {
      'docs/b.md': 'b',
      'docs/a.md': 'a',
      'docs/sub/c.md': 'c',
      'docs/.hidden.md': 'hidden',
      'docs/.git/x.md': 'git',
      'docs/node_modules/pkg/readme.md': 'dep',
      'public/search/out.md': 'output',
      '.yoursearch/staging/x.md': 'staging',
      'other/z.md': 'z',
    });
    return root;
  }

  it('lists matching files sorted, excluding dotfiles, node_modules, and excluded dirs', async () => {
    const root = project();
    const fs = createSafeFileSystem({ root, excluded: ['public/search', '.yoursearch'] });
    expect(await fs.glob(['**/*.md'])).toEqual([
      'docs/a.md',
      'docs/b.md',
      'docs/sub/c.md',
      'other/z.md',
    ]);
    expect(await fs.glob(['docs/**/*.md'], { ignore: ['docs/sub/**'] })).toEqual([
      'docs/a.md',
      'docs/b.md',
    ]);
    expect(await fs.glob(['public/**/*.md'])).toEqual([]);
    expect(await fs.glob(['.yoursearch/**/*.md'])).toEqual([]);
  });

  it('reads files with a byte cap and rejects paths outside the root or into excluded places', async () => {
    const root = project();
    const fs = createSafeFileSystem({ root, excluded: ['public/search'] });
    expect(new TextDecoder().decode(await fs.readFile('docs/a.md', { maxBytes: 10 }))).toBe('a');
    expect(await fs.stat('docs/a.md')).toEqual({ size: 1 });
    await expect(fs.readFile('docs/a.md', { maxBytes: 0 })).rejects.toMatchObject({
      code: 'FILE_TOO_LARGE',
    });
    await expect(fs.readFile('../etc/passwd', { maxBytes: 10 })).rejects.toMatchObject({
      code: 'PATH_INVALID',
    });
    await expect(fs.readFile('docs/.hidden.md', { maxBytes: 10 })).rejects.toMatchObject({
      code: 'PATH_INVALID',
    });
    await expect(fs.readFile('public/search/out.md', { maxBytes: 10 })).rejects.toMatchObject({
      code: 'PATH_INVALID',
    });
    await expect(fs.readFile('docs', { maxBytes: 10 })).rejects.toMatchObject({
      code: 'NOT_A_FILE',
    });
  });

  it('does not follow symbolic links that leave the project root', async (ctx) => {
    const root = project();
    const outside = realpathSync(tempDir());
    writeFileSync(join(outside, 'secret.md'), 'secret');
    try {
      symlinkSync(outside, join(root, 'docs', 'linked'), 'junction');
    } catch {
      ctx.skip();
    }
    const warnings: string[] = [];
    const fs = createSafeFileSystem({
      root,
      excluded: [],
      onWarning: (code, path) => warnings.push(`${code} ${path}`),
    });
    expect(await fs.glob(['docs/**/*.md'])).not.toContain('docs/linked/secret.md');
    expect(warnings).toEqual(['SYMLINK_OUTSIDE_ROOT docs/linked']);
    await expect(fs.readFile('docs/linked/secret.md', { maxBytes: 100 })).rejects.toMatchObject({
      code: 'PATH_OUTSIDE_ROOT',
    });
  });

  it('follows symbolic links inside the root and survives directory cycles', async (ctx) => {
    const root = project();
    try {
      symlinkSync(join(root, 'other'), join(root, 'docs', 'alias'), 'junction');
      symlinkSync(join(root, 'docs'), join(root, 'docs', 'sub', 'loop'), 'junction');
    } catch {
      ctx.skip();
    }
    const fs = createSafeFileSystem({ root, excluded: [] });
    const files = await fs.glob(['docs/**/*.md']);
    expect(files).toContain('docs/alias/z.md');
    expect(files.filter((f) => f.endsWith('/a.md'))).toEqual(['docs/a.md']);
  });

  // macOS temporary directories live under /var, a symbolic link to /private/var.
  it('confines correctly when the root itself is reached through a symbolic link', async (ctx) => {
    const real = project();
    const alias = join(realpathSync(tempDir()), 'alias');
    try {
      symlinkSync(real, alias, 'junction');
    } catch {
      ctx.skip();
    }
    const fs = createSafeFileSystem({ root: alias, excluded: ['public/search', '.yoursearch'] });
    expect(await fs.glob(['docs/**/*.md'])).toEqual(['docs/a.md', 'docs/b.md', 'docs/sub/c.md']);
    expect(new TextDecoder().decode(await fs.readFile('docs/a.md', { maxBytes: 10 }))).toBe('a');
    await expect(fs.readFile('../x.md', { maxBytes: 10 })).rejects.toMatchObject({
      code: 'PATH_INVALID',
    });
  });

  // GitHub's Windows runners use the 8.3 short name C:\Users\RUNNER~1 in TEMP; the JS
  // realpathSync keeps it while the native realpath expands it.
  it.runIf(process.platform === 'win32')(
    'confines correctly when the root is a Windows 8.3 short path',
    async (ctx) => {
      const real = realpathSync(tempDir('ys-indexing-long-directory-name-'));
      writeFiles(real, { 'docs/a.md': 'a' });
      const { execFileSync } = await import('node:child_process');
      const short = execFileSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          '(New-Object -ComObject Scripting.FileSystemObject).GetFolder($env:YS_DIR).ShortPath',
        ],
        { encoding: 'utf8', env: { ...process.env, YS_DIR: real } },
      ).trim();
      // 8.3 name generation can be disabled per volume.
      if (short === '' || short.toLowerCase() === real.toLowerCase()) ctx.skip();
      const fs = createSafeFileSystem({ root: short, excluded: [] });
      expect(await fs.glob(['docs/*.md'])).toEqual(['docs/a.md']);
      expect(new TextDecoder().decode(await fs.readFile('docs/a.md', { maxBytes: 10 }))).toBe('a');
    },
  );

  it('fails on names that differ only by Unicode normalization', async (ctx) => {
    const root = realpathSync(tempDir());
    mkdirSync(join(root, 'docs'));
    writeFileSync(join(root, 'docs', 'caf\u00e9.md'), 'nfc');
    writeFileSync(join(root, 'docs', 'cafe\u0301.md'), 'nfd');
    // Normalization-insensitive file systems (APFS) store one name for both.
    if (
      !existsSync(join(root, 'docs', 'caf\u00e9.md')) ||
      !existsSync(join(root, 'docs', 'cafe\u0301.md'))
    )
      ctx.skip();
    const { readdirSync } = await import('node:fs');
    if (readdirSync(join(root, 'docs')).length < 2) ctx.skip();
    const fs = createSafeFileSystem({ root, excluded: [] });
    await expect(fs.glob(['docs/*.md'])).rejects.toMatchObject({ code: 'PATH_COLLISION' });
  });

  it('fails on names that differ only by case, where the file system allows both', async (ctx) => {
    const root = realpathSync(tempDir());
    mkdirSync(join(root, 'docs'));
    writeFileSync(join(root, 'docs', 'Guide.md'), 'upper');
    writeFileSync(join(root, 'docs', 'guide.md'), 'lower');
    const { readdirSync } = await import('node:fs');
    if (readdirSync(join(root, 'docs')).length < 2) ctx.skip(); // case-insensitive file system
    const fs = createSafeFileSystem({ root, excluded: [] });
    await expect(fs.glob(['docs/*.md'])).rejects.toMatchObject({ code: 'PATH_COLLISION' });
  });

  it('returns NFC paths for NFD file names', async () => {
    const root = realpathSync(tempDir());
    writeFiles(root, { 'docs/cafe\u0301.md': 'x' });
    const fs = createSafeFileSystem({ root, excluded: [] });
    const [path] = await fs.glob(['docs/*.md']);
    expect(path).toBe('docs/caf\u00e9.md');
    expect(new TextDecoder().decode(await fs.readFile(path as string, { maxBytes: 10 }))).toBe('x');
  });
});

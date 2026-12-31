import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

import { describe, expect, it } from 'vitest';

import { PUBLISHED_DIRS } from '../build-publish.ts';
import {
  closure,
  contentProblems,
  expectedFiles,
  keepTarballs,
  recordedTarballs,
} from '../check-packages.ts';
import {
  manifestProblems,
  PUBLISHED,
  readTarball,
  type PublishedPackage,
} from '../package-manifest.ts';
import { digestTarballs, parseReleaseDigests, tarballName } from '../release-common.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const must = <T>(value: T | undefined): T => {
  if (value === undefined) throw new Error('missing');
  return value;
};
const pkg = (dir: string): PublishedPackage => must(PUBLISHED.find((p) => p.dir === dir));
const pkgDir = (dir: string): string => join(root, 'packages', dir);

describe('check-packages: the published package list', () => {
  it('names the seven packages, as the publishing build and tsconfig.build.json do', () => {
    expect(PUBLISHED.map((p) => p.dir).sort()).toEqual([...PUBLISHED_DIRS].sort());
    const references = (
      JSON.parse(readFileSync(join(root, 'tsconfig.build.json'), 'utf8')) as {
        references: Array<{ path: string }>;
      }
    ).references.map((r) => r.path.split('/')[1]);
    expect(references.sort()).toEqual([...PUBLISHED_DIRS].sort());
    for (const p of PUBLISHED) {
      const manifest = JSON.parse(readFileSync(join(pkgDir(p.dir), 'package.json'), 'utf8')) as {
        name: string;
      };
      expect(manifest.name).toBe(p.name);
    }
  });
});

describe('check-packages: expected files come from the sources', () => {
  it('lists JavaScript and declarations per source module, and no declarations for the CLI', () => {
    const core = expectedFiles(pkg('core'), pkgDir('core'));
    expect(core).toContain('dist/index.js');
    expect(core).toContain('dist/index.d.ts');
    expect(core).toContain('LICENSE');
    expect([...core].some((f) => f.endsWith('.map') || f.includes('tsbuildinfo'))).toBe(false);
    const cli = expectedFiles(pkg('cli'), pkgDir('cli'));
    expect(cli).toContain('dist/bin.js');
    expect([...cli].filter((f) => f.endsWith('.d.ts'))).toEqual([]);
    expect(cli).toContain('schema/yoursearch.config.schema.json');
  });

  it('leaves out sources tsc does not compile and adds the bundles and stylesheets', () => {
    const runtime = expectedFiles(pkg('runtime-browser'), pkgDir('runtime-browser'));
    expect(runtime).toContain('dist/worker.js');
    expect(runtime).not.toContain('dist/worker.d.ts');
    expect(runtime).toContain('THIRD_PARTY_NOTICES.md');
    expect(runtime).not.toContain('dist/bundle-size-report.json');
    const ui = expectedFiles(pkg('ui'), pkgDir('ui'));
    expect(ui).toContain('dist/react/index.js');
    expect(ui).toContain('dist/styles.css');
    expect([...ui].some((f) => f.endsWith('.tsx'))).toBe(false);
  });
});

/** A tarball's entries as the publishing build produces them for `core`. */
function coreEntries(): Map<string, Buffer> {
  const entries = new Map<string, Buffer>();
  for (const file of expectedFiles(pkg('core'), pkgDir('core'))) {
    entries.set(file, Buffer.from(file === 'LICENSE' ? 'licence' : 'export {};\n'));
  }
  return entries;
}
const reference = {
  license: Buffer.from('licence'),
  schema: Buffer.from('{}'),
  banner: '/*! MiniSearch */\n',
};

describe('check-packages: contents', () => {
  it('accepts exactly the expected files', () => {
    const expected = expectedFiles(pkg('core'), pkgDir('core'));
    expect(contentProblems(pkg('core'), expected, coreEntries(), reference)).toEqual([]);
  });

  it('rejects stale modules, maps, build info, size reports, and development content', () => {
    const expected = expectedFiles(pkg('core'), pkgDir('core'));
    for (const extra of [
      'dist/removed-module.js',
      'dist/index.js.map',
      'dist/index.d.ts.map',
      'dist/.tsbuildinfo',
      'dist/bundle-size-report.json',
      'src/index.ts',
      'test/build.test.ts',
    ]) {
      const entries = coreEntries().set(extra, Buffer.from(''));
      expect(contentProblems(pkg('core'), expected, entries, reference), extra).toEqual([
        `@yoursearch/core: unexpected file ${extra}`,
      ]);
    }
  });

  it('rejects missing files, sourceMappingURL comments, and a different LICENSE', () => {
    const expected = expectedFiles(pkg('core'), pkgDir('core'));
    const entries = coreEntries();
    entries.delete('README.md');
    entries.set('dist/index.js', Buffer.from('export {};\n//# sourceMappingURL=index.js.map\n'));
    entries.set('LICENSE', Buffer.from('other'));
    expect(contentProblems(pkg('core'), expected, entries, reference)).toEqual([
      '@yoursearch/core: missing file README.md',
      '@yoursearch/core: dist/index.js has a sourceMappingURL comment',
      '@yoursearch/core: LICENSE differs from the root LICENSE',
    ]);
  });

  it('requires the MiniSearch notice on the runtime bundles that contain the engine only', () => {
    const runtime = pkg('runtime-browser');
    const expected = expectedFiles(runtime, pkgDir('runtime-browser'));
    const entries = new Map<string, Buffer>();
    for (const file of expected)
      entries.set(file, Buffer.from(file === 'LICENSE' ? 'licence' : ''));
    entries.set('THIRD_PARTY_NOTICES.md', Buffer.from('notices'));
    entries.set('dist/standalone/local-executor-ABC123.js', Buffer.from(`${reference.banner}x`));
    entries.set('dist/standalone/worker.js', Buffer.from(`${reference.banner}x`));
    entries.set('dist/worker.js', Buffer.from('x'));
    const problems = contentProblems(runtime, expected, entries, {
      ...reference,
      notices: Buffer.from('notices'),
    });
    expect(problems).toEqual([
      '@yoursearch/runtime-browser: dist/worker.js does not start with the MiniSearch notice',
    ]);
  });
});

describe('check-packages: packed manifests', () => {
  const good = {
    name: '@yoursearch/ui',
    version: '0.1.0',
    license: 'MIT',
    homepage: 'https://github.com/Mahipkaushal/yoursearch/tree/main/packages/ui#readme',
    bugs: { url: 'https://github.com/Mahipkaushal/yoursearch/issues' },
    repository: {
      type: 'git',
      url: 'git+https://github.com/Mahipkaushal/yoursearch.git',
      directory: 'packages/ui',
    },
    publishConfig: { access: 'public' },
    exports: { './controller': { types: './dist/c.d.ts', default: './dist/c.js' } },
    dependencies: { '@yoursearch/core': '0.1.0' },
    peerDependencies: { '@yoursearch/runtime-browser': '^0.1.0', react: '^18.3 || ^19' },
    peerDependenciesMeta: { react: { optional: true } },
  };
  const files = new Set(['dist/c.d.ts', 'dist/c.js']);

  it('accepts a publishable manifest', () => {
    expect(manifestProblems(pkg('ui'), good, '0.1.0', files)).toEqual([]);
  });

  it('rejects private, workspace or catalog specifiers, loose internal versions, and missing targets', () => {
    const { publishConfig: _dropped, ...withoutPublishConfig } = good;
    const bad = {
      ...withoutPublishConfig,
      private: true,
      repository: { ...good.repository, directory: 'packages/core' },
      exports: { './react': './dist/react.js' },
      dependencies: { '@yoursearch/core': '^0.1.0', zod: 'catalog:' },
      peerDependencies: { '@yoursearch/runtime-browser': 'workspace:^', react: '^19' },
    };
    expect(manifestProblems(pkg('ui'), bad, '0.1.0', files)).toEqual([
      '@yoursearch/ui: "private" is set',
      `@yoursearch/ui: repository is ${JSON.stringify(bad.repository)}`,
      '@yoursearch/ui: publishConfig.access is not "public"',
      '@yoursearch/ui: dependencies.zod is "catalog:"',
      '@yoursearch/ui: peerDependencies.@yoursearch/runtime-browser is "workspace:^"',
      '@yoursearch/ui: dependency @yoursearch/core is "^0.1.0", not exactly 0.1.0',
      '@yoursearch/ui: peer @yoursearch/runtime-browser is "workspace:^", not ^0.1.0',
      '@yoursearch/ui: react peer changed',
      '@yoursearch/ui: target ./dist/react.js is not in the tarball',
    ]);
  });

  it('rejects any one field that is not as it must be', () => {
    const problem = (dir: string, change: object): string =>
      manifestProblems(pkg(dir), { ...good, ...change }, '0.1.0', files).join('\n');
    const cases: Array<[object, RegExp]> = [
      [{ name: '@yoursearch/core' }, /name is @yoursearch\/core$/],
      [{ license: 'ISC' }, /license is ISC$/],
      [{ repository: { ...good.repository, type: 'svn' } }, /repository is /],
      [{ repository: { ...good.repository, url: 'git+https://example.com/x.git' } }, /repository/],
      [{ homepage: 'https://example.com' }, /homepage is https:\/\/example\.com$/],
      [{ bugs: {} }, /bugs\.url missing$/],
      [{ engines: { node: '>=20' } }, /engines\.node is >=20$/],
      [{ peerDependenciesMeta: {} }, /react peer is not optional$/],
      [
        { peerDependencies: { ...good.peerDependencies, 'react-dom': '^19' } },
        /unexpected react-dom peer$/,
      ],
    ];
    for (const [change, message] of cases) {
      const found = problem('ui', change);
      expect(found).toMatch(message);
      expect(found.split('\n')).toHaveLength(1);
    }
    // The CLI has no scope, so it is public without saying so, and it needs a Node.js version.
    const cli = problem('cli', { name: 'yoursearch' });
    expect(cli).toMatch(/unexpected publishConfig/);
    expect(cli).toMatch(/engines\.node is undefined/);
  });

  it('rejects a version outside the lockstep', () => {
    expect(manifestProblems(pkg('ui'), { ...good, version: '0.1.1' }, '0.1.0', files)).toEqual([
      '@yoursearch/ui: version 0.1.1 is not the lockstep 0.1.0',
    ]);
  });
});

describe('check-packages: tarballs and closures', () => {
  /** A one-file ustar archive with a pax `path` record, gzipped. */
  function tarball(path: string, body: string): Buffer {
    const header = (name: string, size: number, type: string): Buffer => {
      const block = Buffer.alloc(512);
      block.write(name.slice(0, 100), 0);
      block.write(`${size.toString(8).padStart(11, '0')}\0`, 124);
      block.write(type, 156);
      block.write('ustar\0', 257);
      return block;
    };
    const pad = (data: Buffer): Buffer =>
      Buffer.concat([data, Buffer.alloc((512 - (data.length % 512)) % 512)]);
    const record = `path=${path}\n`;
    const pax = Buffer.from(`${String(record.length + 3)} ${record}`);
    return gzipSync(
      Buffer.concat([
        header('PaxHeader', pax.length, 'x'),
        pad(pax),
        header('package/short-name', body.length, '0'),
        pad(Buffer.from(body)),
        Buffer.alloc(1024),
      ]),
    );
  }

  it('reads entries, long pax paths included, without the package/ prefix', () => {
    const long = `package/dist/${'nested/'.repeat(20)}module.js`;
    const entries = readTarball(tarball(long, 'export {};'));
    expect([...entries.keys()]).toEqual([long.replace('package/', '')]);
    expect(entries.get(long.replace('package/', ''))?.toString()).toBe('export {};');
  });

  it('rejects a damaged archive, and always comes to an end', () => {
    const entry = (size: string, body = ''): Buffer => {
      const block = Buffer.alloc(512);
      block.write('package/a.js', 0);
      block.write(size, 124);
      block.write('0', 156);
      return gzipSync(Buffer.concat([block, Buffer.from(body)]));
    };
    const block = 'x'.repeat(512);
    for (const size of ['00000000003', '3', '     3 ', '000000003 \0']) {
      expect(readTarball(entry(size, block)).get('a.js')?.toString(), size).toBe('xxx');
    }
    // The first one led back to the same entry, again and again.
    for (const size of ['-1001', '-1', '', '8', '0x10', '1e1', '1 1', '\u0080\0\0\u0001']) {
      expect(() => readTarball(entry(size, block)), size).toThrow(/without a valid size/);
    }
    expect(() => readTarball(entry('1001', block))).toThrow(/ends within an entry/);
    expect(() => readTarball(entry('77777777777', block))).toThrow(/ends within an entry/);
    expect(() => readTarball(entry('3', 'xxx'))).toThrow(/ends within an entry/);
    // 65 MiB of zeros are a few kilobytes on the way.
    const bomb = gzipSync(Buffer.alloc(65 * 1024 * 1024));
    expect(bomb.length).toBeLessThan(100_000);
    expect(() => readTarball(bomb)).toThrow(/larger than/);
  });

  it('installs each package with its internal dependencies and peers only', () => {
    const manifests = new Map([
      ['@yoursearch/core', {}],
      ['@yoursearch/runtime-browser', { dependencies: { '@yoursearch/core': '0.1.0' } }],
      [
        '@yoursearch/ui',
        {
          dependencies: { '@yoursearch/core': '0.1.0' },
          peerDependencies: { '@yoursearch/runtime-browser': '^0.1.0', react: '^19' },
        },
      ],
    ]);
    expect(closure('@yoursearch/ui', manifests)).toEqual([
      '@yoursearch/core',
      '@yoursearch/runtime-browser',
      '@yoursearch/ui',
    ]);
    expect(closure('@yoursearch/core', manifests)).toEqual(['@yoursearch/core']);
  });
});

describe('check-packages: kept tarballs', () => {
  const withTarballs = (check: (kept: string) => void): void => {
    const work = mkdtempSync(join(tmpdir(), 'ys-kept-'));
    const recorded = process.env.RELEASE_DIGESTS;
    delete process.env.RELEASE_DIGESTS;
    try {
      const packed = join(work, 'packed');
      mkdirSync(packed);
      for (const { name } of PUBLISHED) {
        writeFileSync(join(packed, tarballName(name, '0.1.0')), `bytes of ${name}`);
      }
      const kept = join(work, 'kept');
      keepTarballs(packed, kept, '0.1.0');
      check(kept);
    } finally {
      if (recorded === undefined) delete process.env.RELEASE_DIGESTS;
      else process.env.RELEASE_DIGESTS = recorded;
      rmSync(work, { recursive: true, force: true });
    }
  };
  const core = tarballName('@yoursearch/core', '0.1.0');

  it('writes seven tarballs with their SHA-256 and SHA-512 digests', () => {
    withTarballs((kept) => {
      const files = readdirSync(kept);
      expect(files.filter((file) => file.endsWith('.tgz'))).toHaveLength(7);
      const digest = (algorithm: string, encoding: 'hex' | 'base64'): string =>
        createHash(algorithm).update('bytes of @yoursearch/core').digest(encoding);
      expect(readFileSync(join(kept, 'SHA256SUMS'), 'utf8').split('\n')[0]).toBe(
        `${digest('sha256', 'hex')}  ${core}`,
      );
      const { packages } = parseReleaseDigests(readFileSync(join(kept, 'integrity.json'), 'utf8'));
      expect(packages[0]).toEqual({
        name: '@yoursearch/core',
        file: core,
        sha256: digest('sha256', 'hex'),
        integrity: `sha512-${digest('sha512', 'base64')}`,
      });
      expect(() => keepTarballs(kept, kept, '0.1.0')).toThrow(/not empty/);
    });
  });

  it('accepts them again, and rejects a changed, missing, or extra tarball', () => {
    withTarballs((kept) => {
      expect(recordedTarballs(kept, '0.1.0').get('@yoursearch/core')).toBe(join(kept, core));
      expect(() => recordedTarballs(kept, '0.1.1')).toThrow(/the sources 0\.1\.1/);
      writeFileSync(join(kept, 'extra-1.0.0.tgz'), '');
      expect(() => recordedTarballs(kept, '0.1.0')).toThrow(/unexpected tarball extra/);
      rmSync(join(kept, 'extra-1.0.0.tgz'));
      writeFileSync(join(kept, core), 'tampered');
      expect(() => recordedTarballs(kept, '0.1.0')).toThrow(/differs from its recorded digest/);
      rmSync(join(kept, core));
      expect(() => recordedTarballs(kept, '0.1.0')).toThrow(/missing tarball/);
    });
  });

  it('trusts the digests of the job output over the ones in the artifact', () => {
    withTarballs((kept) => {
      process.env.RELEASE_DIGESTS = readFileSync(join(kept, 'integrity.json'), 'utf8');
      // Replace a tarball together with every digest that travels with it.
      writeFileSync(join(kept, core), 'tampered');
      writeFileSync(join(kept, 'integrity.json'), JSON.stringify(digestTarballs(kept, '0.1.0')));
      expect(() => recordedTarballs(kept, '0.1.0')).toThrow(/differs from its recorded digest/);
      delete process.env.RELEASE_DIGESTS;
      expect(recordedTarballs(kept, '0.1.0').size).toBe(7);
    });
  });
});

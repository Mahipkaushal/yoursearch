/** Release tarballs for tests: small, but with manifests that check-packages accepts. */
import { gzipSync } from 'node:zlib';

import { PUBLISHED } from '../../package-manifest.ts';

/** A gzipped tar archive with the given files under `package/`. */
export function tarball(files: Record<string, string>): Buffer {
  const blocks = Object.entries(files).flatMap(([name, text]) => {
    const body = Buffer.from(text);
    const header = Buffer.alloc(512);
    header.write(`package/${name}`, 0);
    header.write(body.length.toString(8).padStart(11, '0'), 124);
    header.write('0', 156);
    return [header, body, Buffer.alloc((512 - (body.length % 512)) % 512)];
  });
  return gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]));
}

/** A manifest that check-packages accepts, for the package at `index`. */
export function manifest(
  index: number,
  version: string,
  change: Record<string, unknown> = {},
): string {
  const pkg = PUBLISHED[index];
  if (pkg === undefined) throw new Error('no such package');
  const url = 'https://github.com/Mahipkaushal/yoursearch';
  return JSON.stringify({
    name: pkg.name,
    version,
    license: 'MIT',
    homepage: `${url}/tree/main/packages/${pkg.dir}#readme`,
    bugs: { url: `${url}/issues` },
    repository: { type: 'git', url: `git+${url}.git`, directory: `packages/${pkg.dir}` },
    ...(pkg.name.startsWith('@') ? { publishConfig: { access: 'public' } } : {}),
    ...(pkg.nodeEngine ? { engines: { node: '>=22.18' } } : {}),
    ...(pkg.dir === 'cli' ? { dependencies: { '@yoursearch/core': version } } : {}),
    ...(pkg.dir === 'ui'
      ? {
          peerDependencies: { react: '^18.3 || ^19', '@yoursearch/runtime-browser': `^${version}` },
          peerDependenciesMeta: { react: { optional: true } },
        }
      : {}),
    ...change,
  });
}

export const releaseTarball = (index: number, version: string): Buffer =>
  tarball({ 'package.json': manifest(index, version) });

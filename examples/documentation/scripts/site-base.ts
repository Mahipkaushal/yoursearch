/**
 * Where the built site is served. The environment variable DOCS_BASE names the folder it is
 * below, without slashes: `DOCS_BASE=yoursearch` builds for https://<host>/yoursearch/, as a
 * GitHub Pages project site. Without it, the site is served at `/`.
 *
 * A build with a base has an output folder of its own, which contains the base as a folder:
 * dist-pages/yoursearch/. Serving dist-pages/ then gives the same addresses as the real host,
 * and a build for `/` in dist/ stays untouched.
 */
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const exampleDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export interface SiteBase {
  /** `/` or `/<name>/`: Vite's `base`. */
  readonly base: string;
  /** The folder a static server serves. */
  readonly serveDir: string;
  /** The folder of the site itself: `serveDir`, or the base's folder in it. */
  readonly distDir: string;
}

export function siteBase(name: string | undefined = process.env.DOCS_BASE): SiteBase {
  if (name === undefined || name === '') {
    const dist = join(exampleDir, 'dist');
    return { base: '/', serveDir: dist, distDir: dist };
  }
  // One folder name: the build empties this folder, so it must not lead anywhere else.
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(name)) {
    throw new Error(`DOCS_BASE must be one folder name without slashes: ${JSON.stringify(name)}`);
  }
  const serveDir = join(exampleDir, 'dist-pages');
  return { base: `/${name}/`, serveDir, distDir: join(serveDir, name) };
}

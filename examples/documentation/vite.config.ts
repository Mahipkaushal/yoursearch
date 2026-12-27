/**
 * Vite builds the site from index.html and src/ into dist/. public/ (the favicon, the index
 * from `yoursearch build`, and the page data from scripts/build-pages.ts) is copied as is.
 * The base path and the output folder come from DOCS_BASE (scripts/site-base.ts). Tailwind CSS
 * compiles src/site.css (and the classes it finds in src/) at build time.
 *
 * The built pages carry the strict policy as a `<meta>` element, because GitHub Pages sends no
 * headers of the site's own. The development server needs inline styles, so it has none.
 */
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type Plugin } from 'vite';

import { STRICT_CSP } from './scripts/serve.ts';
import { siteBase } from './scripts/site-base.ts';

const { base, distDir } = siteBase();

const contentSecurityPolicy: Plugin = {
  name: 'site-content-security-policy',
  apply: 'build',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      attrs: { 'http-equiv': 'Content-Security-Policy', content: STRICT_CSP },
      injectTo: 'head-prepend',
    },
  ],
};

export default defineConfig({
  base,
  plugins: [tailwindcss(), contentSecurityPolicy],
  build: {
    target: 'es2022',
    outDir: distDir,
    emptyOutDir: true,
  },
});

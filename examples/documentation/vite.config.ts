/**
 * Vite builds the site from index.html and src/ into dist/. public/ (the favicon, the index
 * from `yoursearch build`, and the page data from scripts/build-pages.ts) is copied as is.
 * The site is served at `/`; a base path is an M5 deployment decision (M4-D21).
 */
import { defineConfig } from 'vite';

export default defineConfig({
  base: '/',
  build: {
    target: 'es2022',
    outDir: 'dist',
    emptyOutDir: true,
  },
});

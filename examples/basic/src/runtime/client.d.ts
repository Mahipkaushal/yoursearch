/**
 * Types for ./client.js, the standalone runtime client that scripts/build.ts copies next to
 * the compiled page (dist/app/runtime/). It is the public API of @yoursearch/runtime-browser,
 * so the page is type-checked against the package while the browser loads the file directly,
 * without a bundler or an import map.
 */
export * from '@yoursearch/runtime-browser';

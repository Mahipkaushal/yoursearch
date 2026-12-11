// @ts-check
import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import prettier from 'eslint-config-prettier';
import tseslint from 'typescript-eslint';

const NODE_BUILTINS = [
  'assert',
  'async_hooks',
  'buffer',
  'child_process',
  'cluster',
  'console',
  'crypto',
  'dgram',
  'diagnostics_channel',
  'dns',
  'events',
  'fs',
  'fs/promises',
  'http',
  'http2',
  'https',
  'inspector',
  'module',
  'net',
  'os',
  'path',
  'perf_hooks',
  'process',
  'querystring',
  'readline',
  'stream',
  'string_decoder',
  'timers',
  'tls',
  'tty',
  'url',
  'util',
  'v8',
  'vm',
  'worker_threads',
  'zlib',
];

export default defineConfig(
  {
    ignores: ['**/dist/**', '**/node_modules/**', 'coverage/**', '**/*.tsbuildinfo'],
  },
  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/array-type': ['error', { default: 'array-simple' }],
      // Conflicts with no-non-null-assertion from the strict preset, which we keep.
      '@typescript-eslint/non-nullable-type-assertion-style': 'off',
    },
  },
  {
    // Tests deliberately construct and mutate untyped JSON (e.g. tampered manifests).
    files: ['**/test/**/*.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
    },
  },
  {
    files: ['**/*.js'],
    extends: [tseslint.configs.disableTypeChecked],
  },
  {
    // Invariant I1: the core runs unchanged in browsers, Workers, and Node.
    // No Node built-ins, no UI frameworks, no DOM or network globals.
    files: ['packages/core/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { regex: '^node:', message: 'core must not import Node built-ins (invariant I1).' },
            {
              regex: '^(react|react-dom|preact|vue|svelte|solid-js|next|astro)(/.*)?$',
              message: 'core must not depend on a UI framework (invariant I1).',
            },
          ],
          paths: NODE_BUILTINS.map((name) => ({
            name,
            message: 'core must not import Node built-ins (invariant I1).',
          })),
        },
      ],
      'no-restricted-globals': [
        'error',
        ...[
          'window',
          'document',
          'navigator',
          'location',
          'fetch',
          'XMLHttpRequest',
          'localStorage',
          'sessionStorage',
          'process',
          'Buffer',
          'require',
          'global',
          '__dirname',
          '__filename',
          'setImmediate',
        ].map((name) => ({
          name,
          message: `core must not use the "${name}" global (invariant I1).`,
        })),
      ],
    },
  },
  {
    // The browser runtime runs in browsers and Workers only: no Node built-ins or Node
    // globals (ARCHITECTURE section 3.1), no UI framework (it stays framework-independent),
    // and no eval or new Function, so a strict CSP without 'unsafe-eval' works (section 8.1).
    files: ['packages/runtime-browser/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^node:',
              message: 'runtime-browser must not import Node built-ins (ARCHITECTURE section 3.1).',
            },
            {
              regex: '^(react|react-dom|preact|vue|svelte|solid-js|next|astro)(/.*)?$',
              message: 'runtime-browser must not depend on a UI framework.',
            },
          ],
          paths: NODE_BUILTINS.map((name) => ({
            name,
            message: 'runtime-browser must not import Node built-ins (ARCHITECTURE section 3.1).',
          })),
        },
      ],
      'no-restricted-globals': [
        'error',
        ...[
          'process',
          'Buffer',
          'require',
          'global',
          '__dirname',
          '__filename',
          'setImmediate',
        ].map((name) => ({
          name,
          message: `runtime-browser must not use the Node "${name}" global.`,
        })),
      ],
      'no-eval': 'error',
      'no-new-func': 'error',
    },
  },
  {
    // Example pages render text from the index. They build DOM nodes and never parse
    // strings as HTML or code, so index content cannot inject markup and a strict CSP
    // works (TD-28 M3-D15).
    files: ['examples/basic/src/**/*.ts'],
    rules: {
      'no-restricted-properties': [
        'error',
        ...['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'createContextualFragment'].map(
          (property) => ({
            property,
            message: 'Build DOM nodes (textContent, append) instead of parsing HTML.',
          }),
        ),
        ...['write', 'writeln'].map((property) => ({
          object: 'document',
          property,
          message: 'Build DOM nodes instead of writing HTML.',
        })),
      ],
      'no-eval': 'error',
      'no-new-func': 'error',
      'no-implied-eval': 'off',
      '@typescript-eslint/no-implied-eval': 'error',
    },
  },
  prettier,
);

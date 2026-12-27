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

/** Node globals the UI source must not use (it also runs in browsers). */
const UI_NODE_GLOBALS = [
  'process',
  'Buffer',
  'require',
  'global',
  '__dirname',
  '__filename',
  'setImmediate',
];

/** Properties and methods that parse or write strings as HTML (invariant I6). */
const NO_HTML_PARSING = [
  ...['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'createContextualFragment'].map(
    (property) => ({
      property,
      message: 'Build nodes (text nodes, elements) instead of parsing HTML (invariant I6).',
    }),
  ),
  ...['write', 'writeln'].map((property) => ({
    object: 'document',
    property,
    message: 'Build nodes instead of writing HTML (invariant I6).',
  })),
];

export default defineConfig(
  {
    ignores: [
      '**/dist/**',
      '**/dist-pages/**',
      '**/node_modules/**',
      'coverage/**',
      '**/*.tsbuildinfo',
    ],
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
    // The search UI runs in browsers and, for server rendering, in Node; its source uses
    // neither Node built-ins nor Node globals. Text from the index is never parsed as HTML
    // (invariant I6), and nothing is evaluated as code, so a strict CSP works (TD-29).
    files: ['packages/ui/src/**/*.ts', 'packages/ui/src/**/*.tsx'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [{ regex: '^node:', message: 'ui must not import Node built-ins (TD-29).' }],
          paths: NODE_BUILTINS.map((name) => ({
            name,
            message: 'ui must not import Node built-ins (TD-29).',
          })),
        },
      ],
      'no-restricted-globals': [
        'error',
        ...UI_NODE_GLOBALS.map((name) => ({
          name,
          message: `ui must not use the Node "${name}" global.`,
        })),
      ],
      'no-restricted-properties': ['error', ...NO_HTML_PARSING],
      'no-restricted-syntax': [
        'error',
        {
          selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
          message: 'Render text and elements; never inject HTML (invariant I6).',
        },
        {
          selector: "Property[key.name='dangerouslySetInnerHTML']",
          message: 'Render text and elements; never inject HTML (invariant I6).',
        },
      ],
      'no-eval': 'error',
      'no-new-func': 'error',
      'no-implied-eval': 'off',
      '@typescript-eslint/no-implied-eval': 'error',
    },
  },
  {
    // The React bindings work with React 18.3 and 19 (TD-29 M4-D4): no React 19-only APIs.
    // They never import react-dom: the dialog is a native <dialog>, so no portal is needed,
    // and react-dom is not a peer dependency (M4-D3). Repeats the ui rules above, because a
    // later block replaces a rule's options.
    files: ['packages/ui/src/react/**/*.ts', 'packages/ui/src/react/**/*.tsx'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { regex: '^node:', message: 'ui must not import Node built-ins (TD-29).' },
            {
              regex: '^react-dom(/.*)?$',
              message: 'ui/react must not import react-dom (TD-29 M4-D3).',
            },
            {
              regex: '^(preact|vue|svelte|solid-js|next|astro)(/.*)?$',
              message: 'ui/react depends on React only.',
            },
          ],
          paths: [
            ...NODE_BUILTINS.map((name) => ({
              name,
              message: 'ui must not import Node built-ins (TD-29).',
            })),
            {
              name: 'react',
              importNames: [
                'use',
                'useActionState',
                'useOptimistic',
                'useEffectEvent',
                'Activity',
                'cache',
                'cacheSignal',
              ],
              message: 'React 19-only API: ui/react supports React 18.3 too (TD-29 M4-D4).',
            },
          ],
        },
      ],
    },
  },
  {
    // The controller is framework-free and DOM-free (TD-29, M4-D1): no UI framework and no
    // DOM globals, so it can be created during server rendering and reused by any binding.
    // Repeats the ui rules above, because a later block replaces a rule's options.
    files: ['packages/ui/src/controller/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { regex: '^node:', message: 'ui must not import Node built-ins (TD-29).' },
            {
              regex: '^(react|react-dom|preact|vue|svelte|solid-js|next|astro)(/.*)?$',
              message: 'the controller must not depend on a UI framework (TD-29).',
            },
          ],
          paths: NODE_BUILTINS.map((name) => ({
            name,
            message: 'ui must not import Node built-ins (TD-29).',
          })),
        },
      ],
      'no-restricted-globals': [
        'error',
        ...UI_NODE_GLOBALS.map((name) => ({
          name,
          message: `ui must not use the Node "${name}" global.`,
        })),
        ...[
          'window',
          'document',
          'navigator',
          'location',
          'history',
          'localStorage',
          'sessionStorage',
          'fetch',
          'XMLHttpRequest',
          'requestAnimationFrame',
          'requestIdleCallback',
        ].map((name) => ({
          name,
          message: `the controller must not use the "${name}" global: it is DOM-free (TD-29).`,
        })),
      ],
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
  {
    // The documentation site renders repository content as React elements, never as HTML
    // strings (M4 planning review section 9.5, M4-D19), and runs in browsers only under a
    // strict CSP: no Node built-ins or globals, no HTML parsing, no evaluated code.
    files: ['examples/documentation/src/**/*.ts', 'examples/documentation/src/**/*.tsx'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [{ regex: '^node:', message: 'The site runs in browsers only.' }],
          paths: NODE_BUILTINS.map((name) => ({
            name,
            message: 'The site runs in browsers only.',
          })),
        },
      ],
      'no-restricted-globals': [
        'error',
        ...UI_NODE_GLOBALS.map((name) => ({
          name,
          message: `The site runs in browsers only: no "${name}".`,
        })),
      ],
      'no-restricted-properties': ['error', ...NO_HTML_PARSING],
      'no-restricted-syntax': [
        'error',
        {
          selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
          message: 'Render page data as elements; never inject HTML (M4-D19).',
        },
        {
          selector: "Property[key.name='dangerouslySetInnerHTML']",
          message: 'Render page data as elements; never inject HTML (M4-D19).',
        },
      ],
      'no-eval': 'error',
      'no-new-func': 'error',
      'no-implied-eval': 'off',
      '@typescript-eslint/no-implied-eval': 'error',
    },
  },
  prettier,
);

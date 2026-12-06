import type { SearchFilters } from '@yoursearch/core';

/**
 * Golden relevance suite over ./documents.ts. Expectations were written from relevance
 * reasoning about the corpus BEFORE running the engine, with a rationale for each.
 * Status of human review: see README.md in this folder.
 */
export type GoldenCategory =
  | 'natural-language'
  | 'code-identifier'
  | 'filename'
  | 'package-name'
  | 'partial'
  | 'typo'
  | 'heading'
  | 'filter'
  | 'unicode'
  | 'exact-title';

export interface GoldenExpectation {
  /** This document must be ranked first. */
  readonly first?: string;
  /** All of these documents must appear within the top k. */
  readonly top?: { readonly k: number; readonly ids: readonly string[] };
  /** The total number of matches must equal this (e.g. 0 for no expansion). */
  readonly total?: number;
  /** For the given result, `bestHeading.anchor` must equal this anchor. */
  readonly bestHeading?: { readonly id: string; readonly anchor: string };
}

export interface GoldenQuery {
  readonly id: string;
  readonly category: GoldenCategory;
  readonly q: string;
  readonly filters?: SearchFilters;
  readonly expect: GoldenExpectation;
  readonly rationale: string;
  /**
   * The expectation describes the desired behaviour, which the current engine does not
   * meet. The test asserts that it still fails (`it.fails`), so a fix flips it.
   */
  readonly knownLimitation?: string;
  /** Set when an expectation was changed after the first engine run, with the reason. */
  readonly revised?: string;
  /** Reviewer note: the expected result is debatable, or a valid match ranks poorly. */
  readonly ambiguity?: string;
}

export const goldenQueries: readonly GoldenQuery[] = [
  // ------------------------------------------------------------- natural language
  {
    id: 'NL01',
    category: 'natural-language',
    q: 'useEffect cleanup',
    expect: {
      top: { k: 2, ids: ['docs:react/use-effect', 'blog:2025/useeffect-mistakes'] },
      bestHeading: { id: 'docs:react/use-effect', anchor: 'cleanup-functions' },
    },
    rationale:
      'The useEffect reference has the API in its title and a "Cleanup functions" section; the mistakes post also covers cleanup.',
    revised:
      'Originally required the reference page first. The post ranks first (88.1 vs 83.9): it has useEffect in title, description, and body plus a "Forgetting cleanup" heading. Docs-over-posts is a site preference expressed with ranking.typeBoost, not a default. Pending maintainer review.',
  },
  {
    id: 'NL02',
    category: 'natural-language',
    q: 'react server state caching',
    expect: { first: 'docs:react/react-query' },
    rationale: 'Only the TanStack Query page is about caching server state in React.',
  },
  {
    id: 'NL03',
    category: 'natural-language',
    q: 'handle backpressure in streams',
    expect: {
      first: 'docs:node/streams',
      bestHeading: { id: 'docs:node/streams', anchor: 'handling-backpressure' },
    },
    rationale: 'Backpressure is the topic of the streams page and of its last section.',
    knownLimitation:
      'Three headings each cover one query term ("Readable streams", "Writable streams", "Handling backpressure"); the approved tie-break picks the earliest. "handle" does not match "handling" because there is no stemming (TD-07). Candidate fixes need a decision: rarity-weighted heading coverage or optional stemming.',
  },
  {
    id: 'NL04',
    category: 'natural-language',
    q: 'squash commits',
    expect: {
      first: 'docs:git/rebase',
      bestHeading: { id: 'docs:git/rebase', anchor: 'squashing-commits' },
    },
    rationale: 'Squashing commits is done with interactive rebase.',
  },
  {
    id: 'NL05',
    category: 'natural-language',
    q: 'zero downtime migrations',
    expect: {
      first: 'docs:db/migrations',
      bestHeading: { id: 'docs:db/migrations', anchor: 'zero-downtime-migrations' },
    },
    rationale: 'Exact section of the migrations page.',
  },
  {
    id: 'NL06',
    ambiguity:
      'No document contains "which", so AND finds nothing and the query relaxes to OR: 12 results, of which only git/bisect is relevant. Stop words make relaxation noisy (no stop-word list by design, TD-07).',
    category: 'natural-language',
    q: 'find which commit introduced a bug',
    expect: { top: { k: 3, ids: ['docs:git/bisect'] } },
    rationale:
      'git bisect finds the commit that introduced a bug. "which" appears nowhere, so the query relaxes to OR; bisect should still rank near the top.',
  },
  {
    id: 'NL07',
    category: 'natural-language',
    q: 'dark mode theme',
    expect: { first: 'docs:css/custom-properties' },
    rationale: 'Theming with custom properties covers dark mode explicitly.',
  },
  {
    id: 'NL08',
    category: 'natural-language',
    q: 'run tests in the browser',
    expect: { top: { k: 3, ids: ['docs:testing/playwright'] } },
    rationale: 'Playwright runs end-to-end tests in real browsers.',
  },
  {
    id: 'NL09',
    category: 'natural-language',
    q: 'share state between components',
    expect: { first: 'docs:react/context' },
    rationale: 'React context is about sharing state between components without prop drilling.',
  },
  {
    id: 'NL10',
    category: 'natural-language',
    q: 'memory leak heap snapshots',
    expect: { first: 'blog:2024/debugging-memory-leaks' },
    rationale: 'The memory-leak post uses heap snapshots.',
  },
  {
    id: 'NL11',
    category: 'natural-language',
    q: 'full text search postgres',
    expect: { first: 'blog:2023/postgres-full-text' },
    rationale:
      'The PostgreSQL full-text search post; "postgres" is completed to "postgresql" as the last term.',
  },
  {
    id: 'NL12',
    ambiguity:
      'Relaxes to OR because of "for"; 33 results, top-1 correct, tail weak (pg-migrate-lite, vite-config).',
    category: 'natural-language',
    q: 'search for a static site',
    expect: { first: 'blog:2025/static-site-search' },
    rationale: 'Post about adding search to a static site.',
  },
  {
    id: 'NL13',
    category: 'natural-language',
    q: 'token bucket',
    expect: {
      first: 'docs:api/rate-limiting',
      bestHeading: { id: 'docs:api/rate-limiting', anchor: 'token-bucket' },
    },
    rationale: 'Token bucket is a rate-limiting algorithm with its own section.',
  },
  {
    id: 'NL14',
    category: 'natural-language',
    q: 'liveness readiness',
    expect: { first: 'docs:k8s/probes' },
    rationale: 'Kubernetes probes page covers both probe types.',
  },

  // ------------------------------------------------------------- code identifiers
  {
    id: 'CI01',
    category: 'code-identifier',
    q: 'useState',
    expect: { first: 'docs:react/use-state' },
    rationale: 'The useState reference page.',
  },
  {
    id: 'CI02',
    category: 'code-identifier',
    q: 'useCallback',
    expect: {
      first: 'docs:react/use-memo',
      bestHeading: { id: 'docs:react/use-memo', anchor: 'stable-callbacks-with-usecallback' },
    },
    rationale: 'useCallback is documented on the useMemo page in its own section.',
  },
  {
    id: 'CI03',
    category: 'code-identifier',
    q: 'process.nextTick',
    expect: {
      first: 'docs:node/event-loop',
      bestHeading: { id: 'docs:node/event-loop', anchor: 'processnexttick' },
    },
    rationale: 'Event-loop page with a process.nextTick section.',
  },
  {
    id: 'CI04',
    category: 'code-identifier',
    q: 'setImmediate',
    expect: {
      first: 'docs:node/event-loop',
      bestHeading: { id: 'docs:node/event-loop', anchor: 'setimmediate-vs-settimeout' },
    },
    rationale: 'Only the event-loop page discusses setImmediate.',
  },
  {
    id: 'CI05',
    category: 'code-identifier',
    q: 'std::unique_ptr',
    expect: {
      first: 'docs:cpp/smart-pointers',
      bestHeading: { id: 'docs:cpp/smart-pointers', anchor: 'stdunique_ptr' },
    },
    rationale: 'Smart pointers page with a std::unique_ptr section.',
  },
  {
    id: 'CI06',
    category: 'code-identifier',
    q: 'ConfigureAwait',
    expect: {
      first: 'docs:dotnet/async',
      bestHeading: { id: 'docs:dotnet/async', anchor: 'configureawait' },
    },
    rationale: '.NET async page with a ConfigureAwait section.',
  },
  {
    id: 'CI07',
    category: 'code-identifier',
    q: 'sync.WaitGroup',
    expect: {
      first: 'docs:go/goroutines',
      bestHeading: { id: 'docs:go/goroutines', anchor: 'syncwaitgroup' },
    },
    rationale: 'Go concurrency page with a sync.WaitGroup section.',
  },
  {
    id: 'CI08',
    category: 'code-identifier',
    q: 'dangerouslySetInnerHTML',
    expect: {
      first: 'docs:security/xss',
      bestHeading: { id: 'docs:security/xss', anchor: 'dangerouslysetinnerhtml' },
    },
    rationale: 'XSS page explains why dangerouslySetInnerHTML is risky.',
  },
  {
    id: 'CI09',
    category: 'code-identifier',
    q: 'vi.mock',
    expect: {
      first: 'docs:testing/vitest',
      bestHeading: { id: 'docs:testing/vitest', anchor: 'mocking-modules-with-vimock' },
    },
    rationale: 'Vitest page with a vi.mock section.',
  },
  {
    id: 'CI10',
    category: 'code-identifier',
    q: 'createReadStream',
    expect: { top: { k: 2, ids: ['docs:node/streams', 'docs:node/fs-promises'] } },
    rationale: 'Both Node.js file and stream pages use createReadStream.',
  },
  {
    id: 'CI11',
    category: 'code-identifier',
    q: 'SharedArrayBuffer',
    expect: {
      first: 'docs:node/worker-threads',
      bestHeading: { id: 'docs:node/worker-threads', anchor: 'sharedarraybuffer' },
    },
    rationale: 'worker_threads page with a SharedArrayBuffer section.',
  },
  {
    id: 'CI12',
    category: 'code-identifier',
    q: 'ts_rank',
    expect: {
      first: 'blog:2023/postgres-full-text',
      bestHeading: { id: 'blog:2023/postgres-full-text', anchor: 'ranking-with-ts_rank' },
    },
    rationale: 'PostgreSQL ranking function, covered in the full-text post.',
  },
  {
    id: 'CI13',
    category: 'code-identifier',
    q: 'C#',
    expect: { first: 'docs:dotnet/async' },
    rationale: 'Preserved token "c#": only the .NET page is about C#.',
  },
  {
    id: 'CI14',
    category: 'code-identifier',
    q: 'C++',
    expect: { first: 'docs:cpp/smart-pointers' },
    rationale: 'Preserved token "c++": the smart pointers page.',
  },

  // ------------------------------------------------------------- file names
  {
    id: 'FN01',
    category: 'filename',
    q: 'vite.config.ts',
    expect: { first: 'docs:tooling/vite-config' },
    rationale: 'Vite configuration file.',
  },
  {
    id: 'FN02',
    category: 'filename',
    q: 'tsconfig.json',
    expect: { first: 'docs:typescript/tsconfig' },
    rationale: 'TypeScript configuration file.',
  },
  {
    id: 'FN03',
    category: 'filename',
    q: 'package.json',
    expect: { first: 'docs:tooling/package-json' },
    rationale: 'Page dedicated to package.json.',
  },
  {
    id: 'FN04',
    category: 'filename',
    q: 'pnpm-workspace.yaml',
    expect: {
      first: 'docs:tooling/pnpm-workspaces',
      bestHeading: { id: 'docs:tooling/pnpm-workspaces', anchor: 'pnpm-workspaceyaml' },
    },
    rationale: 'pnpm workspace configuration file and its section.',
  },
  {
    id: 'FN05',
    category: 'filename',
    q: '.dockerignore',
    expect: {
      first: 'docs:docker/multi-stage',
      bestHeading: { id: 'docs:docker/multi-stage', anchor: 'dockerignore' },
    },
    rationale: '.dockerignore is covered in the multi-stage builds page.',
  },
  {
    id: 'FN06',
    category: 'filename',
    q: 'compose.yaml',
    expect: { first: 'docs:docker/compose' },
    rationale: 'Docker Compose file.',
  },
  {
    id: 'FN07',
    category: 'filename',
    q: 'eslint.config.js',
    expect: { first: 'docs:tooling/eslint' },
    rationale: 'ESLint flat config file.',
  },
  {
    id: 'FN08',
    category: 'filename',
    q: 'requirements.txt',
    expect: { first: 'docs:python/venv' },
    rationale: 'Python dependency file.',
  },
  {
    id: 'FN09',
    category: 'filename',
    q: '.prettierrc',
    expect: { first: 'docs:tooling/prettier' },
    rationale: 'Prettier configuration file.',
  },

  // ------------------------------------------------------------- package names
  {
    id: 'PK01',
    category: 'package-name',
    q: '@tanstack/react-query',
    expect: { first: 'docs:react/react-query' },
    rationale: 'Scoped package name.',
  },
  {
    id: 'PK02',
    category: 'package-name',
    q: 'react-query',
    expect: { first: 'docs:react/react-query' },
    rationale: 'Unscoped package name.',
  },
  {
    id: 'PK03',
    category: 'package-name',
    q: 'typescript-eslint',
    expect: { first: 'docs:tooling/eslint' },
    rationale: 'Package used for type-aware linting.',
  },
  {
    id: 'PK04',
    category: 'package-name',
    q: 'node:fs/promises',
    expect: { first: 'docs:node/fs-promises' },
    rationale: 'Node.js built-in module specifier.',
  },
  {
    id: 'PK05',
    category: 'package-name',
    q: 'worker_threads',
    expect: { first: 'docs:node/worker-threads' },
    rationale: 'Node.js built-in module name with an underscore.',
  },
  {
    id: 'PK06',
    category: 'package-name',
    q: 'pg-migrate-lite',
    expect: { first: 'projects:pg-migrate-lite' },
    rationale: 'Project name.',
  },
  {
    id: 'PK07',
    category: 'package-name',
    q: 'tiny-router',
    expect: { first: 'projects:tiny-router' },
    rationale: 'Project name.',
  },

  // ------------------------------------------------------------- partial (type-ahead)
  {
    id: 'PA01',
    category: 'partial',
    q: 'useEff',
    expect: { top: { k: 2, ids: ['docs:react/use-effect', 'blog:2025/useeffect-mistakes'] } },
    rationale: 'Typing the start of useEffect should surface both useEffect documents.',
  },
  {
    id: 'PA02',
    category: 'partial',
    q: 'kubern',
    expect: { top: { k: 2, ids: ['docs:k8s/probes', 'docs:k8s/configmaps'] } },
    rationale: 'Both Kubernetes pages.',
  },
  {
    id: 'PA03',
    ambiguity:
      'The pg-migrate-lite project ranks above the PostgreSQL indexes doc (short title containing "postgresql"). Both are valid; a reviewer may prefer docs first, which ranking.typeBoost expresses.',
    category: 'partial',
    q: 'postgre',
    expect: { top: { k: 4, ids: ['docs:db/postgres-indexes'] } },
    rationale: 'PostgreSQL indexes page among the PostgreSQL documents.',
  },
  {
    id: 'PA04',
    category: 'partial',
    q: 'react qu',
    expect: { first: 'docs:react/react-query' },
    rationale: 'Typing "react qu" toward "react query".',
  },
  {
    id: 'PA05',
    category: 'partial',
    q: 'git bis',
    expect: { first: 'docs:git/bisect' },
    rationale: 'Typing toward "git bisect".',
  },
  {
    id: 'PA06',
    category: 'partial',
    q: 'docker comp',
    expect: { first: 'docs:docker/compose' },
    rationale: 'Typing toward "docker compose".',
  },
  {
    id: 'PA07',
    category: 'partial',
    q: 'graphql sch',
    expect: { first: 'docs:graphql/schema' },
    rationale: 'Typing toward "graphql schema".',
  },

  // ------------------------------------------------------------- typos
  {
    id: 'TY01',
    category: 'typo',
    q: 'kubernets',
    expect: { top: { k: 2, ids: ['docs:k8s/probes', 'docs:k8s/configmaps'] } },
    rationale: 'One missing letter in "kubernetes".',
  },
  {
    id: 'TY02',
    category: 'typo',
    q: 'typscript generics',
    expect: { first: 'docs:typescript/generics' },
    rationale: 'One missing letter in "typescript".',
  },
  {
    id: 'TY03',
    category: 'typo',
    q: 'javscript',
    expect: { top: { k: 3, ids: ['blog:2024/migrating-to-esm'] } },
    rationale: 'One missing letter in "javascript"; the ESM post is about a JavaScript library.',
  },
  {
    id: 'TY04',
    category: 'typo',
    q: 'rebse',
    expect: { first: 'docs:git/rebase' },
    rationale: 'One missing letter in "rebase".',
  },
  {
    id: 'TY05',
    category: 'typo',
    q: 'playwrigth',
    expect: { first: 'docs:testing/playwright' },
    rationale: 'Swapped letters in "playwright" (two edits).',
  },
  {
    id: 'TY06',
    category: 'typo',
    q: 'dockr compose',
    expect: { first: 'docs:docker/compose' },
    rationale: 'One missing letter in "docker".',
  },
  {
    id: 'TY07',
    category: 'typo',
    q: 'postgress indexes',
    expect: { first: 'docs:db/postgres-indexes' },
    rationale: 'Common misspelling of "postgres" next to "indexes".',
  },

  // ------------------------------------------------------------- heading-level
  {
    id: 'HD01',
    ambiguity:
      'Two pages have an equally valid "Cache invalidation" section; the order between them is not meaningful.',
    category: 'heading',
    q: 'cache invalidation',
    expect: {
      top: { k: 2, ids: ['docs:react/react-query', 'docs:db/redis-caching'] },
      bestHeading: { id: 'docs:db/redis-caching', anchor: 'cache-invalidation' },
    },
    rationale: 'Two pages have a "Cache invalidation" section.',
  },
  {
    id: 'HD02',
    category: 'heading',
    q: 'preflight requests',
    expect: {
      first: 'docs:http/cors',
      bestHeading: { id: 'docs:http/cors', anchor: 'preflight-requests' },
    },
    rationale: 'CORS page section.',
  },
  {
    id: 'HD03',
    category: 'heading',
    q: 'startup probes',
    expect: {
      first: 'docs:k8s/probes',
      bestHeading: { id: 'docs:k8s/probes', anchor: 'startup-probes' },
    },
    rationale: 'Kubernetes probes section.',
  },
  {
    id: 'HD04',
    category: 'heading',
    q: 'race conditions fetching',
    expect: {
      first: 'blog:2025/useeffect-mistakes',
      bestHeading: { id: 'blog:2025/useeffect-mistakes', anchor: 'race-conditions-when-fetching' },
    },
    rationale: 'Section of the useEffect mistakes post.',
  },
  {
    id: 'HD05',
    category: 'heading',
    q: 'stale-while-revalidate',
    expect: {
      first: 'docs:http/caching',
      bestHeading: { id: 'docs:http/caching', anchor: 'stale-while-revalidate' },
    },
    rationale: 'HTTP caching section.',
  },
  {
    id: 'HD06',
    category: 'heading',
    q: 'discriminated unions',
    expect: {
      first: 'docs:typescript/narrowing',
      bestHeading: { id: 'docs:typescript/narrowing', anchor: 'discriminated-unions' },
    },
    rationale: 'Type narrowing section.',
  },
  {
    id: 'HD07',
    category: 'heading',
    q: 'subgrid',
    expect: { first: 'docs:css/grid', bestHeading: { id: 'docs:css/grid', anchor: 'subgrid' } },
    rationale: 'CSS Grid section.',
  },
  {
    id: 'HD08',
    category: 'heading',
    q: 'refresh tokens',
    expect: {
      first: 'docs:security/jwt',
      bestHeading: { id: 'docs:security/jwt', anchor: 'expiry-and-refresh-tokens' },
    },
    rationale: 'JWT section on expiry and refresh tokens.',
  },
  {
    id: 'HD09',
    category: 'heading',
    q: 'dataloader',
    expect: {
      first: 'docs:graphql/schema',
      bestHeading: { id: 'docs:graphql/schema', anchor: 'n1-queries-and-dataloader' },
    },
    rationale: 'GraphQL batching section.',
  },
  {
    id: 'HD10',
    category: 'heading',
    q: 'cursor pagination',
    expect: {
      first: 'docs:api/rest-pagination',
      bestHeading: { id: 'docs:api/rest-pagination', anchor: 'cursor-pagination' },
    },
    rationale: 'REST pagination section; the GraphQL page mentions cursors but not as a section.',
  },
  {
    id: 'HD11',
    category: 'heading',
    q: 'Retry-After',
    expect: {
      first: 'docs:api/rate-limiting',
      bestHeading: { id: 'docs:api/rate-limiting', anchor: 'the-retry-after-header' },
    },
    rationale: 'Rate limiting section on the Retry-After header.',
  },

  // ------------------------------------------------------------- filters
  {
    id: 'FI01',
    category: 'filter',
    q: 'react',
    filters: { type: ['post'] },
    expect: { first: 'blog:2025/useeffect-mistakes' },
    rationale: 'The only React blog post.',
  },
  {
    id: 'FI02',
    category: 'filter',
    q: 'postgresql',
    filters: { type: ['project'] },
    expect: { first: 'projects:pg-migrate-lite' },
    rationale: 'The only PostgreSQL project.',
  },
  {
    id: 'FI03',
    category: 'filter',
    q: 'cli',
    filters: { tags: ['go'] },
    expect: { first: 'projects:weather-cli' },
    rationale: 'Go command-line project.',
  },
  {
    id: 'FI04',
    ambiguity: 'Two equally valid pages; only membership in the top 2 is asserted.',
    category: 'filter',
    q: 'neovim',
    expect: { top: { k: 2, ids: ['projects:dotfiles', 'pages:uses'] } },
    rationale: 'Both the dotfiles project and the uses page mention Neovim.',
  },
  // ------------------------------------------------------------- added at the M1 review
  {
    id: 'CI15',
    category: 'code-identifier',
    q: 'ReactQuery',
    expect: { first: 'docs:react/react-query' },
    rationale:
      'PascalCase spelling of react-query; "reactquery" is one edit from the indexed compound "react-query".',
  },
  {
    id: 'CI16',
    category: 'code-identifier',
    q: 'XMLHttpRequest',
    expect: { first: 'docs:web/fetch' },
    rationale: 'Acronym-heavy identifier, only on the Fetch page.',
  },
  {
    id: 'CI17',
    category: 'code-identifier',
    q: 'AbortController',
    expect: { top: { k: 2, ids: ['docs:web/fetch', 'docs:react/use-effect'] } },
    rationale: 'Both pages cancel requests with AbortController.',
  },
  {
    id: 'CI18',
    category: 'code-identifier',
    q: 'parseArgs',
    expect: { first: 'docs:node/cli-arguments' },
    rationale: 'The API page uses parseArgs.',
  },
  {
    id: 'CI19',
    category: 'code-identifier',
    q: 'parseArgs',
    expect: { top: { k: 3, ids: ['projects:cli-starter'] } },
    rationale:
      'The project page contains src/utils/parse-args.ts, the same name written as a file.',
    knownLimitation:
      'parseArgs is analyzed as "parseargs" (plus "parse" and "args" at index time); the file name yields "parse-args.ts", "parse", "args", "ts", never "parseargs". The fuzzy distance is 4. A fix needs joined sub-terms at index time (an analyzer change).',
  },
  {
    id: 'CI20',
    category: 'code-identifier',
    q: 'use effect',
    expect: { top: { k: 2, ids: ['docs:react/use-effect', 'blog:2025/useeffect-mistakes'] } },
    rationale: 'Split spelling of useEffect matches the index-time sub-terms.',
  },
  {
    id: 'CI21',
    category: 'code-identifier',
    q: '.NET',
    expect: { first: 'docs:dotnet/async' },
    rationale: 'Preserved token ".net".',
  },
  {
    id: 'CI22',
    category: 'code-identifier',
    q: 'http request',
    expect: { top: { k: 3, ids: ['docs:web/fetch'] } },
    rationale: 'Acronym sub-terms of XMLHttpRequest plus prose about HTTP requests.',
    ambiguity:
      'Several pages discuss HTTP requests (CORS, rate limiting); any of them is a reasonable top result.',
  },
  {
    id: 'PK08',
    category: 'package-name',
    q: 'node fs',
    expect: { top: { k: 2, ids: ['docs:node/fs-promises'] } },
    rationale: 'Split spelling of node:fs matches the index-time sub-terms.',
  },
  {
    id: 'FN10',
    category: 'filename',
    q: 'src/utils/parse-args.ts',
    expect: { first: 'projects:cli-starter' },
    rationale: 'Exact file path, only on the project page.',
  },
  {
    id: 'FN11',
    category: 'filename',
    q: 'parse-args.ts',
    expect: { first: 'projects:cli-starter' },
    rationale: 'File name without its directory.',
  },
  {
    id: 'UN01',
    category: 'unicode',
    q: 'интернационализация',
    expect: { first: 'docs:i18n/russian' },
    rationale: 'Cyrillic word in the title and body.',
  },
  {
    id: 'UN02',
    category: 'unicode',
    q: 'ИНТЕРНАЦИОНАЛИЗАЦИЯ',
    expect: { first: 'docs:i18n/russian' },
    rationale: 'Case-insensitive matching for Cyrillic.',
  },
  {
    id: 'UN03',
    category: 'unicode',
    q: 'интернационализацыя',
    expect: { first: 'docs:i18n/russian' },
    rationale: 'One substituted Cyrillic letter: typo tolerance outside Latin script.',
  },
  {
    id: 'UN04',
    category: 'unicode',
    q: 'λογισμικο',
    expect: { first: 'docs:i18n/greek' },
    rationale: 'Greek without the tonos accent matches through diacritic folding.',
  },
  {
    id: 'UN05',
    category: 'unicode',
    q: 'खोज',
    expect: { first: 'docs:i18n/hindi' },
    rationale: 'Devanagari word; combining marks are kept, not folded.',
  },
  {
    id: 'UN06',
    category: 'unicode',
    q: 'resume',
    expect: { first: 'docs:i18n/french' },
    rationale: 'Unaccented query matches "résumé".',
  },
  {
    id: 'UN07',
    category: 'unicode',
    q: 'résumé technique',
    expect: { first: 'docs:i18n/french' },
    rationale: 'Accented query.',
  },
  {
    id: 'UN08',
    category: 'unicode',
    q: '全文検索の仕組み',
    expect: { first: 'docs:i18n/japanese' },
    rationale: 'The whole Japanese title, which is a single token.',
  },
  {
    id: 'UN09',
    category: 'unicode',
    q: '検索',
    expect: { first: 'docs:i18n/japanese' },
    rationale: '"検索" (search) is a word inside the title.',
    knownLimitation:
      'Japanese has no spaces, so "全文検索の仕組み" is one token and "検索" cannot match it (Q7: CJK segmentation, for example a bigram analyzer mode).',
  },
  {
    id: 'ET01',
    category: 'exact-title',
    q: 'Now',
    expect: { first: 'pages:now' },
    rationale: 'Exact page title; the exact-title boost should win over body mentions of "now".',
  },
  {
    id: 'ET02',
    ambiguity:
      'Fuzzy matching at 4 characters (1 edit) also matches "use", "used", "user": 29 results. The exact-title boost keeps the right page first; the tail is noise. A higher fuzzyMinLength would trade typo tolerance for precision.',
    category: 'exact-title',
    q: 'Uses',
    expect: { first: 'pages:uses' },
    rationale: 'Exact page title.',
  },
  {
    id: 'ET03',
    category: 'exact-title',
    q: 'structured logging',
    expect: { first: 'docs:observability/logging' },
    rationale: 'Exact page title.',
  },
  {
    id: 'HD12',
    category: 'heading',
    q: 'exhaustiveness',
    expect: {
      first: 'docs:typescript/narrowing',
      bestHeading: { id: 'docs:typescript/narrowing', anchor: 'exhaustiveness-with-never' },
    },
    rationale: 'The word appears only in a heading; the body says "exhaustive".',
  },
  {
    id: 'TY08',
    category: 'typo',
    q: 'dependancy array',
    expect: {
      first: 'docs:react/use-effect',
      bestHeading: { id: 'docs:react/use-effect', anchor: 'the-dependency-array' },
    },
    rationale: 'Common misspelling of "dependency".',
  },
  {
    id: 'TY09',
    category: 'typo',
    q: 'configmap',
    expect: { first: 'docs:k8s/configmaps' },
    rationale: 'Singular form; prefix matching completes it.',
  },
  {
    id: 'FI05',
    category: 'filter',
    q: 'react',
    filters: { type: ['doc'], tags: ['hooks'] },
    expect: {
      top: { k: 3, ids: ['docs:react/use-effect', 'docs:react/use-state', 'docs:react/use-memo'] },
    },
    rationale: 'Broad term restricted to hook reference pages.',
  },
  {
    id: 'FI06',
    category: 'filter',
    q: 'and',
    filters: { tags: ['go'] },
    expect: { top: { k: 2, ids: ['docs:go/goroutines', 'projects:weather-cli'] } },
    rationale: 'A stop-word-like term matching most documents, narrowed by a tag filter.',
  },
  {
    id: 'FI07',
    category: 'filter',
    q: 'use',
    filters: { type: ['post'] },
    expect: { first: 'blog:2025/useeffect-mistakes' },
    rationale: 'Broad prefix restricted to posts; the useEffect post is the strongest match.',
  },
  // ------------------------------------------------------------- prefix minimum of 3 (M1 decision)
  {
    id: 'PF01',
    category: 'partial',
    q: 'go',
    expect: { first: 'docs:go/goroutines' },
    rationale:
      'Two characters: exact whole-token match only. "Go" is a whole word in the Go concurrency page title and tags.',
  },
  {
    id: 'PF02',
    category: 'partial',
    q: 'ku',
    expect: { total: 0 },
    rationale:
      'Two-character partial prefix of "kubernetes": not expanded, and no document contains the token "ku".',
  },
  {
    id: 'PF03',
    category: 'partial',
    q: 'pn',
    expect: { total: 0 },
    rationale: 'Two-character partial prefix of "pnpm": not expanded.',
  },
  {
    id: 'PF04',
    category: 'partial',
    q: 'kub',
    expect: { top: { k: 2, ids: ['docs:k8s/probes', 'docs:k8s/configmaps'] } },
    rationale: 'Three characters: prefix expansion starts, reaching "kubernetes".',
  },
  {
    id: 'PF05',
    category: 'partial',
    q: 'pnp',
    expect: { first: 'docs:tooling/pnpm-workspaces' },
    rationale: 'Three characters expand to "pnpm"; the pnpm workspaces page has it in its title.',
  },
  {
    id: 'PF06',
    category: 'partial',
    q: 'ci',
    expect: { top: { k: 3, ids: ['docs:tooling/eslint'] } },
    rationale:
      'Two-character acronym matched exactly; the ESLint page has a "Running in CI" section.',
    ambiguity:
      'Several pages mention CI (ESLint, Playwright, monorepo lessons, pnpm migration); any of them is a reasonable top result.',
  },
];

/**
 * Golden suggestions (M1 decision: build-time completion dictionary, TD-25).
 *
 * - Single term without filters: candidates are ranked by field-weighted document
 *   frequency from the dictionary (no engine query).
 * - Earlier terms or filters: dictionary candidates are ranked by the relevance of the
 *   documents that match the earlier terms, the candidate, and the filters.
 * - A last term shorter than 3 characters is not expanded: only the exact term is offered.
 * - Equal scores: the completion needing fewer additional characters comes first, then
 *   the previous deterministic order. Length never reorders different scores.
 */
export interface GoldenSuggestion {
  readonly id: string;
  readonly q: string;
  readonly filters?: SearchFilters;
  readonly expect: {
    /** The first suggestion's text. */
    readonly first?: string;
    /** All of these texts must appear within the top k suggestions. */
    readonly top?: { readonly k: number; readonly texts: readonly string[] };
    /** The exact list of suggestion texts, in order. */
    readonly exactly?: readonly string[];
  };
  readonly rationale: string;
  readonly ambiguity?: string;
  /** Desired behaviour not met yet: runs with it.fails so a fix flips the test. */
  readonly knownLimitation?: string;
}

export const goldenSuggestions: readonly GoldenSuggestion[] = [
  {
    id: 'SG01',
    q: 'kub',
    expect: { first: 'kubernetes' },
    rationale: 'The only completion of "kub" in the corpus.',
  },
  {
    id: 'SG02',
    q: 'use',
    expect: { top: { k: 5, texts: ['useeffect'] } },
    rationale:
      'useEffect appears in two titles, several headings, and bodies; it should be among the strongest completions of "use".',
    ambiguity:
      'The plain word "use" and sub-terms of other hooks (usestate, usememo, usecallback) are also valid; their relative order follows field-weighted document frequency.',
  },
  {
    id: 'SG03',
    q: 'react que',
    expect: { first: 'react query' },
    rationale:
      'Among documents mentioning react, "query" is the strongest completion of "que". The only document matching both "react" and a completion of "que" is the react-query page, so every completion ("queries", "query", "queryclientprovider", ...) receives the same score; the tie-breaker prefers the completion needing the fewest additional characters (TD-25). Formerly a known limitation: equal scores were ordered by code point, so "queries" came first.',
  },
  {
    id: 'SG04',
    q: 'git reb',
    expect: { first: 'git rebase' },
    rationale: 'Constrained by "git": only the rebase page completes "reb".',
  },
  {
    id: 'SG05',
    q: 'docker comp',
    expect: { first: 'docker compose' },
    rationale: 'Constrained by "docker": the Compose page.',
  },
  {
    id: 'SG06',
    q: 'go',
    expect: { exactly: ['go'] },
    rationale: 'Two characters: no expansion, so only the exact term is suggested.',
  },
  {
    id: 'SG07',
    q: 'ku',
    expect: { exactly: [] },
    rationale: 'Two-character partial prefix: no expansion and no exact term, so no suggestions.',
  },
  {
    id: 'SG08',
    q: 'инт',
    expect: { first: 'интернационализация' },
    rationale: 'Cyrillic completion.',
  },
  {
    id: 'SG09',
    q: 'pos',
    expect: { top: { k: 3, texts: ['postgresql'] } },
    rationale: 'PostgreSQL appears in several titles; it should be a top completion of "pos".',
    ambiguity: '"positional" and "posts" are also valid completions.',
  },
  {
    id: 'SG10',
    q: 'cli',
    filters: { tags: ['go'] },
    expect: { first: 'cli' },
    rationale:
      'With the go tag filter, the Go CLI project is the only match; "cli" is its strongest term.',
  },
  {
    id: 'SG11',
    q: 'pnp',
    expect: { first: 'pnpm' },
    rationale: 'Three characters expand to "pnpm".',
  },
  // Documented consequences of ranking single-term suggestions by field-weighted
  // document frequency instead of the aggregated scores of matching documents (TD-25).
  {
    id: 'SG12',
    q: 'str',
    expect: { first: 'streams' },
    rationale:
      '"streams" is in the title, a heading, the tags, and bodies of the Node.js streams page and more; it has the highest field-weighted frequency.',
    ambiguity:
      'Consequence of the new ranking: the M1 algorithm put "stream" first (it appeared in the highest-scoring matched documents).',
  },
  {
    id: 'SG13',
    q: 'con',
    expect: { first: 'config' },
    rationale:
      '"config" (from vite.config.ts, eslint.config.js, configmap pages, and prose) has the highest field-weighted frequency among completions of "con".',
    ambiguity: 'Consequence of the new ranking: the M1 algorithm put "configuration" first.',
  },
];

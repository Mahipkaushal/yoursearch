import type { Heading, SearchDocument } from '@yoursearch/core';

/**
 * Golden relevance corpus: 69 self-authored documents for a fictional developer site
 * (docs, blog posts, projects, pages). Written for this repository; no third-party
 * text. See README.md in this folder for the review process.
 */

/** GitHub-style heading slugs, deduplicated per document (`usage`, `usage-1`). */
function headings(...texts: string[]): Heading[] {
  const seen = new Map<string, number>();
  return texts.map((text) => {
    const base = text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s_-]/gu, '')
      .trim()
      .replace(/\s/g, '-');
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return { depth: 2, text, anchor: n === 0 ? base : `${base}-${n}` };
  });
}

interface Spec {
  readonly title: string;
  readonly description?: string;
  readonly content: string;
  readonly code?: string;
  readonly tags: string[];
  readonly headings?: Heading[];
  readonly authors?: string[];
  readonly publishedAt?: string;
  readonly modifiedAt?: string;
}

function make(id: string, type: string, spec: Spec): SearchDocument {
  const [sourceId = 'docs', path = id] = id.split(':');
  return {
    id,
    type,
    title: spec.title,
    ...(spec.description === undefined ? {} : { description: spec.description }),
    content: spec.content,
    ...(spec.code === undefined ? {} : { code: spec.code }),
    url: `/${sourceId}/${path}`,
    tags: spec.tags,
    headings: spec.headings ?? [],
    authors: (spec.authors ?? ['Mira Patel']).map((name) => ({ name })),
    ...(spec.publishedAt === undefined ? {} : { publishedAt: spec.publishedAt }),
    ...(spec.modifiedAt === undefined ? {} : { modifiedAt: spec.modifiedAt }),
    language: 'en',
    source: {
      sourceId,
      adapter: 'markdown',
      format: 'markdown',
      location: `${sourceId}/${path}.md`,
      contentHash: id,
    },
  };
}

const doc = (id: string, spec: Spec): SearchDocument => make(id, 'doc', spec);
const post = (id: string, spec: Spec): SearchDocument => make(id, 'post', spec);
const project = (id: string, spec: Spec): SearchDocument => make(id, 'project', spec);
const page = (id: string, spec: Spec): SearchDocument => make(id, 'page', spec);

export const documents: SearchDocument[] = [
  // ---------------------------------------------------------------- React
  doc('docs:react/use-effect', {
    title: 'useEffect: synchronizing with effects',
    description: 'Run side effects after render and clean them up correctly.',
    content:
      'The useEffect hook lets a component synchronize with an external system such as a timer, a subscription, or the network. React runs the effect after render. List every reactive value in the dependency array, otherwise the effect reads stale values. Return a cleanup function from the effect to unsubscribe, clear timers, or abort requests; React calls the cleanup before the next run and when the component unmounts. Fetching data in an effect needs an ignore flag or an AbortController to avoid race conditions.',
    code: 'useEffect(() => { const id = setInterval(tick, 1000); return () => clearInterval(id); }, []);',
    tags: ['react', 'hooks'],
    headings: headings(
      'Basic usage',
      'The dependency array',
      'Cleanup functions',
      'Fetching data in effects',
      'Common pitfalls',
    ),
  }),
  doc('docs:react/use-state', {
    title: 'useState: component state',
    description: 'Declare state variables and update them safely.',
    content:
      'useState returns the current state and a setter. Updating state schedules a re-render. When the next state depends on the previous one, pass an updater function. Never mutate objects or arrays in state; copy them with the spread syntax. Pass a function to useState for an expensive lazy initial state.',
    code: 'const [count, setCount] = useState(0); setCount((c) => c + 1);',
    tags: ['react', 'hooks'],
    headings: headings(
      'Declaring state',
      'Updating objects and arrays',
      'Functional updates',
      'Lazy initial state',
    ),
  }),
  doc('docs:react/use-memo', {
    title: 'useMemo and useCallback',
    description: 'Skip expensive recalculations and keep callbacks stable between renders.',
    content:
      'useMemo caches the result of an expensive calculation until its dependencies change. useCallback caches a function definition so that memoized children do not re-render. Memoization has a cost; measure before you add it everywhere.',
    code: 'const sorted = useMemo(() => sortItems(items), [items]); const onSave = useCallback(() => save(id), [id]);',
    tags: ['react', 'hooks', 'performance'],
    headings: headings(
      'Memoizing expensive calculations',
      'Stable callbacks with useCallback',
      'When not to memoize',
    ),
  }),
  doc('docs:react/react-query', {
    title: 'Server state with @tanstack/react-query',
    description: 'Fetch, cache, and update server state in React applications.',
    content:
      'TanStack Query manages server state: data that lives on a server and is shared by many components. Install @tanstack/react-query and wrap the app in a QueryClientProvider. useQuery fetches and caches data by query key; useMutation updates data on the server. Caching server state avoids duplicate requests, and cache invalidation refetches stale queries after a mutation. The devtools show every query and its cache state.',
    code: "npm install @tanstack/react-query\nconst { data } = useQuery({ queryKey: ['todos'], queryFn: fetchTodos });",
    tags: ['react', 'data-fetching'],
    headings: headings(
      'Installation',
      'Queries with useQuery',
      'Mutations',
      'Cache invalidation',
      'Devtools',
    ),
  }),
  doc('docs:react/context', {
    title: 'Sharing state with React context',
    description: 'Pass data deeply without prop drilling.',
    content:
      'Context lets you share state between components without passing props through every level, known as prop drilling. Create a context with createContext, provide a value high in the tree, and read it with useContext. Split contexts or memoize the value to avoid unnecessary re-renders.',
    code: 'const ThemeContext = createContext("light"); const theme = useContext(ThemeContext);',
    tags: ['react'],
    headings: headings('createContext', 'Providing a value', 'useContext', 'Avoiding re-renders'),
  }),

  // ---------------------------------------------------------------- Node.js
  doc('docs:node/fs-promises', {
    title: 'Reading and writing files with node:fs/promises',
    description: 'Promise-based file system APIs in Node.js.',
    content:
      'Import readFile and writeFile from node:fs/promises to work with files using async and await. For large files, use createReadStream from node:fs instead of loading everything into memory. fs.watch reports file changes. Errors carry a code such as ENOENT when a file does not exist or EACCES when permission is denied.',
    code: "import { readFile } from 'node:fs/promises';\nconst text = await readFile('config.json', 'utf8');",
    tags: ['node', 'filesystem'],
    headings: headings(
      'readFile and writeFile',
      'Streams for large files',
      'Watching files',
      'Error codes',
    ),
  }),
  doc('docs:node/streams', {
    title: 'Node.js streams and backpressure',
    description: 'Process data piece by piece with readable and writable streams.',
    content:
      'Streams process data in chunks instead of buffering everything. A readable stream such as createReadStream produces data; a writable stream consumes it. Use pipeline() to connect streams and handle errors. Streams handle backpressure in Node.js by pausing the readable side when the writable buffer is full; write() returns false until the drain event.',
    code: "import { pipeline } from 'node:stream/promises';\nawait pipeline(createReadStream('in.log'), gzip, createWriteStream('in.log.gz'));",
    tags: ['node', 'streams'],
    headings: headings(
      'Readable streams',
      'Writable streams',
      'pipeline()',
      'Handling backpressure',
    ),
  }),
  doc('docs:node/event-loop', {
    title: 'The Node.js event loop',
    description: 'How timers, I/O callbacks, and microtasks are scheduled.',
    content:
      'The event loop runs callbacks in phases: timers, pending callbacks, poll, check, and close. setTimeout callbacks run in the timers phase and setImmediate callbacks in the check phase. process.nextTick queues a callback before other microtasks, so overusing it can starve I/O. CPU-heavy synchronous code blocks the event loop and delays every request.',
    code: "setImmediate(() => console.log('check'));\nprocess.nextTick(() => console.log('nextTick'));",
    tags: ['node', 'performance'],
    headings: headings(
      'Phases',
      'setImmediate vs setTimeout',
      'process.nextTick',
      'Blocking the event loop',
    ),
  }),
  doc('docs:node/worker-threads', {
    title: 'CPU-bound work with worker_threads',
    description: 'Run JavaScript in parallel threads in Node.js.',
    content:
      'The worker_threads module runs CPU-bound JavaScript on separate threads so the event loop stays responsive. Create a Worker with a script, exchange messages with postMessage, and share memory with SharedArrayBuffer and Atomics. Set resourceLimits to cap the heap size of each worker.',
    code: "import { Worker } from 'node:worker_threads';\nconst worker = new Worker('./task.js', { resourceLimits: { maxOldGenerationSizeMb: 256 } });",
    tags: ['node', 'concurrency'],
    headings: headings(
      'Creating a Worker',
      'Message passing',
      'SharedArrayBuffer',
      'Resource limits',
    ),
  }),
  doc('docs:node/env-vars', {
    title: 'Environment variables and process.env',
    description: 'Configure Node.js applications with environment variables.',
    content:
      'Read configuration from process.env so the same build runs in every environment. Load a local .env file during development with the --env-file flag. Validate required variables at startup and fail fast with a clear message instead of crashing later.',
    code: 'node --env-file=.env server.js\nconst port = Number(process.env.PORT ?? 3000);',
    tags: ['node', 'configuration'],
    headings: headings('Reading variables', '.env files', 'Validation at startup'),
  }),

  // ---------------------------------------------------------------- TypeScript
  doc('docs:typescript/generics', {
    title: 'TypeScript generics',
    description: 'Write reusable, type-safe functions and components.',
    content:
      'Generics let a function or type work with many types while keeping type safety. Constrain a type parameter with extends, give it a default, and infer it from arguments. Generic React components accept a type parameter for their props.',
    code: 'function first<T>(items: T[]): T | undefined { return items[0]; }',
    tags: ['typescript'],
    headings: headings(
      'Generic functions',
      'Constraints with extends',
      'Default type parameters',
      'Generic React components',
    ),
  }),
  doc('docs:typescript/tsconfig', {
    title: 'Configuring tsconfig.json',
    description: 'Compiler options that matter for modern TypeScript projects.',
    content:
      'tsconfig.json controls the TypeScript compiler. Enable strict mode for safer code. Set module and moduleResolution to NodeNext for Node.js packages. Use paths for import aliases and project references to split a large codebase.',
    code: '{ "compilerOptions": { "strict": true, "module": "NodeNext", "moduleResolution": "NodeNext" } }',
    tags: ['typescript', 'configuration'],
    headings: headings(
      'Strict mode',
      'module and moduleResolution',
      'Path aliases',
      'Project references',
    ),
  }),
  doc('docs:typescript/utility-types', {
    title: 'Utility types: Partial, Pick, Omit, Record',
    description: 'Transform existing types instead of rewriting them.',
    content:
      'Partial makes every property optional. Pick and Omit select or remove properties. Record maps keys to a value type. ReturnType and Parameters extract types from functions.',
    code: 'type Draft = Partial<Post>; type Summary = Pick<Post, "id" | "title">;',
    tags: ['typescript'],
    headings: headings('Partial<T>', 'Pick and Omit', 'Record<K, V>', 'ReturnType and Parameters'),
  }),
  doc('docs:typescript/narrowing', {
    title: 'Type narrowing and type guards',
    description: 'Refine union types safely at runtime.',
    content:
      'TypeScript narrows a union type after checks with typeof, instanceof, and in. Discriminated unions use a shared literal property such as kind. A user-defined type guard returns a type predicate. Assigning the remaining value to never makes a switch statement exhaustive.',
    code: 'function isString(value: unknown): value is string { return typeof value === "string"; }',
    tags: ['typescript'],
    headings: headings(
      'typeof and instanceof',
      'Discriminated unions',
      'User-defined type guards',
      'Exhaustiveness with never',
    ),
  }),

  // ---------------------------------------------------------------- Tooling
  doc('docs:tooling/vite-config', {
    title: 'Configuring Vite with vite.config.ts',
    description: 'Aliases, environment variables, and build output in Vite.',
    content:
      'Vite reads vite.config.ts from the project root. Export the configuration with defineConfig for type checking. Add resolve aliases for short import paths. Variables prefixed with VITE_ are exposed to client code through import.meta.env. Configure build.outDir to change the output directory.',
    code: "import { defineConfig } from 'vite';\nexport default defineConfig({ resolve: { alias: { '@': '/src' } } });",
    tags: ['vite', 'tooling', 'configuration'],
    headings: headings('defineConfig', 'Aliases', 'Environment variables in Vite', 'Build output'),
  }),
  doc('docs:tooling/eslint', {
    title: 'Linting with ESLint flat config',
    description: 'Set up eslint.config.js with typescript-eslint.',
    content:
      'ESLint 9 and later use a flat config file named eslint.config.js. Add typescript-eslint for type-aware rules such as no-floating-promises. Ignore build output with an ignores entry and run eslint in CI to block regressions.',
    code: "import tseslint from 'typescript-eslint';\nexport default tseslint.config(tseslint.configs.recommended);",
    tags: ['tooling', 'linting'],
    headings: headings('eslint.config.js', 'typescript-eslint', 'Ignoring files', 'Running in CI'),
  }),
  doc('docs:tooling/prettier', {
    title: 'Formatting code with Prettier',
    description: 'Consistent formatting with .prettierrc and format on save.',
    content:
      'Prettier formats code so reviews focus on behavior. Put options such as singleQuote and printWidth in .prettierrc. Enable format on save in your editor. Use eslint-config-prettier to turn off ESLint rules that conflict with Prettier.',
    code: '{ "singleQuote": true, "printWidth": 100 }',
    tags: ['tooling', 'formatting'],
    headings: headings('.prettierrc options', 'Format on save', 'Prettier and ESLint together'),
  }),
  doc('docs:tooling/package-json', {
    title: 'Understanding package.json',
    description: 'Fields every Node.js package needs.',
    content:
      'package.json describes a package: its name, version, entry points, scripts, and dependencies. The exports field defines which files consumers may import. Put build tools in devDependencies and runtime libraries in dependencies. Libraries that integrate with a host framework declare peerDependencies.',
    code: '{ "name": "my-lib", "type": "module", "exports": { ".": "./dist/index.js" } }',
    tags: ['node', 'tooling'],
    headings: headings(
      'name and version',
      'exports and main',
      'scripts',
      'dependencies vs devDependencies',
      'peerDependencies',
    ),
  }),
  doc('docs:tooling/pnpm-workspaces', {
    title: 'Monorepos with pnpm workspaces',
    description: 'Manage several packages in one repository with pnpm.',
    content:
      'List workspace packages in pnpm-workspace.yaml. Reference local packages with the workspace: protocol so they are linked instead of downloaded. Run a script in selected packages with --filter. Catalogs keep dependency versions consistent across packages.',
    code: 'packages:\n  - packages/*\n\npnpm --filter @acme/web build',
    tags: ['pnpm', 'tooling', 'monorepo'],
    headings: headings(
      'pnpm-workspace.yaml',
      'The workspace protocol',
      'Filtering commands',
      'Catalogs',
    ),
  }),

  // ---------------------------------------------------------------- Git
  doc('docs:git/rebase', {
    title: 'Interactive rebase with git rebase -i',
    description: 'Clean up history before opening a pull request.',
    content:
      'git rebase -i opens a todo list of commits. Mark commits with squash or fixup to squash several commits into one, or reword to change a message. When a conflict stops the rebase, fix the files, stage them, and run git rebase --continue. git rebase --abort returns to the original state.',
    code: 'git rebase -i HEAD~5',
    tags: ['git'],
    headings: headings(
      'Squashing commits',
      'Rewording messages',
      'Resolving conflicts during a rebase',
      'Aborting a rebase',
    ),
  }),
  doc('docs:git/bisect', {
    title: 'Finding regressions with git bisect',
    description: 'Binary search through history to find the commit that introduced a bug.',
    content:
      'git bisect helps you find the commit that introduced a bug by binary search. Mark a known good commit and a bad commit, then test each commit git checks out. git bisect run automates the search with a test script. Finish with git bisect reset.',
    code: 'git bisect start\ngit bisect bad HEAD\ngit bisect good v1.4.0\ngit bisect run npm test',
    tags: ['git', 'debugging'],
    headings: headings('Starting a bisect', 'Automating with git bisect run', 'Ending the session'),
  }),
  doc('docs:git/hooks', {
    title: 'Git hooks for pre-commit checks',
    description: 'Run linters and tests before commits are created.',
    content:
      'Git runs hook scripts at points in its workflow. A pre-commit hook can run the linter on staged files; a commit-msg hook can enforce a message format. Hooks live in .git/hooks, so share them through a tracked directory and core.hooksPath.',
    code: 'git config core.hooksPath .githooks',
    tags: ['git', 'tooling'],
    headings: headings('pre-commit', 'commit-msg', 'Sharing hooks'),
  }),

  // ---------------------------------------------------------------- Containers
  doc('docs:docker/compose', {
    title: 'Local development with Docker Compose',
    description: 'Run an application and its services with compose.yaml.',
    content:
      'Docker Compose starts several containers from one compose.yaml file. Define services for the app, the database, and a cache, and connect them on a shared network. Named volumes keep database data between restarts. A healthcheck lets dependent services wait until the database is ready.',
    code: 'services:\n  db:\n    image: postgres:17\n    healthcheck:\n      test: ["CMD", "pg_isready"]',
    tags: ['docker', 'devops'],
    headings: headings('compose.yaml', 'Services and networks', 'Volumes', 'Healthchecks'),
  }),
  doc('docs:docker/multi-stage', {
    title: 'Smaller images with multi-stage Dockerfile builds',
    description: 'Separate build tools from the runtime image.',
    content:
      'A multi-stage Dockerfile builds the application in one stage and copies only the output into a slim runtime stage. List node_modules and other local files in .dockerignore to keep the build context small. Order instructions so that dependency installation is cached between builds.',
    code: 'FROM node:22 AS build\nRUN npm ci && npm run build\nFROM node:22-slim\nCOPY --from=build /app/dist ./dist',
    tags: ['docker', 'devops'],
    headings: headings('The build stage', 'The runtime stage', '.dockerignore', 'Caching layers'),
  }),
  doc('docs:k8s/probes', {
    title: 'Kubernetes liveness and readiness probes',
    description: 'Tell Kubernetes when to restart a container and when to send it traffic.',
    content:
      'Kubernetes uses a liveness probe to decide when to restart a container and a readiness probe to decide when a pod can receive traffic. A startup probe protects slow-starting applications from being killed early. Tune initialDelaySeconds, periodSeconds, and timeoutSeconds for your service.',
    code: 'livenessProbe:\n  httpGet:\n    path: /healthz\n    port: 8080',
    tags: ['kubernetes', 'devops'],
    headings: headings('Liveness probes', 'Readiness probes', 'Startup probes', 'Tuning timeouts'),
  }),
  doc('docs:k8s/configmaps', {
    title: 'ConfigMaps and Secrets in Kubernetes',
    description: 'Inject configuration and credentials into pods.',
    content:
      'Kubernetes ConfigMaps hold non-secret configuration and Secrets hold credentials. Mount them as files or expose them as environment variables. Rotating a secret updates mounted files automatically, but environment variables need a pod restart.',
    code: 'kubectl create configmap app-config --from-file=config.yaml',
    tags: ['kubernetes', 'devops', 'configuration'],
    headings: headings('Creating a ConfigMap', 'Mounting as files', 'Secrets', 'Rotating secrets'),
  }),

  // ---------------------------------------------------------------- HTTP and security
  doc('docs:http/caching', {
    title: 'HTTP caching with Cache-Control and ETag',
    description: 'Make browsers and CDNs reuse responses safely.',
    content:
      'Cache-Control directives tell browsers and CDNs how long to keep a response. An ETag lets clients revalidate with If-None-Match and receive 304 Not Modified. Serve fingerprinted assets with max-age and immutable. stale-while-revalidate serves a cached response while fetching a fresh one in the background.',
    code: 'Cache-Control: public, max-age=31536000, immutable',
    tags: ['http', 'performance', 'caching'],
    headings: headings(
      'Cache-Control directives',
      'ETag and If-None-Match',
      'Immutable assets',
      'stale-while-revalidate',
    ),
  }),
  doc('docs:http/cors', {
    title: 'Cross-origin requests and CORS',
    description: 'Allow browsers to call your API from another origin.',
    content:
      'Browsers block cross-origin requests unless the server allows them with CORS headers. Simple requests are sent directly. Other requests trigger a preflight OPTIONS request that checks the method and headers first. Access-Control-Allow-Origin lists the allowed origin; requests with credentials need an explicit origin, never a wildcard.',
    code: 'Access-Control-Allow-Origin: https://app.example.dev',
    tags: ['http', 'security'],
    headings: headings(
      'Simple requests',
      'Preflight requests',
      'Access-Control-Allow-Origin',
      'Credentials',
    ),
  }),
  doc('docs:security/jwt', {
    title: 'JSON Web Tokens for authentication',
    description: 'Structure, signing, expiry, and storage of JWTs.',
    content:
      'A JSON Web Token has a header, a payload, and a signature. Verify the signature and the expiry on every request. Keep access tokens short-lived and use refresh tokens to obtain new ones. Store tokens in HttpOnly cookies rather than localStorage to reduce the impact of XSS.',
    code: 'jwt.verify(token, publicKey, { algorithms: ["RS256"] });',
    tags: ['security', 'authentication'],
    headings: headings(
      'Token structure',
      'Signing and verification',
      'Expiry and refresh tokens',
      'Storing tokens in the browser',
    ),
  }),
  doc('docs:security/csp', {
    title: 'Content Security Policy',
    description: 'Restrict where scripts, workers, and other resources can load from.',
    content:
      'A Content Security Policy header limits which sources the browser may load. script-src with nonces blocks injected scripts. worker-src controls Web Worker scripts. Start with Content-Security-Policy-Report-Only to find violations before enforcing.',
    code: "Content-Security-Policy: script-src 'self' 'nonce-r4nd0m'; worker-src 'self'",
    tags: ['security', 'http'],
    headings: headings('script-src and nonces', 'worker-src', 'Report-only mode'),
  }),
  doc('docs:security/xss', {
    title: 'Preventing cross-site scripting (XSS)',
    description: 'Escape output and avoid injecting untrusted HTML.',
    content:
      'Cross-site scripting happens when untrusted input is rendered as HTML or script. Frameworks escape text by default. dangerouslySetInnerHTML bypasses that protection, so only use it with sanitized HTML. Trusted Types make unsafe DOM sinks fail at runtime.',
    code: '<div>{userInput}</div>',
    tags: ['security', 'react'],
    headings: headings(
      'Escaping output',
      'dangerouslySetInnerHTML',
      'Sanitizing HTML',
      'Trusted Types',
    ),
  }),

  // ---------------------------------------------------------------- Data
  doc('docs:db/postgres-indexes', {
    title: 'PostgreSQL indexes',
    description: 'Choose the right index type and verify it with EXPLAIN ANALYZE.',
    content:
      'PostgreSQL uses B-tree indexes by default for equality and range queries. GIN indexes speed up JSONB containment and full-text queries. A partial index covers only the rows a query needs. Run EXPLAIN ANALYZE to confirm that the planner uses the index.',
    code: "CREATE INDEX CONCURRENTLY idx_orders_open ON orders (created_at) WHERE status = 'open';",
    tags: ['postgresql', 'database', 'performance'],
    headings: headings(
      'B-tree indexes',
      'GIN indexes for JSONB',
      'Partial indexes',
      'EXPLAIN ANALYZE',
    ),
  }),
  doc('docs:db/migrations', {
    title: 'Database migrations',
    description: 'Evolve a schema safely with versioned migrations.',
    content:
      'Migrations change the database schema in small, versioned steps that run in order. Every migration should be reversible or have a documented rollback. Zero-downtime migrations add columns first, backfill data, and remove old columns only after the application stops using them.',
    code: 'ALTER TABLE users ADD COLUMN display_name text;',
    tags: ['database', 'postgresql'],
    headings: headings('Writing migrations', 'Rolling back', 'Zero-downtime migrations'),
  }),
  doc('docs:db/redis-caching', {
    title: 'Caching with Redis',
    description: 'Cache-aside, expiration, and invalidation with Redis.',
    content:
      'With the cache-aside pattern the application reads Redis first and falls back to the database on a miss. Set a TTL so entries expire. Cache invalidation is the hard part: delete or update keys when the underlying data changes.',
    code: "await redis.set(key, JSON.stringify(user), 'EX', 300);",
    tags: ['redis', 'caching', 'database'],
    headings: headings('The cache-aside pattern', 'Expiration with TTL', 'Cache invalidation'),
  }),

  // ---------------------------------------------------------------- CSS
  doc('docs:css/grid', {
    title: 'CSS Grid layout',
    description: 'Two-dimensional layouts with grid-template-columns and grid areas.',
    content:
      'CSS Grid places items in rows and columns. grid-template-columns with repeat(auto-fit, minmax(16rem, 1fr)) creates a responsive grid without media queries. Named grid areas describe a layout visually. Subgrid lets nested items align to the parent grid.',
    code: '.cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr)); gap: 1rem; }',
    tags: ['css', 'layout'],
    headings: headings('grid-template-columns', 'Grid areas', 'auto-fit and minmax', 'Subgrid'),
  }),
  doc('docs:css/flexbox', {
    title: 'Flexbox alignment',
    description: 'Align items in one dimension.',
    content:
      'Flexbox lays out items in a row or a column. justify-content distributes space on the main axis and align-items aligns items on the cross axis. flex-grow and flex-shrink decide how items share extra space. The gap property adds spacing between items.',
    code: '.toolbar { display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; }',
    tags: ['css', 'layout'],
    headings: headings('justify-content', 'align-items', 'flex-grow and flex-shrink', 'Gap'),
  }),
  doc('docs:css/custom-properties', {
    title: 'CSS custom properties for theming',
    description: 'Theme a site with variables, including dark mode.',
    content:
      'Custom properties are CSS variables that cascade. Define theme colors on :root and override them for dark mode inside a prefers-color-scheme media query. Cascade layers keep theme rules below component overrides.',
    code: ':root { --color-bg: white; } @media (prefers-color-scheme: dark) { :root { --color-bg: #111; } }',
    tags: ['css', 'theming'],
    headings: headings(
      'Defining variables',
      'Dark mode with prefers-color-scheme',
      'Cascade layers',
    ),
  }),

  // ---------------------------------------------------------------- Testing
  doc('docs:testing/vitest', {
    title: 'Unit testing with Vitest',
    description: 'Fast unit tests with mocking, snapshots, and coverage.',
    content:
      'Vitest runs unit tests with a Jest-compatible API. Mock modules with vi.mock and spy on functions with vi.fn. Snapshot testing records output and fails when it changes. Enable coverage to find untested code.',
    code: "vi.mock('./api', () => ({ fetchUser: vi.fn() }));",
    tags: ['testing', 'javascript'],
    headings: headings(
      'Writing tests',
      'Mocking modules with vi.mock',
      'Snapshot testing',
      'Coverage',
    ),
  }),
  doc('docs:testing/playwright', {
    title: 'End-to-end testing with Playwright',
    description: 'Run tests in real browsers with reliable locators.',
    content:
      'Playwright runs end-to-end tests in Chromium, Firefox, and WebKit, so you test in the browser your users run. Locators find elements by role or text. Auto-waiting removes most manual sleeps. Record a trace to debug failed tests in CI.',
    code: "await page.getByRole('button', { name: 'Save' }).click();",
    tags: ['testing', 'browser'],
    headings: headings('Locators', 'Auto-waiting', 'Fixtures', 'Tracing failed tests'),
  }),

  // ---------------------------------------------------------------- Other languages
  doc('docs:python/venv', {
    title: 'Python virtual environments',
    description: 'Isolate dependencies per project with venv.',
    content:
      'Create a virtual environment with python -m venv .venv and activate it before installing packages. Record dependencies in requirements.txt with pip freeze and install them with pip install -r requirements.txt.',
    code: 'python -m venv .venv\nsource .venv/bin/activate\npip install -r requirements.txt',
    tags: ['python'],
    headings: headings(
      'Creating a venv',
      'Activating the environment',
      'requirements.txt',
      'pip freeze',
    ),
  }),
  doc('docs:rust/ownership', {
    title: 'Rust ownership and borrowing',
    description: 'Moves, references, and lifetimes.',
    content:
      'Every Rust value has a single owner, and assigning it moves ownership. References borrow a value without taking ownership; you can have many shared references or one mutable reference. Lifetimes describe how long references are valid, and the borrow checker enforces these rules at compile time.',
    code: "fn longest<'a>(a: &'a str, b: &'a str) -> &'a str { if a.len() > b.len() { a } else { b } }",
    tags: ['rust'],
    headings: headings('Moves', 'References and borrowing', 'Lifetimes', 'The borrow checker'),
  }),
  doc('docs:go/goroutines', {
    title: 'Goroutines and channels in Go',
    description: 'Concurrency with goroutines, channels, and sync.WaitGroup.',
    content:
      'Start a goroutine with the go keyword. Channels pass values between goroutines; buffered channels accept a fixed number of values without a receiver. select waits on several channel operations. Use sync.WaitGroup to wait for a group of goroutines to finish.',
    code: 'var wg sync.WaitGroup\nwg.Add(1)\ngo func() { defer wg.Done(); work() }()\nwg.Wait()',
    tags: ['go', 'concurrency'],
    headings: headings(
      'Starting goroutines',
      'Buffered channels',
      'select statements',
      'sync.WaitGroup',
    ),
  }),
  doc('docs:cpp/smart-pointers', {
    title: 'Smart pointers in C++',
    description: 'Manage ownership with std::unique_ptr and std::shared_ptr.',
    content:
      'Modern C++ code avoids raw new and delete. std::unique_ptr owns an object exclusively and frees it automatically. std::shared_ptr uses reference counting for shared ownership, and std::weak_ptr breaks reference cycles. Create them with std::make_unique and std::make_shared.',
    code: 'auto widget = std::make_unique<Widget>(42);',
    tags: ['c++'],
    headings: headings(
      'std::unique_ptr',
      'std::shared_ptr',
      'std::weak_ptr',
      'make_unique and make_shared',
    ),
  }),
  doc('docs:dotnet/async', {
    title: 'Async and await in C# and .NET',
    description: 'Task-based asynchronous programming in .NET.',
    content:
      'C# async methods return Task or ValueTask and use await to wait without blocking a thread. Library code can call ConfigureAwait(false) to avoid capturing the synchronization context. Pass a CancellationToken so callers can cancel long operations.',
    code: 'public async Task<User> LoadAsync(int id, CancellationToken ct) => await repo.FindAsync(id, ct).ConfigureAwait(false);',
    tags: ['c#', '.net'],
    headings: headings('Task and ValueTask', 'ConfigureAwait', 'Cancellation tokens'),
  }),

  // ---------------------------------------------------------------- APIs and operations
  doc('docs:graphql/schema', {
    title: 'Designing a GraphQL schema',
    description: 'Types, queries, mutations, pagination, and batching.',
    content:
      'A GraphQL schema defines types and the fields clients can request. Queries read data and mutations change it. Use connections with cursors for pagination. Resolving a list field per item causes N+1 queries; batch them with DataLoader.',
    code: 'type Query { posts(first: Int, after: String): PostConnection! }',
    tags: ['graphql', 'api'],
    headings: headings(
      'Types and fields',
      'Queries and mutations',
      'Pagination with connections',
      'N+1 queries and DataLoader',
    ),
  }),
  doc('docs:api/rest-pagination', {
    title: 'Paginating REST APIs',
    description: 'Offset and cursor pagination for HTTP APIs.',
    content:
      'Offset pagination is simple but slows down and skips items when data changes. Cursor pagination returns an opaque cursor that points to the next page and stays stable under inserts. Link headers tell clients where the next page is.',
    code: 'GET /orders?limit=50&cursor=eyJpZCI6MTIzfQ',
    tags: ['api', 'http'],
    headings: headings('Offset pagination', 'Cursor pagination', 'Link headers'),
  }),
  doc('docs:api/rate-limiting', {
    title: 'Rate limiting APIs',
    description: 'Protect services with token buckets and sliding windows.',
    content:
      'Rate limiting protects an API from overload and abuse. A token bucket refills at a steady rate and allows short bursts. Fixed windows are simple, while sliding windows smooth the edges. Respond with 429 Too Many Requests and a Retry-After header so clients know when to try again.',
    code: 'HTTP/1.1 429 Too Many Requests\nRetry-After: 30',
    tags: ['api', 'http', 'security'],
    headings: headings('Token bucket', 'Fixed and sliding windows', 'The Retry-After header'),
  }),
  doc('docs:observability/logging', {
    title: 'Structured logging',
    description: 'Machine-readable logs with levels and correlation IDs.',
    content:
      'Structured logging writes each log entry as JSON so it can be searched and aggregated. Use log levels consistently: debug, info, warn, and error. Attach a correlation ID to every log line of a request to follow it across services.',
    code: 'logger.info({ requestId, userId }, "order created");',
    tags: ['observability', 'node'],
    headings: headings('JSON logs', 'Log levels', 'Correlation IDs'),
  }),

  // ---------------------------------------------------------------- Blog posts
  post('blog:2024/migrating-to-esm', {
    title: 'Migrating a library to ESM-only',
    description: 'What I learned dropping CommonJS from a JavaScript library.',
    content:
      'I moved a small JavaScript library from dual CommonJS and ESM builds to ESM-only. Node.js 22 can load ES modules with require(esm), which removed the main reason for the dual build. Publishing one format simplified the exports map and removed a class of dual-package bugs.',
    tags: ['javascript', 'node', 'modules'],
    headings: headings('Why ESM', 'require(esm) in Node 22', 'Dual packages', 'Lessons learned'),
    authors: ['Jonas Berg'],
    publishedAt: '2024-03-12T00:00:00.000Z',
  }),
  post('blog:2024/debugging-memory-leaks', {
    title: 'Debugging memory leaks in Node.js',
    description: 'Heap snapshots helped me find a leak in a long-running service.',
    content:
      'Our service grew its heap until it crashed every few days. I took heap snapshots an hour apart and compared them in Chrome DevTools. The memory leak came from event listeners added on every request and never removed. Closures that capture large objects are another common cause.',
    tags: ['node', 'debugging', 'performance'],
    headings: headings('Heap snapshots', 'Common leak patterns', 'Closures and event listeners'),
    publishedAt: '2024-06-20T00:00:00.000Z',
  }),
  post('blog:2025/monorepo-lessons', {
    title: 'Lessons from moving to a monorepo',
    description: 'Six months with pnpm workspaces and shared tooling.',
    content:
      'We moved four repositories into one monorepo managed with pnpm workspaces. Shared lint and TypeScript configuration removed drift between projects. CI got slower until we only built affected packages. Versioning packages together kept releases simple.',
    tags: ['pnpm', 'monorepo', 'tooling'],
    headings: headings('Why we moved', 'Shared configuration', 'Keeping CI fast', 'Versioning'),
    authors: ['Jonas Berg'],
    publishedAt: '2025-01-15T00:00:00.000Z',
  }),
  post('blog:2025/useeffect-mistakes', {
    title: 'Five useEffect mistakes I keep seeing',
    description: 'Common useEffect bugs in code reviews and how to fix them.',
    content:
      'Most useEffect bugs I see in code review fall into five groups. Missing dependencies make effects read stale values. Setting state unconditionally inside an effect causes infinite loops. Fetching without cancellation causes race conditions when responses arrive out of order. Forgetting cleanup leaks subscriptions and timers. And many effects should not exist at all because the value can be computed during render.',
    tags: ['react', 'hooks'],
    headings: headings(
      'Missing dependencies',
      'Infinite loops',
      'Race conditions when fetching',
      'Forgetting cleanup',
      'You might not need an effect',
    ),
    publishedAt: '2025-04-02T00:00:00.000Z',
  }),
  post('blog:2023/postgres-full-text', {
    title: 'Full-text search in PostgreSQL',
    description: 'tsvector, tsquery, and ranking without an external search service.',
    content:
      'PostgreSQL has built-in full-text search. Convert documents to a tsvector and queries to a tsquery, then rank matches with ts_rank. A GIN index on the tsvector column keeps searches fast as the table grows.',
    code: "SELECT title, ts_rank(search, query) FROM posts, to_tsquery('english', 'index & tuning') query WHERE search @@ query;",
    tags: ['postgresql', 'search'],
    headings: headings('tsvector and tsquery', 'Ranking with ts_rank', 'GIN indexes'),
    publishedAt: '2023-09-10T00:00:00.000Z',
  }),
  post('blog:2025/static-site-search', {
    title: 'Adding search to a static site',
    description: 'Build-time indexes and client-side search without a server.',
    content:
      'A static site can still have fast search. Build the search index at build time, ship it as a static file, and run queries in a Web Worker so typing stays smooth. Keep the index and the bundle small by storing only what results need.',
    tags: ['search', 'static-sites', 'performance'],
    headings: headings(
      'Building an index at build time',
      'Searching in a Web Worker',
      'Keeping the bundle small',
    ),
    publishedAt: '2025-08-30T00:00:00.000Z',
  }),

  // ---------------------------------------------------------------- Projects
  project('projects:tiny-router', {
    title: 'tiny-router: a 2 KB client-side router',
    description: 'A small TypeScript router built on the History API.',
    content:
      'tiny-router is a client-side router for small single-page apps. It uses the History API, supports nested routes and route parameters, and has no dependencies.',
    code: "router.on('/posts/:id', ({ params }) => renderPost(params.id));",
    tags: ['typescript', 'routing', 'open-source'],
  }),
  project('projects:pg-migrate-lite', {
    title: 'pg-migrate-lite: SQL migrations for PostgreSQL',
    description: 'A minimal migration runner for PostgreSQL written in TypeScript.',
    content:
      'pg-migrate-lite runs plain SQL migration files against PostgreSQL in order and records applied versions in a table. It supports dry runs and rolling back the last migration from the command line.',
    code: 'npx pg-migrate-lite up --dry-run',
    tags: ['postgresql', 'cli', 'open-source'],
  }),
  project('projects:dotfiles', {
    title: 'dotfiles: shell and editor configuration',
    description: 'My zsh, Neovim, and git configuration.',
    content:
      'These dotfiles configure zsh, Neovim, and git on a new machine with one install script. The Neovim setup uses a small set of plugins for language servers and fuzzy finding.',
    tags: ['zsh', 'neovim', 'git'],
  }),
  project('projects:weather-cli', {
    title: 'weather-cli: forecasts in your terminal',
    description: 'A Go command-line tool that prints the weather forecast.',
    content:
      'weather-cli prints a seven-day forecast in the terminal. It is written in Go, caches responses for ten minutes, and supports metric and imperial units.',
    code: 'weather-cli --city Lisbon --units metric',
    tags: ['go', 'cli'],
  }),

  // ---------------------------------------------------------------- Pages
  page('pages:about', {
    title: 'About me',
    description: 'Backend developer writing about Node.js, Go, and PostgreSQL.',
    content:
      'I am a backend developer. I build APIs with Node.js and Go, store data in PostgreSQL, and write here about the problems I solve at work.',
    tags: [],
  }),
  page('pages:uses', {
    title: 'Uses',
    description: 'The hardware and software I use every day.',
    content:
      'I write code in Neovim inside a terminal, run services locally with Docker, and manage JavaScript dependencies with pnpm. My laptop runs Linux.',
    tags: [],
  }),
  // ---------------------------------------------------------------- Added at the M1 review
  // Code identifiers vs file paths: the API page uses only `parseArgs`; the project page
  // lists only the file `src/utils/parse-args.ts`.
  doc('docs:node/cli-arguments', {
    title: 'Parsing command-line arguments',
    description: 'Read flags and positional arguments with util.parseArgs.',
    content:
      'Node.js ships parseArgs in node:util, so small command-line tools do not need a dependency. Declare each option with its type and an optional short alias, then read values and positionals from the result. Set strict to reject unknown flags.',
    code: "import { parseArgs } from 'node:util';\nconst { values } = parseArgs({ options: { verbose: { type: 'boolean', short: 'v' } } });",
    tags: ['node', 'cli'],
    headings: headings('Declaring options', 'Positional arguments', 'Strict mode'),
  }),
  project('projects:cli-starter', {
    title: 'cli-starter: a template for Node.js command-line tools',
    description: 'Project layout for small TypeScript CLIs.',
    content:
      'The template keeps argument handling in src/utils/parse-args.ts, commands in src/commands, and the entry point in src/index.ts. Tests run with Vitest and releases are published from CI.',
    tags: ['typescript', 'cli', 'open-source'],
  }),
  doc('docs:web/fetch', {
    title: 'Fetch API and XMLHttpRequest',
    description: 'Making HTTP requests from the browser.',
    content:
      'The Fetch API replaces XMLHttpRequest for most HTTP requests in the browser. fetch returns a Promise for the Response; read the body with response.json(). Cancel a request by passing the signal of an AbortController. XMLHttpRequest is still needed for upload progress events.',
    code: "const controller = new AbortController();\nconst response = await fetch('/api/items', { signal: controller.signal });",
    tags: ['browser', 'http', 'javascript'],
    headings: headings(
      'fetch basics',
      'Cancelling with AbortController',
      'When XMLHttpRequest is still useful',
    ),
  }),
  // Unicode and non-Latin text.
  doc('docs:i18n/russian', {
    title: 'Интернационализация приложения',
    description: 'Перевод интерфейса и форматирование дат.',
    content:
      'Интернационализация начинается с выноса строк интерфейса в файлы переводов. Для форматирования дат и чисел используйте Intl.DateTimeFormat и Intl.NumberFormat.',
    tags: ['i18n'],
    headings: headings('Файлы переводов', 'Форматирование дат'),
  }),
  doc('docs:i18n/greek', {
    title: 'Λογισμικό ανοιχτού κώδικα',
    description: 'Άδειες χρήσης και συνεισφορές.',
    content:
      'Το λογισμικό ανοιχτού κώδικα διανέμεται με άδεια που επιτρέπει τη χρήση, την τροποποίηση και την αναδιανομή του κώδικα.',
    tags: ['open-source'],
  }),
  doc('docs:i18n/hindi', {
    title: 'खोज इंजन कैसे काम करता है',
    description: 'इंडेक्स और रैंकिंग का परिचय।',
    content:
      'खोज इंजन पहले दस्तावेज़ों का इंडेक्स बनाता है। फिर हर प्रश्न के लिए मिलते-जुलते दस्तावेज़ों को रैंकिंग के क्रम में लौटाता है।',
    tags: ['search'],
  }),
  doc('docs:i18n/french', {
    title: 'Rédiger un résumé technique',
    description: 'Structurer une note de conception claire.',
    content:
      'Un bon résumé technique présente le problème, la décision et ses conséquences. Évitez le jargon inutile et donnez des exemples concrets.',
    tags: ['writing'],
  }),
  doc('docs:i18n/japanese', {
    title: '全文検索の仕組み',
    description: '転置インデックスの基本。',
    content: '全文検索エンジンは転置インデックスを使って、単語から文書をすばやく見つけます。',
    tags: ['search'],
  }),
  page('pages:now', {
    title: 'Now',
    description: 'What I am working on this month.',
    content: 'This month I am rewriting the search on this site and learning Rust in the evenings.',
    tags: [],
  }),
];

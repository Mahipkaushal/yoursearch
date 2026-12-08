import type { Heading, SearchDocument } from '@yoursearch/core';

/**
 * Sample corpus for the M1 playground: a small fictional developer site. All text was
 * written for this example. It covers natural-language questions, code identifiers
 * (camelCase, snake_case, PascalCase acronyms), file names, package names, headings
 * with anchors, and accented text.
 *
 * To add a document, append a `doc(...)`, `post(...)`, or `note(...)` call below.
 * Ids must be unique. See README.md for the field reference.
 */

/** GitHub-style anchors: lowercase, punctuation removed, spaces to dashes. */
function headings(...texts: string[]): Heading[] {
  return texts.map((text) => ({
    depth: 2,
    text,
    anchor: text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s_-]/gu, '')
      .trim()
      .replace(/\s+/g, '-'),
  }));
}

interface Spec {
  readonly title: string;
  readonly description?: string;
  readonly content: string;
  readonly code?: string;
  readonly tags: string[];
  readonly headings?: Heading[];
  readonly publishedAt?: string;
}

function make(type: string, path: string, spec: Spec): SearchDocument {
  return {
    id: path,
    type,
    title: spec.title,
    ...(spec.description === undefined ? {} : { description: spec.description }),
    content: spec.content,
    ...(spec.code === undefined ? {} : { code: spec.code }),
    url: `/${path}`,
    tags: spec.tags,
    headings: spec.headings ?? [],
    authors: [{ name: 'Playground Author' }],
    ...(spec.publishedAt === undefined ? {} : { publishedAt: spec.publishedAt }),
    language: 'en',
    source: {
      sourceId: 'playground',
      adapter: 'playground',
      format: 'markdown',
      location: `${path}.md`,
      contentHash: path,
    },
  };
}

const doc = (path: string, spec: Spec): SearchDocument => make('doc', path, spec);
const post = (path: string, spec: Spec): SearchDocument => make('post', path, spec);
const note = (path: string, spec: Spec): SearchDocument => make('note', path, spec);

export const sampleDocuments: SearchDocument[] = [
  // ------------------------------------------------------------------ React
  doc('guides/react-query', {
    title: 'Managing server state in React with TanStack Query',
    description: 'Fetch, cache, and update server state with @tanstack/react-query.',
    content:
      'Server state lives on a remote server and is shared with other users, so it can go stale while the page is open. Install @tanstack/react-query and wrap the app in a QueryClientProvider. The useQuery hook takes a queryKey and a queryFn; the queryKey identifies the cached data, and every component that asks for the same key shares one request. Stale queries are refetched in the background when the window regains focus. Use useMutation to change data on the server, then invalidate the affected queries so they refetch.',
    code: "const { data, isPending } = useQuery({ queryKey: ['todos'], queryFn: fetchTodos });",
    tags: ['react', 'data-fetching'],
    headings: headings('Installation', 'Query keys', 'Caching and stale time', 'Mutations'),
  }),
  doc('guides/use-effect', {
    title: 'Synchronizing with useEffect',
    description: 'Run side effects after render and clean them up.',
    content:
      'The useEffect hook synchronizes a React component with an external system such as a timer, a subscription, or a WebSocket. List every reactive value in the dependency array. Return a cleanup function to unsubscribe, clear timers, or abort a request; React calls the cleanup before the effect runs again and when the component unmounts. If you only need data from the server, a data-fetching library is usually simpler than an effect.',
    code: 'useEffect(() => { const id = setInterval(tick, 1000); return () => clearInterval(id); }, []);',
    tags: ['react', 'hooks'],
    headings: headings('The dependency array', 'Cleanup functions', 'Fetching data in effects'),
  }),
  doc('guides/use-state', {
    title: 'Local component state with useState',
    content:
      'useState returns the current state and a setter. Calling the setter schedules a re-render. When the next state depends on the previous one, pass an updater function. Pass a function as the initial state to compute an expensive value only once. Keep state local to the component that uses it, and lift it up only when siblings need to share it.',
    code: 'const [count, setCount] = useState(0); setCount((c) => c + 1);',
    tags: ['react', 'hooks'],
    headings: headings('Updating state', 'Lazy initial state', 'Lifting state up'),
  }),
  doc('guides/server-components', {
    title: 'React Server Components',
    content:
      'Server Components render on the server and send their output to the browser without shipping their code. They can read files or query a database directly, but they cannot hold client state or use effects. Mark interactive parts with the "use client" directive; those Client Components can use useState and useEffect as usual.',
    tags: ['react', 'rendering'],
    headings: headings('What runs where', 'The use client directive'),
  }),

  // ---------------------------------------------------------------- Tooling
  doc('tooling/vite-config', {
    title: 'Configuring Vite with vite.config.ts',
    description: 'Aliases, environment variables, and plugins in vite.config.ts.',
    content:
      'Vite reads vite.config.ts from the project root. Export the configuration with defineConfig for type checking. Add path aliases under resolve.alias, and keep them in sync with the paths in tsconfig.json. Only variables prefixed with VITE_ are exposed to client code through import.meta.env.',
    code: "import { defineConfig } from 'vite';\nexport default defineConfig({ resolve: { alias: { '@': '/src' } } });",
    tags: ['vite', 'tooling'],
    headings: headings('defineConfig', 'Path aliases', 'Environment variables'),
  }),
  doc('tooling/tsconfig', {
    title: 'tsconfig.json options for libraries',
    content:
      'Turn on strict in tsconfig.json for new code. For packages published as ES modules, set module and moduleResolution to NodeNext so imports resolve the way Node.js resolves them. Enable declaration and declarationMap so consumers get types and go-to-definition.',
    tags: ['typescript', 'tooling'],
    headings: headings('strict', 'moduleResolution', 'Declaration files'),
  }),
  doc('tooling/eslint-flat-config', {
    title: 'Linting with the ESLint flat config',
    content:
      'ESLint 9 and later read eslint.config.js instead of .eslintrc.json. The flat config is an array of configuration objects; later entries override earlier ones. typescript-eslint adds type-aware rules such as no-floating-promises, which catches forgotten awaits.',
    tags: ['eslint', 'tooling'],
    headings: headings('Migrating from .eslintrc.json', 'Type-aware rules'),
  }),
  post('blog/pnpm-monorepo', {
    title: 'Moving a monorepo to pnpm workspaces',
    content:
      'We listed every package in pnpm-workspace.yaml and replaced relative version ranges with the workspace:* protocol in package.json. pnpm links workspace packages instead of copying them, and its strict node_modules layout surfaced three undeclared dependencies that npm had hidden.',
    tags: ['pnpm', 'monorepo', 'tooling'],
    publishedAt: '2026-03-14T00:00:00Z',
  }),

  // ------------------------------------------------------------------ Node.js
  doc('node/streams', {
    title: 'Node.js streams and backpressure',
    content:
      'Readable streams produce data and Writable streams consume it. When a writable cannot keep up, write() returns false; stop writing and wait for the drain event, or let pipeline() handle backpressure for you. Import pipeline from node:stream/promises so errors and cleanup propagate through every stage.',
    code: "await pipeline(createReadStream('in.log'), createGzip(), createWriteStream('in.log.gz'));",
    tags: ['node', 'streams'],
    headings: headings('Readable and writable streams', 'Handling backpressure', 'pipeline()'),
  }),
  post('blog/fetch-timeouts', {
    title: 'Timing out fetch requests with AbortController',
    content:
      'XMLHttpRequest had a timeout property; fetch does not. Pass AbortSignal.timeout(5000) as the signal option, or create an AbortController when the user can also cancel the request. An aborted fetch rejects with an AbortError, which you should not report as a failure.',
    code: 'const res = await fetch(url, { signal: AbortSignal.timeout(5000) });',
    tags: ['javascript', 'http'],
    publishedAt: '2026-05-02T00:00:00Z',
  }),
  doc('packages/lodash-debounce', {
    title: 'Debouncing search input with lodash.debounce',
    content:
      'lodash.debounce delays a function until the input has been quiet for a given time, so a search box sends one request after the user stops typing instead of one per keystroke. Call cancel() when the component unmounts so a pending call does not fire later.',
    code: 'const search = debounce((q) => runSearch(q), 150);',
    tags: ['javascript', 'performance'],
    headings: headings('Leading and trailing calls', 'Cancelling a pending call'),
  }),

  // -------------------------------------------------------- Git and databases
  doc('git/interactive-rebase', {
    title: 'Interactive rebase: squashing commits',
    content:
      'Run git rebase -i with the commit before the first one you want to change. Mark commits as squash or fixup to fold them into the commit above. If a conflict stops the rebase, fix the files, stage them, and run git rebase --continue.',
    tags: ['git'],
    headings: headings('Squashing commits', 'Resolving conflicts during a rebase'),
  }),
  doc('db/postgres-indexes', {
    title: 'PostgreSQL indexes: B-tree, GIN, and partial indexes',
    content:
      'A B-tree index serves equality and range queries. GIN indexes serve jsonb containment and full-text search. A partial index covers only the rows matching a WHERE clause, which keeps it small. Build indexes on busy tables with CREATE INDEX CONCURRENTLY to avoid blocking writes.',
    tags: ['postgresql', 'database'],
    headings: headings('B-tree indexes', 'GIN indexes', 'Partial indexes'),
  }),
  post('blog/python-snake-case', {
    title: 'Naming in Python: snake_case functions and __init__.py',
    content:
      'Python functions and variables use snake_case, such as get_user_by_id, while classes use PascalCase. A package directory needs an __init__.py file only for regular packages; namespace packages can omit it.',
    code: 'def get_user_by_id(user_id: int) -> User: ...',
    tags: ['python'],
    publishedAt: '2026-01-20T00:00:00Z',
  }),

  // ------------------------------------------------------------------- Notes
  note('notes/dark-mode', {
    title: 'Dark mode with CSS custom properties',
    content:
      'Define colors as custom properties on :root and override them inside a prefers-color-scheme: dark media query. Components then read var(--color-text) and never need to know which theme is active.',
    tags: ['css'],
    headings: headings('Theme tokens', 'Respecting the system setting'),
  }),
  note('notes/unicode-normalization', {
    title: 'Unicode normalization: why café is not always café',
    content:
      'The same visible text can be stored as different code points: é can be one precomposed character or e followed by a combining accent. Normalize with String.prototype.normalize("NFC") before comparing strings. Search engines often also fold accents, so a search for cafe or naive still finds café and naïve.',
    tags: ['unicode', 'javascript'],
  }),
];

/**
 * The journey of a user of the published packages, in real browsers (M5 S4; M5 planning review
 * section 5.D, J-1 to J-5). Needs the checked tarballs, registry access, and Playwright's
 * Chromium, Firefox, and WebKit:
 *
 *   pnpm build:publish                      replaces the development `dist` folders
 *   node scripts/check-packages.ts --contents-only --out <dir>
 *   node scripts/consumer-journey.ts --from <dir>
 *   ... --lane <id>                         only one lane: react-19, react-18, pnpm, or
 *                                           getting-started
 *
 * Each lane is a fresh project in the system temporary directory, outside the repository. It
 * installs the seven tarballs (compared with their recorded digests first) and exact pins of
 * React and Vite, then builds an index of Markdown, MDX, and JSON content with the installed
 * CLI. The pages are in fixtures/consumer-journey/.
 *
 *   react-19   npm; Vite production build in three browsers, `vite dev` and the page without a
 *              bundler in Chromium
 *   react-18   npm; Vite production build in three browsers
 *   pnpm       pnpm with strict peers and its isolated layout; Vite production build in Chromium
 *   getting-started   docs/guide/getting-started.md, step by step (M5 S5, criterion E.2): every
 *              command and file of that page, in order, in an empty folder. Chromium searches
 *              the page while `npx vite` runs, and again in the production build
 *
 * The production builds and the page without a bundler come from a plain static server that
 * sends a strict Content-Security-Policy. `vite dev` serves itself, with its default
 * configuration.
 *
 * Third-party packages are installed without their install scripts and only in versions that are
 * at least 7 days old (TECHNICAL_DECISIONS TD-02). Lanes install at the same time; the browsers
 * run one after the other, because parallel ones slow each other into false timeouts.
 */
import { exec, spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { chromium, expect, firefox, webkit, type Browser, type Page } from '@playwright/test';

import { serve, STRICT_CSP } from '../examples/basic/scripts/serve.ts';
import { CONSUMER_PINS, recordedTarballs, runCli } from './check-packages.ts';
import { guideSteps } from './guide-steps.ts';
import { isMain } from './main-module.ts';
import { option } from './release-common.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pages = join(root, 'fixtures', 'consumer-journey');
const run = promisify(exec);
const within = expect.configure({ timeout: 15_000 });

const BROWSERS = { chromium, firefox, webkit } as const;
type BrowserName = keyof typeof BROWSERS;
const ALL: readonly BrowserName[] = ['chromium', 'firefox', 'webkit'];

/** The version the repository uses (examples/documentation). */
const VITE = '8.4.0';
const RELEASE_AGE_DAYS = 7;

interface Lane {
  readonly id: string;
  readonly manager: 'npm' | 'pnpm';
  readonly react: string;
  readonly browsers: readonly BrowserName[];
  /** Also check `vite dev` and the page without a bundler. */
  readonly extras: boolean;
}

const LANES: readonly Lane[] = [
  { id: 'react-19', manager: 'npm', react: CONSUMER_PINS.react, browsers: ALL, extras: true },
  // The repository's React 18.3 pin (packages/ui/e2e/react-18).
  { id: 'react-18', manager: 'npm', react: '18.3.1', browsers: ALL, extras: false },
  {
    id: 'pnpm',
    manager: 'pnpm',
    react: CONSUMER_PINS.react,
    browsers: ['chromium'],
    extras: false,
  },
];

const GETTING_STARTED = 'getting-started';

/** What a user names in their package.json. The other packages arrive as dependencies. */
const DIRECT = ['yoursearch', '@yoursearch/ui', '@yoursearch/runtime-browser'];

/** One query for each source of the content that `runCli` writes. */
const SEARCHES = [
  { source: 'Markdown', query: 'install', title: 'Install' },
  { source: 'MDX', query: 'theme', title: 'Theming' },
  { source: 'JSON', query: 'raw byte', title: 'Raw byte error' },
] as const;

/** Only packages that are old enough (TECHNICAL_DECISIONS TD-02), without their install scripts. */
const installOptions = (): string => {
  const before = new Date(Date.now() - RELEASE_AGE_DAYS * 24 * 60 * 60 * 1000).toISOString();
  return `--no-audit --no-fund --ignore-scripts --before=${before}`;
};

const fileSpec = (path: string): string => `file:${path.replaceAll('\\', '/')}`;

async function sh(command: string, cwd: string): Promise<string> {
  try {
    return (await run(command, { cwd, maxBuffer: 64 * 1024 * 1024 })).stdout;
  } catch (error) {
    const { stdout = '', stderr = '' } = error as { stdout?: string; stderr?: string };
    throw new Error(`${command} failed:\n${stdout}${stderr}`, { cause: error });
  }
}

/** A new project with the packages installed, as the lane's package manager does it. */
async function install(
  lane: Lane,
  project: string,
  tarballs: ReadonlyMap<string, string>,
): Promise<void> {
  mkdirSync(project, { recursive: true });
  const file = (name: string): string => fileSpec(tarballs.get(name) ?? '');
  // npm takes the packages that a user does not name from here too: before the first release the
  // registry has none of them. For pnpm, overrides do the same without making them importable.
  const named = lane.manager === 'npm' ? [...tarballs.keys()] : DIRECT;
  const manifest = {
    name: `consumer-${lane.id}`,
    private: true,
    type: 'module',
    dependencies: {
      ...Object.fromEntries(named.map((name) => [name, file(name)])),
      react: lane.react,
      'react-dom': lane.react,
      vite: VITE,
    },
  };
  if (lane.manager === 'npm') {
    writeFileSync(join(project, 'package.json'), JSON.stringify(manifest, null, 2));
    await sh(`npm install ${installOptions()}`, project);
    return;
  }
  const { packageManager } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
    packageManager: string;
  };
  writeFileSync(
    join(project, 'package.json'),
    JSON.stringify({ ...manifest, packageManager }, null, 2),
  );
  writeFileSync(
    join(project, 'pnpm-workspace.yaml'),
    // JSON is YAML.
    JSON.stringify({
      minimumReleaseAge: RELEASE_AGE_DAYS * 24 * 60,
      strictPeerDependencies: true,
      overrides: Object.fromEntries([...tarballs.keys()].map((name) => [name, file(name)])),
    }),
  );
  await sh('pnpm install --ignore-scripts', project);
}

/** Collects what a page reports as an error, and every request it makes. */
async function openPage(
  browser: Browser,
  url: string,
): Promise<{ page: Page; errors: string[]; requests: string[] }> {
  const page = await browser.newPage();
  const errors: string[] = [];
  const requests: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  page.context().on('request', (request) => requests.push(request.url()));
  await page.goto(url);
  return { page, errors, requests };
}

/** The search ran in a Web Worker on a verified index, and nothing was reported as an error. */
async function expectWorker(
  page: Page,
  url: string,
  errors: readonly string[],
  requests: readonly string[],
): Promise<void> {
  const state = page.locator('#state');
  await within(state).toHaveAttribute('data-status', 'ready');
  await within(state).toHaveAttribute('data-execution', 'worker');
  await within(state).toHaveAttribute('data-integrity', 'verified');
  expect(page.workers(), 'running Workers').toHaveLength(1);
  expect(errors, 'errors reported by the page').toEqual([]);
  const { origin } = new URL(url);
  const foreign = requests.filter((item) => /^https?:/.test(item) && !item.startsWith(origin));
  expect(foreign, 'requests to other origins').toEqual([]);
}

async function searchWithReact(browser: Browser, url: string, react: string): Promise<void> {
  const { page, errors, requests } = await openPage(browser, url);
  const state = page.locator('#state');
  await within(state).toHaveAttribute('data-react', react);
  await within(state).toHaveAttribute('data-status', 'idle');
  expect(
    requests.filter((item) => item.includes('/yoursearch/')),
    'index requests before the search is opened',
  ).toEqual([]);

  await page.locator('.ys-dialog-trigger').click();
  const input = page.locator('.ys-input');
  const titles = page.locator('.ys-result-title');
  // base.css hides the label visually, theme.css sets the tokens: both arrived.
  await within(page.locator('.ys-label')).toHaveCSS('position', 'absolute');
  for (const { query, title } of SEARCHES) {
    await input.fill(query);
    await within(titles).toHaveText([title]);
  }
  await within(page.locator('.ys-highlight').first()).toHaveCSS('font-weight', /^[6-9]00$/);
  await expectWorker(page, url, errors, requests);

  await input.press('ArrowDown');
  await input.press('Enter');
  await within(state).toHaveAttribute('data-selected', '/errors/E_RAW');
  await within(page.locator('.ys-dialog')).toBeHidden();
  expect(errors, 'errors reported by the page').toEqual([]);
  await page.close();
}

async function searchWithoutBundler(browser: Browser, url: string): Promise<void> {
  const { page, errors, requests } = await openPage(browser, url);
  for (const { query, title } of SEARCHES) {
    await page.locator('#q').fill(query);
    await within(page.locator('#results li')).toHaveText([title]);
  }
  await expectWorker(page, url, errors, requests);
  await page.close();
}

/** Serve a folder as a static host would, with a strict policy. */
async function withStatic(dir: string, use: (url: string) => Promise<void>): Promise<void> {
  const server = await serve({ dir, headers: { 'content-security-policy': STRICT_CSP } });
  try {
    await use(`${server.origin}/`);
  } finally {
    await server.close();
  }
}

/** Start the project's own `vite` (dev server) and stop it afterwards. */
async function withViteDev(project: string, use: (url: string) => Promise<void>): Promise<void> {
  // Vite's own file, not `npx vite`: stopping npx would leave Vite running on Windows.
  const bin = join(project, 'node_modules', 'vite', 'bin', 'vite.js');
  const child = spawn(process.execPath, [bin, '--host', '127.0.0.1', '--port', '0'], {
    cwd: project,
    env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: undefined },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const exited = new Promise<void>((done) =>
    child.once('exit', () => {
      done();
    }),
  );
  let output = '';
  try {
    const url = await new Promise<string>((done, fail) => {
      const timer = setTimeout(() => {
        fail(new Error(`no address from vite:\n${output}`));
      }, 30_000);
      const read = (chunk: Buffer): void => {
        output += chunk.toString('utf8');
        const found = /http:\/\/127\.0\.0\.1:\d+\//.exec(output)?.[0];
        if (found === undefined) return;
        clearTimeout(timer);
        done(found);
      };
      child.stdout.on('data', read);
      child.stderr.on('data', read);
      child.once('error', fail);
      child.once('exit', () => {
        fail(new Error(`vite stopped:\n${output}`));
      });
    });
    await use(url);
  } finally {
    child.kill();
    await exited;
  }
}

/**
 * An `npm install` line of the guide, with the packages under test: our packages come from the
 * tarballs, and the others in the pinned versions. npm takes the packages that ours depend on
 * from the tarballs too, because before the first release the registry has none of them.
 */
function installLine(command: string, tarballs: ReadonlyMap<string, string>): string {
  const pins: Readonly<Record<string, string>> = { ...CONSUMER_PINS, vite: VITE };
  const words = command.split(' ').slice(2);
  const specs = words.map((word) => {
    if (word.startsWith('--')) return word;
    const tarball = tarballs.get(word);
    if (tarball !== undefined) return `"${fileSpec(tarball)}"`;
    if (pins[word] === undefined) throw new Error(`no pinned version of ${word}: ${command}`);
    return `${word}@${pins[word]}`;
  });
  const implied = [...tarballs.keys()].filter((name) => !words.includes(name));
  const files = implied.map((name) => `"${fileSpec(tarballs.get(name) ?? '')}"`);
  return ['npm install', installOptions(), ...specs, ...files].join(' ');
}

/** What the guide says the reader sees: Ctrl+K, a word, a result, and its page after Enter. */
async function searchAsInGuide(browser: Browser, url: string): Promise<void> {
  const { page, errors, requests } = await openPage(browser, url);
  const trigger = page.locator('.ys-dialog-trigger');
  // The shortcut works once its label is there (it appears after the page has mounted).
  await within(trigger.locator('.ys-shortcut')).toBeVisible();
  expect(
    requests.filter((item) => item.includes('/yoursearch/')),
    'index requests before the search is opened',
  ).toEqual([]);
  await page.keyboard.press('ControlOrMeta+k');
  await page.locator('.ys-input').fill('dark');
  await within(page.locator('.ys-result-title')).toHaveText(['Theming']);
  await within.poll(() => page.workers().length).toBe(1);
  expect(errors, 'errors reported by the page').toEqual([]);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.waitForURL('**/docs/theming#dark-mode');
  await page.close();
}

/** Follow docs/guide/getting-started.md in an empty folder. */
async function followGuide(
  project: string,
  tarballs: ReadonlyMap<string, string>,
  chromiumBrowser: () => Promise<Browser>,
): Promise<void> {
  mkdirSync(project, { recursive: true });
  const text = readFileSync(join(root, 'docs', 'guide', `${GETTING_STARTED}.md`), 'utf8');
  let searched = 0;
  for (const step of guideSteps(text)) {
    if (step.kind === 'file') {
      const file = join(project, step.path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, step.content);
    } else if (step.command.startsWith('npm install ')) {
      await sh(installLine(step.command, tarballs), project);
    } else if (step.command === 'npx vite') {
      await withViteDev(project, async (url) => {
        await searchAsInGuide(await chromiumBrowser(), url);
      });
      searched++;
    } else {
      // Never fetch a package that the guide did not install.
      const output = await sh(step.command.replace(/^npx /, 'npx --no-install '), project);
      if (step.command.includes(' query ')) {
        expect(output, step.command).toContain('/docs/theming#dark-mode');
      }
      if (step.command === 'npx vite build') {
        await withStatic(join(project, 'dist'), async (url) => {
          await searchAsInGuide(await chromiumBrowser(), url);
        });
        searched++;
      }
    }
  }
  expect(searched, 'pages searched').toBe(2);
}

async function main(): Promise<void> {
  const from = option('from');
  if (from === undefined) throw new Error('--from <dir> is required (see the header)');
  const only = option('lane');
  const lanes = LANES.filter((lane) => only === undefined || lane.id === only);
  const guide = only === undefined || only === GETTING_STARTED;
  if (lanes.length === 0 && !guide) throw new Error(`no lane ${only}`);
  const { version } = JSON.parse(
    readFileSync(join(root, 'packages', 'core', 'package.json'), 'utf8'),
  ) as { version: string };
  const tarballs = recordedTarballs(resolve(from), version);

  const base = mkdtempSync(join(tmpdir(), 'ys-consumer-journey-'));
  const problems: string[] = [];
  const attempt = async (what: string, step: () => Promise<void>): Promise<boolean> => {
    const started = performance.now();
    try {
      await step();
      console.log(`${what}: ok (${((performance.now() - started) / 1000).toFixed(1)} s)`);
      return true;
    } catch (error) {
      problems.push(`${what}: ${error instanceof Error ? error.message : String(error)}`);
      console.log(`${what}: FAILED`);
      return false;
    }
  };

  const browsers = new Map<BrowserName, Browser>();
  try {
    const installed = await Promise.all(
      lanes.map((lane) =>
        attempt(`${lane.id}: ${lane.manager} install`, () =>
          install(lane, join(base, lane.id), tarballs),
        ),
      ),
    );
    const browserFor = async (name: BrowserName): Promise<Browser> => {
      const browser = browsers.get(name) ?? (await BROWSERS[name].launch());
      browsers.set(name, browser);
      return browser;
    };

    for (const lane of lanes.filter((_, index) => installed[index])) {
      const project = join(base, lane.id);
      const built = await attempt(`${lane.id}: index and Vite build`, async () => {
        // Not npx for pnpm: on Windows it cannot start what pnpm installed.
        const runner = lane.manager === 'npm' ? 'npx --no-install' : 'pnpm exec';
        const found = runCli(project, version, runner);
        if (found.length > 0) throw new Error(found.join('\n'));
        cpSync(join(pages, 'vite'), project, { recursive: true });
        cpSync(
          join(root, 'examples', 'basic', 'static', 'favicon.svg'),
          join(project, 'public', 'favicon.svg'),
        );
        await sh(`${runner} vite build`, project);
      });
      if (!built) continue;

      await withStatic(join(project, 'dist'), async (url) => {
        for (const name of lane.browsers) {
          await attempt(`${lane.id}: production build in ${name}`, async () => {
            await searchWithReact(await browserFor(name), url, lane.react);
          });
        }
      });
      if (!lane.extras) continue;

      await attempt(`${lane.id}: vite dev in chromium`, () =>
        withViteDev(project, async (url) => {
          await searchWithReact(await browserFor('chromium'), url, lane.react);
        }),
      );
      await attempt(`${lane.id}: no bundler in chromium`, async () => {
        const site = join(base, 'no-bundler');
        cpSync(join(pages, 'no-bundler'), site, { recursive: true });
        cpSync(join(project, 'public'), site, { recursive: true });
        cpSync(
          join(project, 'node_modules', '@yoursearch', 'runtime-browser', 'dist', 'standalone'),
          join(site, 'runtime'),
          { recursive: true },
        );
        await withStatic(site, async (url) => {
          await searchWithoutBundler(await browserFor('chromium'), url);
        });
      });
    }

    if (guide) {
      await attempt('getting-started: every step of the guide', () =>
        followGuide(join(base, GETTING_STARTED), tarballs, () => browserFor('chromium')),
      );
    }
  } finally {
    for (const browser of browsers.values()) await browser.close();
    rmSync(base, { recursive: true, force: true, maxRetries: 5 });
  }
  if (problems.length > 0) {
    console.error(`consumer-journey: ${String(problems.length)} problem(s):`);
    for (const problem of problems) console.error(`  ${problem}`);
    process.exit(1);
  }
  console.log(
    only === undefined ? 'consumer-journey: all lanes ok' : `consumer-journey: lane ${only} ok`,
  );
}

if (isMain(import.meta.url)) {
  await main();
}

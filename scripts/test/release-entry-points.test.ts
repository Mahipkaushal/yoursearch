/**
 * Runs the release checks as programs, the way the maintainer and the workflows start them: what
 * they print, their exit code, and what they do not do after a failure. Each run is a real
 * `node scripts/<name>.ts` in a git clone of its own, with a stand-in for npm, a local
 * repository in the place of GitHub, and recorded answers in the place of the network. The
 * clone holds the scripts as they are; only its two pinned trust files are the test ones.
 */
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  digestTarballs,
  expectedRelease,
  REGISTRY_OPTIONS,
  RELEASE_ORDER,
  RELEASE_WORKFLOW,
  tarballName,
  type ReleaseDigests,
} from '../release-common.ts';
import { releaseTarball } from './helpers/release.ts';
import { TestSigstore, type Evidence, type Forgery } from './helpers/sigstore.ts';
import { TestRepository } from './helpers/tuf.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const base = mkdtempSync(join(tmpdir(), 'ys-entry-points-'));
const at = (...parts: string[]): string => join(base, ...parts);
/** The clone from which the scripts run. It has no node_modules. */
const verifier = at('verifier');

/** Slow machines start processes slowly, and tests that run at the same time share the limit. */
const TIMEOUT = 180_000;
const VERSION = '0.1.0';
const RUN = 1234;
const FIRST_LOG_INDEX = 4_000_000_000;
const stageId = (index: number): string => `00000000-0000-4000-8000-00000000000${String(index)}`;

const gitEnvironment = {
  GIT_CONFIG_GLOBAL: at('gitconfig'),
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'test',
  GIT_COMMITTER_EMAIL: 'test@example.com',
};
const git = (directory: string, ...args: string[]): string =>
  execFileSync('git', ['-C', directory, ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...gitEnvironment },
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();

const sigstore = new TestSigstore();
/** Commit ids, set once the clone exists. */
let reviewed = '';
let release = '';
let evidence: Evidence[] = [];
let digests: ReleaseDigests = { version: VERSION, packages: [] };
let tuf = new TestRepository(Buffer.alloc(0));

/** In the place of fetch: only recorded answers, and an error for any other address. */
const NETWORK = `
import { appendFileSync, readFileSync } from 'node:fs';
const answers = JSON.parse(readFileSync(process.env.TEST_ANSWERS, 'utf8'));
globalThis.fetch = async (url) => {
  const answer = answers[url];
  if (answer === undefined) throw new Error('no answer recorded for ' + url);
  if (answer.base64 !== undefined) return new Response(Buffer.from(answer.base64, 'base64'));
  return new Response(answer.text ?? '', { status: answer.status ?? 200 });
};
`;

/** In the place of npm and npx: logs every call and plays the registry and the CLI. */
const NPM = `
import { appendFileSync, copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const [program, ...args] = process.argv.slice(2);
const state = JSON.parse(readFileSync(process.env.TEST_NPM, 'utf8'));
if (process.env.GH_TOKEN) console.error('npm received GH_TOKEN');
appendFileSync(state.calls, [program, ...args].join(' ') + '\\n');
const command = args.slice(0, 2).join(' ');
if (program === 'npx') {
  const cli = args.slice(2);
  if (cli[0] === '--version') console.log(state.version);
  if (cli[0] === 'init') {
    writeFileSync('yoursearch.config.json', JSON.stringify({ $schema: 'package.json', sources: [] }));
  }
  if (cli[0] === 'query') console.log('Install Theming Raw byte error');
} else if (command === 'stage list') {
  console.log(JSON.stringify(state.staged[args[2]] ?? []));
} else if (command === 'stage download') {
  copyFileSync(state.tarballs[args[2]], 'staged.tgz');
} else if (args[0] === 'install') {
  writeFileSync('package-lock.json', JSON.stringify({ packages: state.installed }));
} else if (command !== 'audit signatures') {
  process.exit(1);
}
`;

interface Scenario {
  /** Forge the evidence of one package. */
  readonly forge?: { readonly index: number; readonly forgery: Forgery };
  /** Change the answers of the network, by address. */
  readonly answers?: (answers: Record<string, unknown>) => void;
  readonly npm?: (state: ReturnType<typeof npmState>) => void;
  readonly options?: Readonly<Record<string, string>>;
  readonly runAttempt?: number;
  /** The version in the digests of the release run. */
  readonly digestsVersion?: string;
  /** A repository in the place of GitHub's. */
  readonly github?: string;
  /** The clone to run from. */
  readonly clone?: string;
  readonly cwd?: string;
}

function npmState(calls: string) {
  return {
    calls,
    version: VERSION,
    staged: Object.fromEntries(
      RELEASE_ORDER.map((name, index) => [
        name,
        [{ id: stageId(index), packageName: name, version: VERSION, tag: 'latest' }],
      ]),
    ) as Record<string, unknown[]>,
    tarballs: Object.fromEntries(
      digests.packages.map(({ file }, index) => [stageId(index), at('tarballs', file)]),
    ) as Record<string, string>,
    installed: Object.fromEntries(
      digests.packages.map(({ name, integrity }) => [
        `node_modules/${name}`,
        { integrity, resolved: `https://registry.npmjs.org/${name}/-/file.tgz` },
      ]),
    ) as Record<string, { integrity: string; resolved: string }>,
  };
}

function networkAnswers(entries: readonly Evidence[]): Record<string, unknown> {
  const json = (value: unknown) => ({ text: JSON.stringify(value) });
  const answers: Record<string, unknown> = {
    [`https://api.github.com/repos/Mahipkaushal/yoursearch/actions/runs/${String(RUN)}`]: json({
      path: RELEASE_WORKFLOW,
      event: 'workflow_dispatch',
      head_branch: `v${VERSION}`,
      head_sha: release,
      status: 'completed',
      conclusion: 'success',
    }),
    'https://tuf-repo-cdn.sigstore.dev/2.root.json': { status: 404 },
  };
  for (const [file, text] of Object.entries(tuf.files)) {
    answers[`https://tuf-repo-cdn.sigstore.dev/${file}`] = { text };
  }
  for (const [index, name] of RELEASE_ORDER.entries()) {
    const { log, bundle } = entries[index] as Evidence;
    const item = digests.packages[index];
    const escaped = name.replace('/', '%2f');
    const tarball = `https://registry.npmjs.org/${name}/-/file.tgz`;
    answers[
      `https://rekor.sigstore.dev/api/v1/log/entries?logIndex=${String(FIRST_LOG_INDEX + index)}`
    ] = json(log);
    answers[`https://registry.npmjs.org/${escaped}`] = json({
      'dist-tags': { latest: VERSION },
      versions: { [VERSION]: { dist: { integrity: item?.integrity, tarball } } },
    });
    answers[tarball] = {
      base64: readFileSync(at('tarballs', item?.file ?? '')).toString('base64'),
    };
    answers[`https://registry.npmjs.org/-/npm/v1/attestations/${escaped}@${VERSION}`] = json({
      attestations: [{ predicateType: 'https://slsa.dev/provenance/v1', bundle }],
    });
  }
  return answers;
}

interface Result {
  readonly status: number | null;
  readonly output: string;
  /** What the script asked of npm and npx, in order. */
  readonly calls: readonly string[];
}

/** Run `node <args>` with the stand-ins. */
function node(
  args: readonly string[],
  cwd: string,
  environment: Record<string, string> = {},
): Promise<Omit<Result, 'calls'>> {
  const inherited = Object.entries(process.env).filter(
    ([name]) => !/^(?:path|gh_token|github_\w+|node_options|vitest\w*)$/i.test(name),
  );
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, {
      cwd,
      env: {
        ...Object.fromEntries(inherited),
        ...gitEnvironment,
        PATH: `${at('bin')}${delimiter}${process.env.PATH ?? ''}`,
        ...environment,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.setEncoding('utf8').on('data', (text: string) => (output += text));
    child.stderr.setEncoding('utf8').on('data', (text: string) => (output += text));
    child.on('error', reject);
    child.on('close', (status) => {
      resolve({ status, output: output.replaceAll('\r\n', '\n') });
    });
  });
}

/** At most this many programs at once, each of which starts npm's stand-in up to 14 times. */
let free = 4;
const waiting: Array<() => void> = [];
async function limited<T>(run: () => Promise<T>): Promise<T> {
  while (free === 0) await new Promise<void>((resolve) => waiting.push(resolve));
  free--;
  try {
    return await run();
  } finally {
    free++;
    waiting.shift()?.();
  }
}

let runs = 0;
/** Start one of the two verification scripts in a scenario that is correct unless changed. */
async function verify(
  script: 'verify-staged' | 'verify-published',
  scenario: Scenario = {},
): Promise<Result> {
  const work = at(`run-${String(runs++)}`);
  mkdirSync(work);
  const { forge } = scenario;
  const entries = evidence.map((item, index) =>
    forge?.index === index ? attest(index, forge.forgery) : item,
  );
  const answers = networkAnswers(entries);
  scenario.answers?.(answers);
  const calls = join(work, 'calls.txt');
  const state = npmState(calls);
  scenario.npm?.(state);
  const record = {
    version: VERSION,
    runId: RUN,
    runAttempt: scenario.runAttempt ?? 1,
    packages: RELEASE_ORDER.map((name, index) => ({
      name,
      stageId: stageId(index),
      logIndex: FIRST_LOG_INDEX + index,
    })),
  };
  const digestsVersion = scenario.digestsVersion ?? VERSION;
  const digestsFile = {
    version: digestsVersion,
    packages: digests.packages.map((item) => ({
      ...item,
      file: tarballName(item.name, digestsVersion),
    })),
  };
  const files = { answers, npm: state, digests: digestsFile, record };
  for (const [name, value] of Object.entries(files)) {
    writeFileSync(join(work, `${name}.json`), JSON.stringify(value));
  }
  const options: Record<string, string> = {
    commit: release,
    digests: join(work, 'digests.json'),
    ...(script === 'verify-staged'
      ? { verifier: reviewed, record: join(work, 'record.json') }
      : { version: VERSION, run: String(RUN) }),
    ...scenario.options,
  };
  const clone = scenario.clone ?? (script === 'verify-staged' ? verifier : at('published'));
  const result = await limited(() =>
    node(
      [
        '--import',
        pathToFileURL(at('network.mjs')).href,
        join(clone, 'scripts', `${script}.ts`),
        ...Object.entries(options).flatMap(([name, value]) => [`--${name}`, value]),
      ],
      scenario.cwd ?? work,
      {
        GH_TOKEN: 'the token of the workflow',
        TEST_ANSWERS: join(work, 'answers.json'),
        TEST_NPM: join(work, 'npm.json'),
        // GitHub's address leads to a local repository.
        GIT_CONFIG_COUNT: '1',
        GIT_CONFIG_KEY_0: `url.${pathToFileURL(at(scenario.github ?? 'github.git')).href}.insteadOf`,
        GIT_CONFIG_VALUE_0: 'https://github.com/Mahipkaushal/yoursearch',
      },
    ),
  );
  const lines = existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n') : [];
  return { ...result, calls: lines.map((line) => line.trim()) };
}

function attest(index: number, forgery: Forgery = {}): Evidence {
  const { name, integrity } = digests.packages[index] as ReleaseDigests['packages'][number];
  const sha512 = Buffer.from(integrity.slice('sha512-'.length), 'base64').toString('hex');
  return sigstore.attest(
    { name, version: VERSION, sha512 },
    expectedRelease(VERSION, release, RUN, 1),
    { logIndex: FIRST_LOG_INDEX + index, ...forgery },
  );
}

/** A copy of the "GitHub" repository, changed. */
function github(name: string, change: (directory: string) => void): string {
  git(base, 'clone', '--quiet', '--bare', at('github.git'), at(name));
  change(at(name));
  return name;
}

beforeAll(() => {
  // The clone: the real scripts, with the test's own trust data.
  const trusted = JSON.stringify(sigstore.trustJson);
  tuf = new TestRepository(Buffer.from(trusted));
  mkdirSync(verifier);
  cpSync(join(root, 'scripts'), join(verifier, 'scripts'), {
    recursive: true,
    filter: (source) => source !== join(root, 'scripts', 'test'),
  });
  writeFileSync(join(verifier, 'scripts', 'provenance', 'trusted-root.json'), trusted);
  writeFileSync(join(verifier, 'scripts', 'provenance', 'tuf-root.json'), tuf.root);
  writeFileSync(join(verifier, 'package.json'), '{"type":"module"}\n');
  writeFileSync(join(verifier, '.gitignore'), 'node_modules\n');
  writeFileSync(at('gitconfig'), '');
  git(verifier, 'init', '--quiet', '--initial-branch=main');
  git(verifier, 'add', '--all');
  git(verifier, 'commit', '--quiet', '-m', 'reviewed verifier');
  reviewed = git(verifier, 'rev-parse', 'HEAD');
  git(verifier, 'commit', '--quiet', '--allow-empty', '-m', 'release');
  release = git(verifier, 'rev-parse', 'HEAD');
  git(verifier, 'tag', '-a', `v${VERSION}`, '-m', `v${VERSION}`);
  git(base, 'clone', '--quiet', '--bare', verifier, at('github.git'));
  git(verifier, 'update-ref', 'refs/remotes/origin/main', release);
  git(verifier, 'switch', '--quiet', '--detach', reviewed);
  // verify-published also needs the installed dependencies, as in its workflow.
  git(base, 'clone', '--quiet', verifier, 'published');
  git(at('published'), 'update-ref', 'refs/remotes/origin/main', release);
  symlinkSync(join(root, 'node_modules'), at('published', 'node_modules'), 'junction');

  mkdirSync(at('tarballs'));
  for (const [index, name] of RELEASE_ORDER.entries()) {
    writeFileSync(at('tarballs', tarballName(name, VERSION)), releaseTarball(index, VERSION));
  }
  digests = digestTarballs(at('tarballs'), VERSION);
  evidence = RELEASE_ORDER.map((_, index) => attest(index));

  writeFileSync(at('network.mjs'), NETWORK);
  writeFileSync(at('npm.mjs'), NPM);
  mkdirSync(at('bin'));
  for (const program of ['npm', 'npx']) {
    const command = `"${process.execPath}" "${at('npm.mjs')}" ${program}`;
    writeFileSync(at('bin', program), `#!/bin/sh\nexec ${command} "$@"\n`);
    chmodSync(at('bin', program), 0o755);
    writeFileSync(at('bin', `${program}.cmd`), `@${command} %*\r\n`);
  }
}, TIMEOUT);

afterAll(() => {
  // Remove the links first, so that nothing behind them is touched.
  for (const link of [at('published', 'node_modules'), at('link'), at('repository')]) {
    rmSync(link, { force: true });
  }
  rmSync(base, { recursive: true, force: true, maxRetries: 5 });
}, TIMEOUT);

describe.concurrent('verify-staged.ts, as a program', { timeout: TIMEOUT }, () => {
  const expectBlocked = (result: Result, message: RegExp): void => {
    expect(result.output).toMatch(message);
    expect(result.output).not.toMatch(/passed every check/);
    expect(result.status).toBe(1);
  };
  /** Rejected before npm was asked anything. */
  const expectRefused = (result: Result, message: RegExp): void => {
    expectBlocked(result, message);
    expect(result.calls).toEqual([]);
  };

  it('passes, without installed dependencies, and prints what may be approved', async () => {
    const { status, output, calls } = await verify('verify-staged');
    expect(output).toMatch(/All seven staged packages of 0\.1\.0 passed every check\./);
    expect(status).toBe(0);
    expect(output).toContain(`commit ${release}`);
    expect(output).toContain(`commit ${reviewed}`);
    expect(output).toContain('yoursearch/actions/runs/1234/attempts/1');
    for (const [index, { name, integrity }] of digests.packages.entries()) {
      const block = output
        .slice(output.indexOf(`\n${name}: verified\n`))
        .split('\n')
        .slice(1, 5);
      expect(block).toEqual([
        `${name}: verified`,
        `  stage id   ${stageId(index)}`,
        `  integrity  ${integrity}`,
        `  log index  ${String(FIRST_LOG_INDEX + index)}, signed 2026-01-15T12:00:00.000Z`,
      ]);
    }
    // It reads, and only from the public registry.
    expect(calls).toEqual(
      RELEASE_ORDER.flatMap((name, index) => [
        `npm stage list ${name} --json ${REGISTRY_OPTIONS}`,
        `npm stage download ${stageId(index)} ${REGISTRY_OPTIONS}`,
      ]),
    );
  });

  it('exits with 1 when one of the seven is rejected', async () => {
    const forgery = { claims: { 23: undefined } };
    const result = await verify('verify-staged', { forge: { index: 3, forgery } });
    expectBlocked(result, /BLOCKED: approve none of the seven packages/);
    expect(result.output).toMatch(/@yoursearch\/indexing: REJECTED\n {2}identity: environment is/);
    expect(result.output.match(/: verified$/gm)).toHaveLength(6);
  });

  it('exits with 1 when the staged bytes, the staging, or the attempt is another one', async () => {
    const [bytes, staging, attempt] = await Promise.all([
      verify('verify-staged', {
        npm: (state) => {
          state.tarballs[stageId(2)] = state.tarballs[stageId(1)] ?? '';
        },
      }),
      verify('verify-staged', {
        npm: (state) => state.staged.yoursearch?.push({ id: stageId(9) }),
      }),
      verify('verify-staged', { runAttempt: 2 }),
    ]);
    expectBlocked(bytes, /the staged tarball is not the checked tarball/);
    expectBlocked(staging, /2 pending staged versions, expected exactly one/);
    expectBlocked(attempt, /identity: run is .*expected ".*attempts\/2"/);
  });

  it('refuses when Sigstore names another trusted root', async () => {
    const other = new TestRepository(Buffer.from('a newer trusted root'));
    const result = await verify('verify-staged', {
      answers: (answers) => {
        // Signed with the keys of the pinned metadata root.
        const { signed } = JSON.parse(other.files['3.targets.json'] ?? '') as {
          signed: Record<string, unknown>;
        };
        const same = new TestRepository(Buffer.alloc(0));
        Object.assign(same, { onlineKey: tuf.onlineKey });
        same.serve('targets', '3.targets.json', signed);
        answers['https://tuf-repo-cdn.sigstore.dev/3.targets.json'] = {
          text: same.files['3.targets.json'],
        };
      },
    });
    expectRefused(result, /Sigstore now serves another trusted root/);
  });

  it('refuses a run that is not the successful release run', async () => {
    const result = await verify('verify-staged', {
      answers: (answers) => {
        for (const [url, answer] of Object.entries(answers)) {
          if (!url.startsWith('https://api.github.com/')) continue;
          const { text } = answer as { text: string };
          answers[url] = { text: text.replace('"success"', '"failure"') };
        }
      },
    });
    expectRefused(result, /conclusion is failure, expected success/);
  });

  it('refuses a tag that is not on the commit the maintainer noted', async () => {
    const message =
      /refs\/tags\/v0\.1\.0 is [0-9a-f]{40} here and [0-9a-f]{40} on GitHub, expected/;
    const moved = github('moved.git', (directory) => {
      git(directory, 'tag', '--force', `v${VERSION}`, reviewed);
    });
    git(base, 'clone', '--quiet', at('github.git'), 'stale');
    git(at('stale'), 'tag', '--force', `v${VERSION}`, reviewed);
    git(at('stale'), 'switch', '--quiet', '--detach', reviewed);
    const [onGitHub, here, everywhere] = await Promise.all([
      verify('verify-staged', { github: moved }),
      verify('verify-staged', { clone: at('stale') }),
      // Clone and GitHub agree with each other, but not with the maintainer's note.
      verify('verify-staged', { options: { commit: 'c'.repeat(40) } }),
    ]);
    expectRefused(onGitHub, message);
    expectRefused(here, message);
    expectRefused(everywhere, message);
  });

  it('reads the tag itself, not a branch whose name ends like it', async () => {
    // Listed by git before and after the tag, for an annotated tag and for a plain one.
    const decoys = (directory: string): void => {
      for (const ref of ['refs/heads', 'refs/zzz']) {
        git(directory, 'update-ref', `${ref}/refs/tags/v${VERSION}`, reviewed);
      }
    };
    const results = await Promise.all([
      verify('verify-staged', { github: github('annotated.git', decoys) }),
      verify('verify-staged', {
        github: github('plain.git', (directory) => {
          decoys(directory);
          git(directory, 'tag', '--force', `v${VERSION}`, release);
        }),
      }),
    ]);
    for (const { status, output } of results) {
      expect(output).toMatch(/passed every check/);
      expect(status).toBe(0);
    }
  });

  it('refuses a release commit that is not on main', async () => {
    git(base, 'clone', '--quiet', at('github.git'), 'off-main');
    git(at('off-main'), 'update-ref', 'refs/remotes/origin/main', reviewed);
    git(at('off-main'), 'switch', '--quiet', '--detach', reviewed);
    const result = await verify('verify-staged', { clone: at('off-main') });
    expectRefused(result, /is not on origin\/main/);
  });

  it('refuses to run from the release itself, or from another commit than the pinned one', async () => {
    git(base, 'clone', '--quiet', at('github.git'), 'at-release');
    git(at('at-release'), 'switch', '--quiet', '--detach', release);
    const [own, other, unnamed] = await Promise.all([
      verify('verify-staged', { clone: at('at-release'), options: { verifier: release } }),
      verify('verify-staged', { clone: at('at-release') }),
      verify('verify-staged', { options: { verifier: reviewed.slice(0, 12) } }),
    ]);
    expectRefused(own, /must come from another commit than the release it judges/);
    expectRefused(other, new RegExp(`this verifier is at ${release}, expected ${reviewed}`));
    expectRefused(unnamed, /--verifier must be a full commit id/);
  });

  it('refuses to run with local changes, or outside a clone of its own', async () => {
    git(base, 'clone', '--quiet', at('github.git'), 'changed');
    git(at('changed'), 'switch', '--quiet', '--detach', reviewed);
    writeFileSync(at('changed', 'scripts', 'provenance', 'error.ts'), '\n', { flag: 'a' });
    git(base, 'clone', '--quiet', at('github.git'), 'outer');
    git(at('outer'), 'switch', '--quiet', '--detach', reviewed);
    cpSync(at('outer', 'scripts'), at('outer', 'copy', 'scripts'), { recursive: true });
    const [changed, nested] = await Promise.all([
      verify('verify-staged', { clone: at('changed') }),
      verify('verify-staged', { clone: at('outer', 'copy') }),
    ]);
    expectRefused(changed, /this verifier has local changes:\n.*scripts\/provenance\/error\.ts/);
    expectRefused(nested, /is not a git checkout of its own/);
  });
});

describe.concurrent('verify-published.ts, as a program', { timeout: TIMEOUT }, () => {
  it('passes, and installs the packages only then', async () => {
    const { status, output, calls } = await verify('verify-published');
    expect(output).toMatch(/All seven packages of 0\.1\.0 are verified on the registry\./);
    expect(status).toBe(0);
    expect(calls[0]).toMatch(/^npm install .*@yoursearch\/core@0\.1\.0/);
    expect(calls[0]).toContain(REGISTRY_OPTIONS);
    expect(calls[1]).toBe(`npm audit signatures ${REGISTRY_OPTIONS}`);
    // The CLI was really used, and nothing that npm started got the workflow's token.
    expect(calls.slice(2).map((call) => call.split(' ').slice(0, 4).join(' '))).toEqual([
      'npx --no-install yoursearch --version',
      'npx --no-install yoursearch init',
      'npx --no-install yoursearch build',
      'npx --no-install yoursearch query',
      'npx --no-install yoursearch query',
      'npx --no-install yoursearch query',
    ]);
    expect(output).not.toContain('npm received GH_TOKEN');
  });

  it('exits with 1 and installs nothing when one package fails', async () => {
    const forgery = { rogueSigner: true };
    const [provenance, bytes] = await Promise.all([
      verify('verify-published', { forge: { index: 6, forgery } }),
      verify('verify-published', {
        answers: (answers) => {
          answers['https://registry.npmjs.org/yoursearch/-/file.tgz'] = { text: 'other bytes' };
        },
      }),
    ]);
    expect(provenance.output).toMatch(
      /yoursearch: signature: the attestation signature is invalid/,
    );
    expect(bytes.output).toMatch(/yoursearch: the published tarball is not the checked tarball/);
    for (const { status, output, calls } of [provenance, bytes]) {
      expect(output).toMatch(/nothing was installed, because the checks above failed/);
      expect(status).toBe(1);
      expect(calls).toEqual([]);
    }
  });

  it('exits with 1 and does not run the CLI when npm installed other bytes', async () => {
    const { status, output, calls } = await verify('verify-published', {
      npm: (state) => {
        const item = state.installed['node_modules/yoursearch'];
        if (item !== undefined) item.integrity = 'sha512-other';
      },
    });
    expect(output).toMatch(/npm installed another yoursearch than the verified one/);
    expect(status).toBe(1);
    expect(calls).toHaveLength(1);
  });

  it('refuses another commit, another run, a failed one, and other digests', async () => {
    const runUrl = `https://api.github.com/repos/Mahipkaushal/yoursearch/actions/runs/${String(RUN)}`;
    const [commit, run, failed, other, trusted] = await Promise.all([
      verify('verify-published', { options: { commit: reviewed } }),
      verify('verify-published', { options: { run: '99' } }),
      verify('verify-published', {
        answers: (answers) => {
          const { text } = answers[runUrl] as { text: string };
          answers[runUrl] = { text: text.replace('"success"', '"failure"') };
        },
      }),
      verify('verify-published', { digestsVersion: '0.1.1' }),
      verify('verify-published', {
        answers: (answers) => {
          answers['https://tuf-repo-cdn.sigstore.dev/timestamp.json'] = { status: 500 };
        },
      }),
    ]);
    expect(commit.output).toMatch(/on GitHub, expected/);
    expect(run.output).toMatch(/no answer recorded for .*runs\/99/);
    expect(trusted.output).toMatch(/cannot check that the pinned trusted root is current/);
    expect(failed.output).toMatch(/run 1234: conclusion is failure, expected success/);
    expect(other.output).toMatch(/the digests are for 0\.1\.1/);
    for (const { status, calls } of [commit, run, failed, other, trusted]) {
      expect(status).toBe(1);
      expect(calls).toEqual([]);
    }
  });
});

describe.concurrent('scripts started through a link', { timeout: TIMEOUT }, () => {
  // A symbolic link, or a junction on Windows, which needs no privilege.
  beforeAll(() => {
    symlinkSync(verifier, at('link'), 'junction');
    symlinkSync(root, at('repository'), 'junction');
  });

  it('still verify: by the path of the link, and from a directory that is the link', async () => {
    const forge = { index: 0, forgery: { rogueSigner: true } };
    const [passed, blocked, inside] = await Promise.all([
      verify('verify-staged', { clone: at('link') }),
      verify('verify-staged', { clone: at('link'), forge }),
      node(['scripts/verify-staged.ts'], at('link')),
    ]);
    expect(passed.output).toMatch(/passed every check/);
    expect(passed.status).toBe(0);
    expect(blocked.output).toMatch(/BLOCKED/);
    expect(blocked.status).toBe(1);
    expect(inside.output).toMatch(/--commit must be a full commit id/);
    expect(inside.status).toBe(1);
  });

  // Each needs an argument that is missing here, so it must fail, and not do nothing.
  it.each([
    { script: 'verify-staged.ts', message: /--commit must be a full commit id/ },
    { script: 'verify-published.ts', message: /is not a release version/ },
    { script: 'release-preflight.ts', message: /use --no-tag, --mode dry-run, or --mode stage/ },
    { script: 'make-bootstrap-tarballs.ts', message: /name the directory to create/ },
    { script: 'check-packages.ts', message: /--from needs a value/, args: ['--from'] },
    // Without pnpm on the path it cannot list the dependencies.
    { script: 'check-licenses.ts', message: /Command failed: pnpm/, path: at('bin') },
  ])(
    '$script runs instead of ending with 0 and no output',
    async ({ script, message, args, path: PATH }) => {
      const linked = at('repository', 'scripts', script);
      for (const [path, cwd] of [
        [linked, base],
        [join('scripts', script), at('repository')],
      ] as const) {
        const { status, output } = await node(
          [path, ...(args ?? [])],
          cwd,
          PATH === undefined ? {} : { PATH },
        );
        expect(output, path).toMatch(message);
        expect(status, path).toBe(1);
      }
    },
  );
});

describe('entry points', () => {
  const scripts = readdirSync(join(root, 'scripts')).filter((file) => file.endsWith('.ts'));
  const source = (file: string): string => readFileSync(join(root, 'scripts', file), 'utf8');

  it('all decide with isMain whether they are the program', () => {
    const own = scripts.filter((file) => source(file).includes('process.argv[1]'));
    expect(own).toEqual(['main-module.ts']);
    const guarded = scripts.filter((file) => source(file).includes('if (isMain(import.meta.url))'));
    expect(guarded).toContain('verify-staged.ts');
    expect(guarded.length).toBeGreaterThanOrEqual(10);
  });

  it('verify-staged.ts needs nothing but Node.js and the files next to it', () => {
    const seen = new Set<string>();
    const visit = (file: string): void => {
      if (seen.has(file)) return;
      seen.add(file);
      for (const [, name = ''] of source(file).matchAll(
        /^(?:import|export)[^;]*?from '([^']+)';/gm,
      )) {
        if (name.startsWith('node:')) continue;
        expect(name, file).toMatch(/^\.\/[\w./-]+\.ts$/);
        visit(join(dirname(file), name).replaceAll('\\', '/'));
      }
    };
    visit('verify-staged.ts');
    expect([...seen].sort()).toEqual([
      'main-module.ts',
      'provenance/certificate.ts',
      'provenance/der.ts',
      'provenance/error.ts',
      'provenance/log-entry.ts',
      'provenance/trusted-root.ts',
      'provenance/tuf.ts',
      'provenance/verify.ts',
      'release-common.ts',
      'verify-staged.ts',
    ]);
  });

  it('pins the metadata root byte for byte', () => {
    const bytes = readFileSync(join(root, 'scripts', 'provenance', 'tuf-root.json'));
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(
      '27aea7e372aa7864065174f0661784fcf8b0e28b1dbfebeada31a0f1fb19167f',
    );
  });
});

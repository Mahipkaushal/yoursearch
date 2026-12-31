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
import { basename, delimiter, dirname, join } from 'node:path';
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
import type { ApprovalRecord } from '../pinned-verifier.ts';
import { manifest, releaseTarball } from './helpers/release.ts';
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
/** When the test evidence was signed. */
const SIGNED_AT = '2026-01-15T12:00:00.000Z';
/** What every check says about approval requests that it cannot see. */
const LIMIT = [
  'LIMIT: no script can see an approval request that got no clear answer (UNKNOWN).',
  'A listed staging, its status, or a missing version does not settle such a request.',
  'If one is open in this release: approve nothing more in it, and never repeat the request.',
  'If one is open in another version: this result does not cover it. Assess it for this release.',
  'See RELEASING.md, "Requests without a clear answer".',
];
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

/**
 * In the place of fetch: only recorded answers, and an error for any other address, and for a
 * request that would follow a redirect. And a clock that moves on by a second with each request, and otherwise stands still.
 */
const NETWORK = `
import { appendFileSync, readFileSync } from 'node:fs';
const answers = JSON.parse(readFileSync(process.env.TEST_ANSWERS, 'utf8'));
let now = Number(process.env.TEST_NOW);
globalThis.fetch = async (url, options) => {
  now += 1000;
  if (options?.redirect !== 'error') throw new Error('a redirect would be followed from ' + url);
  const answer = answers[url];
  if (answer === undefined) throw new Error('no answer recorded for ' + url);
  if (answer.base64 !== undefined) return new Response(Buffer.from(answer.base64, 'base64'));
  return new Response(answer.text ?? '', { status: answer.status ?? 200 });
};
if (process.env.TEST_NOW) {
  globalThis.Date = class extends Date {
    constructor(...args) {
      super(...(args.length === 0 ? [now] : args));
    }
    static now() {
      return now;
    }
  };
}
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
} else if (command === state.failing) {
  process.exit(1);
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
  /** Change the approval record that verify-published and verify-partial read. */
  readonly approval?: (approval: ApprovalRecord) => unknown;
  /** Requests of other versions in the assessment that check-assessment reads. */
  readonly requests?: readonly object[];
  /** The version in the digests of the release run. */
  readonly digestsVersion?: string;
  /** A repository in the place of GitHub's. */
  readonly github?: string;
  /** The clone to run from. */
  readonly clone?: string;
  readonly cwd?: string;
  /** Start the clock of the script at this time. It moves on only with each network request. */
  readonly now?: Date;
}

function npmState(calls: string) {
  return {
    calls,
    version: VERSION,
    /** A command that fails. */
    failing: '',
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
      versions: {
        [VERSION]: {
          ...(JSON.parse(manifest(index, VERSION)) as object),
          dist: { integrity: item?.integrity, tarball },
        },
      },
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
  /** The record that the script wrote into its own empty folder, and its path. */
  readonly approved: string | undefined;
  readonly recordFile: string | undefined;
}

/** Run `node <args>` with the stand-ins. */
function node(
  args: readonly string[],
  cwd: string,
  environment: Record<string, string> = {},
): Promise<Pick<Result, 'status' | 'output'>> {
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

/** At most this many programs at once, so that other tests, which have time limits, keep enough CPU. */
let free = 2;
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
/** Start one of the verification scripts in a scenario that is correct unless changed. */
async function verify(
  script:
    | 'verify-staged'
    | 'verify-published'
    | 'verify-partial'
    | 'check-assessment'
    | 'check-published-install',
  scenario: Scenario = {},
): Promise<Result> {
  const work = at(`run-${String(runs++)}`);
  const records = join(work, 'records');
  mkdirSync(records, { recursive: true });
  const { forge } = scenario;
  const entries = evidence.map((item, index) =>
    forge?.index === index ? attest(index, forge.forgery) : item,
  );
  const answers = networkAnswers(entries);
  scenario.answers?.(answers);
  const calls = join(work, 'calls.txt');
  const state = npmState(calls);
  // After the approval nothing is staged any more.
  if (script !== 'verify-staged') state.staged = {};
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
  const approval = {
    ...record,
    commit: release,
    verifier: reviewed,
    verifiedAt: '2026-01-16T08:30:00.250Z',
    packages: record.packages.map((item, index) => ({
      ...item,
      integrity: digests.packages[index]?.integrity ?? '',
      signedAt: SIGNED_AT,
    })),
  };
  scenario.approval?.(approval);
  const requests = scenario.requests ?? [];
  const assessment = {
    version: VERSION,
    commit: release,
    assessedAt: '2026-01-16T09:00:00.000Z',
    sources: [{ source: 'TD-31', found: 'every request of another version is listed here' }],
    finding: requests.length === 0 ? 'NO_REQUESTS' : 'REQUESTS',
    requests,
  };
  const files = { answers, npm: state, digests: digestsFile, record, approval, assessment };
  for (const [name, value] of Object.entries(files)) {
    writeFileSync(join(work, `${name}.json`), JSON.stringify(value));
  }
  const options: Record<string, string> = {
    commit: release,
    ...{
      'verify-staged': {
        verifier: reviewed,
        digests: join(work, 'digests.json'),
        record: join(work, 'record.json'),
        'save-to': records,
      },
      'verify-published': { verifier: reviewed, approval: join(work, 'approval.json') },
      'verify-partial': {
        verifier: reviewed,
        approval: join(work, 'approval.json'),
        'save-to': records,
      },
      'check-assessment': {
        verifier: reviewed,
        approval: join(work, 'approval.json'),
        assessment: join(work, 'assessment.json'),
      },
      'check-published-install': {
        version: VERSION,
        run: String(RUN),
        digests: join(work, 'digests.json'),
      },
    }[script],
    ...scenario.options,
  };
  const clone =
    scenario.clone ?? (script === 'check-published-install' ? at('published') : verifier);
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
        TEST_NOW: String(scenario.now?.getTime() ?? ''),
        // GitHub's address leads to a local repository.
        GIT_CONFIG_COUNT: '1',
        GIT_CONFIG_KEY_0: `url.${pathToFileURL(at(scenario.github ?? 'github.git')).href}.insteadOf`,
        GIT_CONFIG_VALUE_0: 'https://github.com/Mahipkaushal/yoursearch',
      },
    ),
  );
  const [name, ...others] = readdirSync(records);
  if (others.length > 0) throw new Error('the script wrote more than one record');
  const recordFile = name === undefined ? undefined : join(records, name);
  const lines = existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n') : [];
  return {
    ...result,
    calls: lines.map((line) => line.trim()),
    approved: recordFile === undefined ? undefined : readFileSync(recordFile, 'utf8'),
    recordFile,
  };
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
  mkdirSync(join(verifier, dirname(RELEASE_WORKFLOW)), { recursive: true });
  cpSync(join(root, RELEASE_WORKFLOW), join(verifier, RELEASE_WORKFLOW));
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
  // The installation check also needs the installed dependencies, as in its workflow.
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

function expectBlocked(result: Result, message: RegExp): void {
  expect(result.output).toMatch(message);
  expect(result.output).not.toMatch(
    /passed every check|are the stagings of the record|are as recorded/,
  );
  expect(result.status).toBe(1);
  expect(result.approved).toBeUndefined();
}
/** Rejected before npm was asked anything. */
function expectRefused(result: Result, message: RegExp): void {
  expectBlocked(result, message);
  expect(result.calls).toEqual([]);
}
/** The checks before, after, and in the middle of the approval must refuse the same way, and the
 * one of the assessment too. */
async function expectAllRefuse(scenario: Scenario, message: RegExp): Promise<void> {
  for (const result of await Promise.all([
    verify('verify-staged', scenario),
    verify('verify-published', scenario),
    verify('verify-partial', scenario),
    verify('check-assessment', scenario),
  ])) {
    expectRefused(result, message);
  }
}

describe.concurrent('verify-staged.ts, as a program', { timeout: TIMEOUT }, () => {
  it('passes, without installed dependencies, and prints and records what passed', async () => {
    const before = Date.now();
    const { status, output, calls, approved, recordFile } = await verify('verify-staged');
    expect(output).toMatch(/All seven staged packages of 0\.1\.0 passed every check\./);
    expect(status).toBe(0);
    expect(output).toContain(`commit ${release}`);
    expect(output).toContain(`commit ${reviewed}`);
    expect(output).toContain('yoursearch/actions/runs/1234/attempts/1');
    for (const [index, { name, integrity }] of digests.packages.entries()) {
      const block = output
        .slice(output.indexOf(`\n${name}: verified\n`))
        .split('\n')
        .slice(1, 6);
      expect(block).toEqual([
        `${name}: verified`,
        `  stage id   ${stageId(index)}`,
        `  integrity  ${integrity}`,
        `  log index  ${String(FIRST_LOG_INDEX + index)}, signed ${SIGNED_AT}`,
        '  on npm     no status',
      ]);
    }
    // What was printed is also what the check after the approval will require.
    const { verifiedAt, ...recorded } = JSON.parse(approved ?? '') as ApprovalRecord;
    expect(new Date(verifiedAt).toISOString()).toBe(verifiedAt);
    expect(Date.parse(verifiedAt)).toBeGreaterThanOrEqual(before);
    expect(Date.parse(verifiedAt)).toBeLessThanOrEqual(Date.now());
    expect(output).toContain(`\nTime      ${verifiedAt}, by the clock of this computer\n`);
    expect(basename(recordFile ?? '')).toBe(
      `approval-${VERSION}-${verifiedAt.replaceAll(':', '-')}.json`,
    );
    expect(recorded).toEqual({
      version: VERSION,
      commit: release,
      verifier: reviewed,
      runId: RUN,
      runAttempt: 1,
      packages: digests.packages.map(({ name, integrity }, index) => ({
        name,
        stageId: stageId(index),
        integrity,
        logIndex: FIRST_LOG_INDEX + index,
        signedAt: SIGNED_AT,
      })),
    });
    // It reads, and only from the public registry.
    expect(calls).toEqual(
      RELEASE_ORDER.flatMap((name, index) => [
        `npm stage list ${name} --json ${REGISTRY_OPTIONS}`,
        `npm stage download ${stageId(index)} ${REGISTRY_OPTIONS}`,
      ]),
    );
  });

  it('ends with exactly this text after a pass, which authorizes nothing', async () => {
    const { status, output, approved, recordFile } = await verify('verify-staged');
    const { verifiedAt } = JSON.parse(approved ?? '') as ApprovalRecord;
    // All of it, so that nothing can be added that sounds like a permission.
    const last = '  on npm     no status\n';
    expect(output.slice(output.lastIndexOf(last) + last.length)).toBe(
      [
        '',
        'All seven staged packages of 0.1.0 passed every check.',
        'This does NOT authorize anyone to approve or publish them.',
        'What is needed for that: RELEASING.md, "Approval gates".',
        `The result holds only for the stage ids above, as checked at ${verifiedAt}.`,
        '',
        ...LIMIT,
        '',
        `Evidence, not an approval; keep this file: ${recordFile ?? ''}`,
        '',
      ].join('\n'),
    );
    expect(status).toBe(0);
  });

  it('shows what npm calls the state of a staging, and reads nothing into it', async () => {
    const result = await verify('verify-staged', {
      npm: (state) => {
        for (const [index, status] of ['validating', 'approved', 'a\nb', 7].entries()) {
          Object.assign(state.staged[RELEASE_ORDER[index] ?? '']?.[0] ?? {}, { status });
        }
      },
    });
    expect(result.output.match(/^ {2}on npm .*$/gm)).toEqual([
      '  on npm     "validating"',
      '  on npm     "approved"',
      '  on npm     "a\\nb"',
      ...Array<string>(4).fill('  on npm     no status'),
    ]);
    expect(result.output).toMatch(/All seven staged packages of 0\.1\.0 passed every check\./);
    expect(result.status).toBe(0);
    // It may change between two checks, whose records must be equal except for the time.
    expect(result.approved).not.toMatch(/validating|npmStatus/);
  });

  it('keeps every record: a later pass adds one, and none is ever replaced', async () => {
    const records = at('kept-records');
    mkdirSync(records);
    const now = new Date();
    const later = new Date(now.getTime() + 1);
    const file = (time: Date): string =>
      join(records, `approval-${VERSION}-${time.toISOString().replaceAll(':', '-')}.json`);
    const run = (time: Date) =>
      verify('verify-staged', { now: time, options: { 'save-to': records } });

    expect((await run(now)).status).toBe(0);
    const first = readFileSync(file(now), 'utf8');
    expect(JSON.parse(first)).toMatchObject({ verifiedAt: now.toISOString() });
    // Even at the very same time: an error, and the first record stays as it is.
    writeFileSync(file(now), `${first}\n`);
    const [same, next] = await Promise.all([run(now), run(later)]);
    expectBlocked(same, /EEXIST/);
    expect(readFileSync(file(now), 'utf8')).toBe(`${first}\n`);
    expect(next.status).toBe(0);
    expect(readdirSync(records).map((name) => join(records, name))).toEqual([
      file(now),
      file(later),
    ]);
    // RELEASING.md, "One approval session", compares two records: only the time may differ.
    const lines = (text: string): string[] => text.split('\n');
    const other = lines(readFileSync(file(later), 'utf8'));
    expect(lines(first).filter((line, index) => line !== other[index])).toEqual([
      `  "verifiedAt": "${now.toISOString()}",`,
    ]);
    expect(lines(first)).toHaveLength(other.length);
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
    expectBlocked(staging, /npm lists 2 stagings, expected exactly one/);
    expectBlocked(attempt, /identity: run is .*expected ".*attempts\/2"/);
  });

  it('refuses a release whose workflow is not the one reviewed with the verifier', async () => {
    /** A clone at a verifier commit of its own, which differs in the release workflow. */
    const differing = (name: string, change: (workflow: string) => void) => {
      git(base, 'clone', '--quiet', at('github.git'), name);
      git(at(name), 'switch', '--quiet', '--detach', reviewed);
      change(at(name, RELEASE_WORKFLOW));
      git(at(name), 'commit', '--quiet', '--all', '-m', 'another workflow');
      return { clone: at(name), options: { verifier: git(at(name), 'rev-parse', 'HEAD') } };
    };
    const changed = differing('changed-workflow', (workflow) => {
      writeFileSync(workflow, '# one more line\n', { flag: 'a' });
    });
    const without = differing('no-workflow', (workflow) => {
      rmSync(workflow);
    });
    // The pinned verifier, in a clone that also holds the commit with the other workflow.
    git(base, 'clone', '--quiet', changed.clone, 'changed-workflow-seen');
    git(at('changed-workflow-seen'), 'switch', '--quiet', '--detach', reviewed);
    git(at('changed-workflow-seen'), 'update-ref', 'refs/remotes/origin/main', release);
    /** A record that names that verifier, although it cannot have passed there. */
    const recorded = ({ clone, options }: ReturnType<typeof differing>): Scenario => ({
      clone,
      options,
      approval: (approval) => Object.assign(approval, { verifier: options.verifier }),
    });
    await expectAllRefuse(
      recorded(changed),
      /release\.yml of the release is not the one that was reviewed with the verifier [0-9a-f]{40}/,
    );
    await expectAllRefuse(
      recorded(without),
      /the verifier [0-9a-f]{40} has no \.github\/workflows\/release\.yml/,
    );

    // After the approval, a newer verifier may come with a newer workflow. What counts is the one
    // that was reviewed with the verifier of the record, whichever of the two runs.
    const [newer, older] = await Promise.all([
      verify('verify-published', {
        ...changed,
        options: { ...changed.options, 'approved-by': reviewed },
      }),
      verify('verify-published', {
        clone: at('changed-workflow-seen'),
        approval: (approval) => Object.assign(approval, { verifier: changed.options.verifier }),
        options: { 'approved-by': changed.options.verifier },
      }),
    ]);
    expect(newer.output).toMatch(/All seven published packages/);
    expect(newer.status).toBe(0);
    expectRefused(
      older,
      new RegExp(`is not the one that was reviewed with the verifier ${changed.options.verifier}`),
    );
  });

  it('writes the approval record only into an existing folder outside the clone', async () => {
    symlinkSync(verifier, at('clone-link'), 'junction');
    writeFileSync(at('a-file'), '');
    const [inside, below, linked, linkedBelow, nowhere, file, unnamed] = await Promise.all([
      verify('verify-staged', { options: { 'save-to': verifier } }),
      verify('verify-staged', { options: { 'save-to': join(verifier, 'scripts') } }),
      verify('verify-staged', { options: { 'save-to': at('clone-link') } }),
      verify('verify-staged', { options: { 'save-to': at('clone-link', 'scripts') } }),
      verify('verify-staged', { options: { 'save-to': at('nowhere') } }),
      verify('verify-staged', { options: { 'save-to': at('a-file') } }),
      verify('verify-staged', { options: { 'save-to': '--verifier' } }),
    ]);
    for (const run of [inside, below, linked, linkedBelow]) {
      expectRefused(run, /keep the approval records outside the verifier clone/);
    }
    expectRefused(nowhere, /the folder .*nowhere does not exist/);
    expectRefused(file, /the folder .*a-file does not exist/);
    expect(git(verifier, 'status', '--porcelain')).toBe('');
    expectRefused(unnamed, /--save-to needs a value/);
  });
});

describe.concurrent('all verifiers, as programs', { timeout: TIMEOUT }, () => {
  it('refuse when Sigstore names another trusted root, or cannot be asked', async () => {
    const other = new TestRepository(Buffer.from('a newer trusted root'));
    await Promise.all([
      expectAllRefuse(
        {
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
        },
        /Sigstore now serves another trusted root/,
      ),
      expectAllRefuse(
        {
          answers: (answers) => {
            answers['https://tuf-repo-cdn.sigstore.dev/timestamp.json'] = { status: 500 };
          },
        },
        /cannot check that the pinned trusted root is current/,
      ),
    ]);
  });

  it('refuse a run that is not the successful release run, or is unknown', async () => {
    const run = `https://api.github.com/repos/Mahipkaushal/yoursearch/actions/runs/${String(RUN)}`;
    await Promise.all([
      expectAllRefuse(
        {
          answers: (answers) => {
            const { text } = answers[run] as { text: string };
            answers[run] = { text: text.replace('"success"', '"failure"') };
          },
        },
        /conclusion is failure, expected success/,
      ),
      expectAllRefuse(
        {
          answers: (answers) => {
            answers[run] = { status: 404 };
          },
        },
        /HTTP 404/,
      ),
    ]);
  });

  it('refuse a tag that is not on the commit the maintainer noted', async () => {
    const message =
      /refs\/tags\/v0\.1\.0 is [0-9a-f]{40} here and [0-9a-f]{40} on GitHub, expected/;
    const moved = github('moved.git', (directory) => {
      git(directory, 'tag', '--force', `v${VERSION}`, reviewed);
    });
    git(base, 'clone', '--quiet', at('github.git'), 'stale');
    git(at('stale'), 'tag', '--force', `v${VERSION}`, reviewed);
    git(at('stale'), 'switch', '--quiet', '--detach', reviewed);
    const other = 'c'.repeat(40);
    await Promise.all([
      expectAllRefuse({ github: moved }, message),
      expectAllRefuse({ clone: at('stale') }, message),
      // Clone, GitHub, and approval record agree, but not with the maintainer's note.
      expectAllRefuse(
        {
          options: { commit: other },
          approval: (approval) => Object.assign(approval, { commit: other }),
        },
        message,
      ),
    ]);
  });

  it('refuse a release commit that is not on main', async () => {
    git(base, 'clone', '--quiet', at('github.git'), 'off-main');
    git(at('off-main'), 'update-ref', 'refs/remotes/origin/main', reviewed);
    git(at('off-main'), 'switch', '--quiet', '--detach', reviewed);
    await expectAllRefuse({ clone: at('off-main') }, /is not on origin\/main/);
  });

  it('refuse to run from the release itself, or from another commit than the pinned one', async () => {
    git(base, 'clone', '--quiet', at('github.git'), 'at-release');
    git(at('at-release'), 'switch', '--quiet', '--detach', release);
    const clone = at('at-release');
    await Promise.all([
      expectAllRefuse(
        { clone, options: { verifier: release } },
        /must come from another commit than the release it judges/,
      ),
      expectAllRefuse(
        { clone },
        new RegExp(`this verifier is at ${release}, expected ${reviewed}`),
      ),
      expectAllRefuse(
        { options: { verifier: 'd'.repeat(40) } },
        new RegExp(`this verifier is at ${reviewed}, expected d{40}`),
      ),
      expectAllRefuse(
        { options: { verifier: reviewed.slice(0, 12) } },
        /--verifier must be a full commit id/,
      ),
    ]);
  });

  it('refuse to run with local changes, or outside a clone of its own', async () => {
    git(base, 'clone', '--quiet', at('github.git'), 'changed');
    git(at('changed'), 'switch', '--quiet', '--detach', reviewed);
    writeFileSync(at('changed', 'scripts', 'provenance', 'error.ts'), '\n', { flag: 'a' });
    git(base, 'clone', '--quiet', at('github.git'), 'outer');
    git(at('outer'), 'switch', '--quiet', '--detach', reviewed);
    cpSync(at('outer', 'scripts'), at('outer', 'copy', 'scripts'), { recursive: true });
    await Promise.all([
      expectAllRefuse(
        { clone: at('changed') },
        /this verifier has local changes:\n.*scripts\/provenance\/error\.ts/,
      ),
      expectAllRefuse({ clone: at('outer', 'copy') }, /is not a git checkout of its own/),
    ]);
  });
});

describe.concurrent('verify-published.ts, as a program', { timeout: TIMEOUT }, () => {
  const registry = (name: string): string =>
    `https://registry.npmjs.org/${name.replace('/', '%2f')}`;
  /** One package fails: it is named, the others still pass, and the release fails. */
  const expectFailed = (result: Result, name: string, message: RegExp): void => {
    expectBlocked(result, /RELEASE VERIFICATION FAILED for 1 of seven packages/);
    const block = result.output.split('\n\n').find((part) => part.startsWith(`${name}@`));
    expect(block).toMatch(message);
    expect(block).toContain(`${name}@${VERSION}: FAILED`);
    expect(result.output.match(/: verified$/gm)).toHaveLength(6);
  };

  it('passes, without installed dependencies, and runs nothing of the release', async () => {
    const { status, output, calls } = await verify('verify-published');
    expect(output).toMatch(
      /\nAll seven published packages of 0\.1\.0 are the stagings of the record\.\nThe release is not complete yet: RELEASING\.md, "After the approval"\.\n$/,
    );
    expect(status).toBe(0);
    expect(output.match(/: verified$/gm)).toHaveLength(7);
    expect(output).toContain(`commit ${release}`);
    expect(output).toContain(
      `\nVerifier  commit ${reviewed}\nRecord    stagings verified at 2026-01-16T08:30:00.250Z by commit ${reviewed}\n`,
    );
    expect(calls).toEqual(
      RELEASE_ORDER.map((name) => `npm stage list ${name} --json ${REGISTRY_OPTIONS}`),
    );
  });

  it('accepts the record that verify-staged wrote', async () => {
    const { recordFile } = await verify('verify-staged');
    const { status, output } = await verify('verify-published', {
      options: { approval: recordFile ?? '' },
    });
    expect(output).toMatch(/are the stagings of the record/);
    expect(status).toBe(0);
  });

  it('fails when a package is missing, substituted, or modified', async () => {
    const [missing, unversioned, modified, substituted, unsigned] = await Promise.all([
      verify('verify-published', {
        answers: (answers) => {
          answers[registry('@yoursearch/config')] = { status: 404 };
        },
      }),
      verify('verify-published', {
        answers: (answers) => {
          answers[registry('@yoursearch/config')] = {
            text: JSON.stringify({ 'dist-tags': { latest: '0.0.0-stage' }, versions: {} }),
          };
        },
      }),
      verify('verify-published', {
        answers: (answers) => {
          answers['https://registry.npmjs.org/yoursearch/-/file.tgz'] = { text: 'other bytes' };
        },
      }),
      verify('verify-published', {
        // Another of the seven, genuine and with genuine provenance, under this name.
        answers: (answers) => {
          answers[registry('@yoursearch/ui')] = answers[registry('@yoursearch/core')];
        },
      }),
      verify('verify-published', { forge: { index: 6, forgery: { rogueSigner: true } } }),
    ]);
    expectFailed(missing, '@yoursearch/config', /%2fconfig: HTTP 404/);
    expectFailed(unversioned, '@yoursearch/config', /0\.1\.0 is not on the registry/);
    expectFailed(modified, 'yoursearch', /the published tarball is not the recorded tarball/);
    expectFailed(substituted, '@yoursearch/ui', /dist\.integrity is not the recorded digest/);
    expectFailed(unsigned, 'yoursearch', /signature: the attestation signature is invalid/);
  });

  it('fails when the digest, the log entry, or the attempt is not the recorded one', async () => {
    const change = (field: object) => (approval: ApprovalRecord) =>
      Object.assign(approval.packages[2] ?? {}, field);
    const [digest, entry, attempt] = await Promise.all([
      verify('verify-published', {
        approval: change({ integrity: digests.packages[3]?.integrity }),
      }),
      verify('verify-published', { approval: change({ logIndex: 5 }) }),
      verify('verify-published', { runAttempt: 2 }),
    ]);
    expectFailed(digest, '@yoursearch/adapters', /tarball is not the recorded tarball/);
    expectFailed(entry, '@yoursearch/adapters', /is log entry 4000000002, but 5 was recorded/);
    expectBlocked(attempt, /FAILED for 7 of seven packages/);
    expect(attempt.output).toMatch(/identity: run is .*expected ".*attempts\/2"/);
  });

  it('fails when a staging is left, or npm cannot say', async () => {
    const [recorded, another, silent] = await Promise.all([
      verify('verify-published', {
        npm: (state) => {
          state.staged.yoursearch = [{ id: stageId(6), version: VERSION, status: 'pending' }];
        },
      }),
      verify('verify-published', {
        npm: (state) => {
          state.staged.yoursearch = [{ id: stageId(9), version: VERSION, status: 'pending' }];
        },
      }),
      verify('verify-published', {
        npm: (state) => {
          state.failing = 'stage list';
        },
      }),
    ]);
    expectFailed(recorded, 'yoursearch', /the recorded staging is still listed/);
    expectFailed(another, 'yoursearch', /another staging is still listed: .*0009/);
    expectBlocked(silent, /FAILED for 7 of seven packages/);
    expect(silent.output).toMatch(/cannot list the staged versions: Command failed/);
  });

  it('refuses an approval record that is missing, damaged, or for something else', async () => {
    const [otherCommit, otherVerifier, byRelease, six, stage, time, absent, damaged] =
      await Promise.all([
        verify('verify-published', {
          approval: (approval) => Object.assign(approval, { commit: reviewed }),
        }),
        verify('verify-published', {
          approval: (approval) => Object.assign(approval, { verifier: 'd'.repeat(40) }),
        }),
        verify('verify-published', {
          approval: (approval) => Object.assign(approval, { verifier: release }),
          options: { 'approved-by': release },
        }),
        verify('verify-published', {
          approval: (approval) => Object.assign(approval, { packages: approval.packages.slice(1) }),
        }),
        verify('verify-published', {
          approval: (approval) => Object.assign(approval.packages[0] ?? {}, { stageId: 'none' }),
        }),
        verify('verify-published', {
          approval: (approval) => Object.assign(approval, { verifiedAt: undefined }),
        }),
        verify('verify-published', { options: { approval: at('absent.json') } }),
        verify('verify-published', { options: { approval: at('npm.mjs') } }),
      ]);
    expectRefused(otherCommit, /the approval record is for commit [0-9a-f]{40}, expected/);
    expectRefused(otherVerifier, /the approval record is by verifier d{40}, expected/);
    expectRefused(byRelease, /the approval record is by verifier/);
    expectRefused(six, /does not list exactly the seven packages/);
    expectRefused(stage, /has no valid entry for @yoursearch\/core/);
    expectRefused(time, /does not say when the stagings were verified/);
    expectRefused(absent, /ENOENT/);
    expectRefused(damaged, /is not valid JSON/);
  });

  it('accepts a record by another verifier only when the maintainer names it', async () => {
    git(base, 'clone', '--quiet', at('github.git'), 'newer-verifier');
    const clone = at('newer-verifier');
    git(clone, 'switch', '--quiet', '--detach', reviewed);
    git(clone, 'commit', '--quiet', '--allow-empty', '-m', 'newer verifier');
    const options = { verifier: git(clone, 'rev-parse', 'HEAD') };
    const unknown = 'd'.repeat(40);
    // The files of the release, with its own workflow, but no commit that anyone could review.
    const tree = git(verifier, 'rev-parse', `${release}^{tree}`);
    const tag = git(verifier, 'rev-parse', `refs/tags/v${VERSION}`);
    const byRecord = (id: string) =>
      verify('verify-published', {
        approval: (approval) => Object.assign(approval, { verifier: id }),
        options: { 'approved-by': id },
      });
    const [unnamed, named, missing, bareTree, tagObject] = await Promise.all([
      verify('verify-published', { clone, options }),
      verify('verify-published', { clone, options: { ...options, 'approved-by': reviewed } }),
      // One that the clone does not hold: nobody can say which workflow was reviewed with it.
      byRecord(unknown),
      byRecord(tree),
      byRecord(tag),
    ]);
    expectRefused(unnamed, new RegExp(`by verifier ${reviewed}, expected ${options.verifier}`));
    expect(named.output).toMatch(new RegExp(`^Record .* by commit ${reviewed}$`, 'm'));
    expect(named.status).toBe(0);
    expectRefused(missing, /git .*cat-file .*d{40}/);
    expectRefused(bareTree, new RegExp(`the verifier ${tree} is a tree, not a commit`));
    expectRefused(tagObject, new RegExp(`the verifier ${tag} is a tag, not a commit`));
  });
});

describe.concurrent('a partly approved release', { timeout: TIMEOUT }, () => {
  const LIVE = 2;
  const registry = (name: string): string =>
    `https://registry.npmjs.org/${name.replace('/', '%2f')}`;
  const placeholder = {
    text: JSON.stringify({
      'dist-tags': { latest: '0.0.0-stage' },
      versions: { '0.0.0-stage': {} },
    }),
  };
  const staging = (index: number): Record<string, unknown> => ({
    id: stageId(index),
    packageName: RELEASE_ORDER[index],
    version: VERSION,
    tag: 'latest',
    status: 'pending',
  });
  /** The first `live` packages are published, and the others are staged. Then change something. */
  const mixed = (change: Scenario = {}, live = LIVE): Scenario => ({
    ...change,
    answers: (answers) => {
      for (const name of RELEASE_ORDER.slice(live)) answers[registry(name)] = placeholder;
      change.answers?.(answers);
    },
    npm: (state) => {
      state.staged = Object.fromEntries(
        RELEASE_ORDER.map((name, index) => [name, index < live ? [] : [staging(index)]]),
      );
      change.npm?.(state);
    },
  });
  interface PartialRecord {
    readonly passed: boolean;
    readonly packages: ReadonlyArray<{ name: string; state: string; problems: string[] }>;
  }
  const recordOf = (result: Result): PartialRecord =>
    JSON.parse(result.approved ?? '') as PartialRecord;
  /** One package fails: the run stops, and its record names that package and no other. */
  const expectStopped = (result: Result, name: string, state: string, message: RegExp): void => {
    expect(result.output).toMatch(
      /\nSTOP: 1 of seven packages failed\. Approve nothing more in this release\.\n/,
    );
    expect(result.output).toContain(LIMIT.join('\n'));
    expect(result.output).not.toMatch(/are as recorded/);
    expect(result.status).toBe(1);
    const { passed, packages } = recordOf(result);
    expect(passed).toBe(false);
    expect(packages.map((item) => item.name)).toEqual(RELEASE_ORDER);
    const failed = packages.filter((item) => item.problems.length > 0);
    expect(failed.map((item) => [item.name, item.state])).toEqual([[name, state]]);
    expect(failed[0]?.problems.join('\n')).toMatch(message);
  };

  it('passes neither verify-staged nor verify-published', async () => {
    const [staged, published] = await Promise.all([
      verify('verify-staged', mixed()),
      verify('verify-published', mixed()),
    ]);
    expectBlocked(staged, /BLOCKED: approve none of the seven packages/);
    expect(staged.output.match(/: verified$/gm)).toHaveLength(5);
    expectBlocked(published, /RELEASE VERIFICATION FAILED for 5 of seven packages/);
    expect(published.output.match(/: verified$/gm)).toHaveLength(2);
    for (const { output } of [staged, published]) expect(output).toContain(LIMIT.join('\n'));
  });

  it('passes verify-partial, which records all seven and authorizes nothing', async () => {
    // The clock moves on with every request, so this is also a test that the time was taken before
    // the first one, and that the output, the record, and the file name agree on it.
    const now = new Date();
    const { status, output, calls, approved, recordFile } = await verify(
      'verify-partial',
      mixed({ now }),
    );
    const time = now.toISOString();
    expect(output).toContain(`\nTime      ${time}, by the clock of this computer\n`);
    expect(basename(recordFile ?? '')).toBe(`partial-${VERSION}-${time.replaceAll(':', '-')}.json`);
    const approval = readFileSync(join(dirname(recordFile ?? ''), '..', 'approval.json'));
    expect(JSON.parse(approved ?? '')).toEqual({
      note: 'Evidence only. It authorizes no approval and no publication. "staged" means that npm lists the staging, not that no approval request is open.',
      passed: true,
      version: VERSION,
      commit: release,
      verifier: reviewed,
      checkedAt: time,
      runId: RUN,
      runAttempt: 1,
      approvalRecord: {
        file: 'approval.json',
        sha256: createHash('sha256').update(approval).digest('hex'),
        verifiedAt: '2026-01-16T08:30:00.250Z',
      },
      packages: digests.packages.map(({ name, integrity }, index) => ({
        name,
        state: index < LIVE ? 'published' : 'staged',
        npmStatus: index < LIVE ? null : 'pending',
        stageId: stageId(index),
        integrity,
        logIndex: FIRST_LOG_INDEX + index,
        problems: [],
      })),
    });
    // All of the closing text, so that nothing can be added that sounds like a permission.
    const last = `  log index  ${String(FIRST_LOG_INDEX + 6)}\n  on npm     "pending"\n`;
    expect(output.slice(output.indexOf(last) + last.length)).toBe(
      [
        '',
        'All seven packages of 0.1.0 are as recorded: 2 published, 5 still listed as staged.',
        'This is NOT a complete release.',
        'This does NOT authorize anyone to approve or publish the rest.',
        'What comes next: RELEASING.md, "Interrupted or partial approval".',
        `The result holds only for the packages above, as checked at ${time}.`,
        '',
        ...LIMIT,
        '',
        `Evidence, not an approval; keep this file: ${recordFile ?? ''}`,
        '',
      ].join('\n'),
    );
    expect(status).toBe(0);
    // It only reads.
    expect(new Set(calls.map((call) => call.split(' ').slice(0, 3).join(' ')))).toEqual(
      new Set(['npm stage list', 'npm stage download']),
    );
  });

  it('stops when a package is in both states, in neither, or in one nobody can tell', async () => {
    const [both, neither, absent, noVersions, noList] = await Promise.all([
      verify(
        'verify-partial',
        mixed({ npm: (state) => (state.staged[RELEASE_ORDER[0]] = [staging(0)]) }),
      ),
      verify('verify-partial', mixed({ npm: (state) => (state.staged.yoursearch = []) })),
      verify(
        'verify-partial',
        mixed({ answers: (answers) => (answers[registry('yoursearch')] = { status: 404 }) }),
      ),
      verify(
        'verify-partial',
        mixed({ answers: (answers) => (answers[registry('yoursearch')] = { text: '{}' }) }),
      ),
      verify(
        'verify-partial',
        mixed({
          npm: (state) => Object.assign(state.staged, { yoursearch: { items: [staging(6)] } }),
        }),
      ),
    ]);
    expectStopped(both, '@yoursearch/core', 'unclear', /recorded staging is still listed/);
    expectStopped(neither, 'yoursearch', 'unclear', /not on the registry, and npm lists no/);
    expectStopped(absent, 'yoursearch', 'unclear', /HTTP 404/);
    expectStopped(noVersions, 'yoursearch', 'unclear', /did not list the versions/);
    expectStopped(noList, 'yoursearch', 'unclear', /npm did not list the staged versions/);
  });

  // The answers of npm in the next three tests are made up. How npm really answers while an
  // approval is under way, or after one without an answer, has never been observed.

  it('stops when npm or the registry gives no answer, and takes it for no state', async () => {
    const url = registry('yoursearch');
    const [npmFails, serverError, noConnection] = await Promise.all([
      verify('verify-partial', mixed({ npm: (state) => (state.failing = 'stage list') })),
      verify(
        'verify-partial',
        mixed({ answers: (answers) => (answers[url] = { status: 503, text: 'try again' }) }),
      ),
      verify(
        'verify-partial',
        mixed({ answers: (answers) => Reflect.deleteProperty(answers, url) }),
      ),
    ]);
    expectStopped(serverError, 'yoursearch', 'unclear', /HTTP 503/);
    expectStopped(noConnection, 'yoursearch', 'unclear', /no answer recorded/);
    expect(npmFails.output).toMatch(
      /\nSTOP: 7 of seven packages failed\. Approve nothing more in this release\.\n/,
    );
    expect(npmFails.status).toBe(1);
    const { passed, packages } = recordOf(npmFails);
    expect(passed).toBe(false);
    expect(new Set(packages.map((item) => item.state))).toEqual(new Set(['unclear']));
  });

  it('reads no result into the status of a staging, and stops when they differ', async () => {
    const withStatus = (status: unknown, only?: number): Scenario =>
      mixed({
        npm: (state) => {
          for (const [index, name] of RELEASE_ORDER.entries()) {
            if (index < LIVE || (only !== undefined && index !== only)) continue;
            state.staged[name] = [{ ...staging(index), status }];
          }
        },
      });
    const words = ['approved', 'rejected', 'published', 'failed', undefined];
    const same = await Promise.all(words.map((word) => verify('verify-partial', withStatus(word))));
    for (const [index, result] of same.entries()) {
      // Whatever the word is, the package is only "listed", and the limit is stated.
      expect(result.output.match(/: listed as staged, verified$/gm)).toHaveLength(5);
      expect(result.output).toContain(LIMIT.join('\n'));
      const { packages } = JSON.parse(result.approved ?? '') as {
        packages: ReadonlyArray<{ state: string; npmStatus: string | null }>;
      };
      expect(packages.slice(LIVE).map((item) => [item.state, item.npmStatus])).toEqual(
        Array(5).fill(['staged', words[index] ?? null]),
      );
    }
    const different = await Promise.all([
      verify('verify-partial', withStatus('approved', 4)),
      verify('verify-partial', withStatus(undefined, 4)),
    ]);
    for (const result of different) {
      expect(result.output).toMatch(
        /\nSTOP: 5 of seven packages failed\. Approve nothing more in this release\.\n/,
      );
      expect(result.output).toMatch(/npm describes the stagings differently: "pending", /);
      expect(result.status).toBe(1);
      expect(recordOf(result).passed).toBe(false);
    }
  });

  it('cannot tell an unanswered approval request from none, which the runbook has to cover', async () => {
    // Nobody can give the script the fact that a request was sent, so the two cases are the same
    // input. This is a test of the limit, not of a detection: only the text can carry it.
    const { status, output, approved } = await verify('verify-partial', mixed());
    expect(status).toBe(0);
    expect(output).toMatch(/\nyoursearch@0\.1\.0: listed as staged, verified\n/);
    expect(output).not.toMatch(/: staged, verified|still staged/);
    expect(output).toContain(`\n\n${LIMIT.join('\n')}\n\n`);
    expect(approved).toMatch(/not that no approval request is open/);
  });

  it('checks a published package as completely as verify-published', async () => {
    const name = '@yoursearch/config';
    const [bytes, provenance, entry, newer] = await Promise.all([
      verify(
        'verify-partial',
        mixed({
          answers: (answers) => {
            answers[`https://registry.npmjs.org/${name}/-/file.tgz`] = { text: 'other bytes' };
          },
        }),
      ),
      verify('verify-partial', mixed({ forge: { index: 1, forgery: { rogueSigner: true } } })),
      verify(
        'verify-partial',
        mixed({
          approval: (approval) => Object.assign(approval.packages[1] ?? {}, { logIndex: 5 }),
        }),
      ),
      verify(
        'verify-partial',
        mixed({
          answers: (answers) => {
            const { text } = answers[registry(name)] as { text: string };
            answers[registry(name)] = {
              text: text.replace('"versions":{', '"versions":{"0.1.1":{},'),
            };
          },
        }),
      ),
    ]);
    expectStopped(bytes, name, 'published', /published tarball is not the recorded tarball/);
    expectStopped(provenance, name, 'published', /the attestation signature is invalid/);
    expectStopped(entry, name, 'published', /but 5 was recorded/);
    expectStopped(newer, name, 'published', /there is a newer version: 0\.1\.1/);
  });

  it('checks a staged package as completely as verify-staged', async () => {
    const name = 'yoursearch';
    const [bytes, provenance, another, second, newer] = await Promise.all([
      verify(
        'verify-partial',
        mixed({ npm: (state) => (state.tarballs[stageId(6)] = state.tarballs[stageId(5)] ?? '') }),
      ),
      verify('verify-partial', mixed({ forge: { index: 6, forgery: { rogueSigner: true } } })),
      verify(
        'verify-partial',
        mixed({ npm: (state) => (state.staged.yoursearch = [{ ...staging(6), id: stageId(9) }]) }),
      ),
      verify(
        'verify-partial',
        mixed({ npm: (state) => state.staged.yoursearch?.push({ id: stageId(9) }) }),
      ),
      verify(
        'verify-partial',
        mixed({
          answers: (answers) => {
            answers[registry(name)] = { text: JSON.stringify({ versions: { '0.2.0': {} } }) };
          },
        }),
      ),
    ]);
    expectStopped(bytes, name, 'staged', /the staged tarball is not the checked tarball/);
    expectStopped(provenance, name, 'staged', /the attestation signature is invalid/);
    expectStopped(another, name, 'staged', /staged id is .*0009, expected .*0006/);
    expectStopped(second, name, 'staged', /npm lists 2 stagings, expected exactly one/);
    expectStopped(newer, name, 'staged', /there is a newer version: 0\.2\.0/);
  });

  it('is no substitute for the other two checks, nor its record for the approval record', async () => {
    const [none, all, partial] = await Promise.all([
      verify('verify-partial', mixed({}, 0)),
      verify('verify-partial', mixed({}, 7)),
      verify('verify-partial', mixed()),
    ]);
    expect(none.output).toMatch(
      /\nSTOP: nothing is published, so this is no partial approval\. Approve none of the seven\.\n/,
    );
    expect(all.output).toMatch(/\nSTOP: all seven are published\. Only verify-published\.ts can/);
    for (const result of [none, all]) {
      expect(result.output).not.toMatch(/are as recorded/);
      expect(result.status).toBe(1);
      expect(recordOf(result).passed).toBe(false);
    }
    expectRefused(
      await verify('verify-published', { options: { approval: partial.recordFile ?? '' } }),
      /the approval record does not say when the stagings were verified/,
    );
  });

  it('refuses a folder inside the clone, and a record by another verifier', async () => {
    const other = 'd'.repeat(40);
    const [inside, foreign] = await Promise.all([
      verify('verify-partial', mixed({ options: { 'save-to': verifier } })),
      verify(
        'verify-partial',
        mixed({
          approval: (approval) => Object.assign(approval, { verifier: other }),
          options: { 'approved-by': other },
        }),
      ),
    ]);
    expectRefused(inside, /keep the approval records outside the verifier clone/);
    expectRefused(foreign, /the approval record is by verifier d{40}, expected/);
  });

  it('never replaces a record', async () => {
    const records = at('kept-partial-records');
    mkdirSync(records);
    const scenario = mixed({ now: new Date(), options: { 'save-to': records } });
    expect((await verify('verify-partial', scenario)).status).toBe(0);
    const [file = ''] = readdirSync(records);
    const first = readFileSync(join(records, file), 'utf8');
    const again = await verify('verify-partial', scenario);
    expect(again.output).toMatch(/EEXIST/);
    expect(again.status).toBe(1);
    expect(readdirSync(records)).toEqual([file]);
    expect(readFileSync(join(records, file), 'utf8')).toBe(first);
  });
});

describe.concurrent('check-published-install.ts, as a program', { timeout: TIMEOUT }, () => {
  it('passes, and installs the packages only then', async () => {
    const { status, output, calls } = await verify('check-published-install');
    expect(output).toMatch(/The seven packages of 0\.1\.0 install from the registry and work\./);
    expect(output).toMatch(/This does not verify the release/);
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
      verify('check-published-install', { forge: { index: 6, forgery } }),
      verify('check-published-install', {
        answers: (answers) => {
          answers['https://registry.npmjs.org/yoursearch/-/file.tgz'] = { text: 'other bytes' };
        },
      }),
    ]);
    expect(provenance.output).toMatch(
      /yoursearch: signature: the attestation signature is invalid/,
    );
    expect(bytes.output).toMatch(/yoursearch: the published tarball is not the recorded tarball/);
    for (const { status, output, calls } of [provenance, bytes]) {
      expect(output).toMatch(/nothing was installed, because the checks above failed/);
      expect(status).toBe(1);
      expect(calls).toEqual([]);
    }
  });

  it('exits with 1 and does not run the CLI when npm installed other bytes', async () => {
    const { status, output, calls } = await verify('check-published-install', {
      npm: (state) => {
        const item = state.installed['node_modules/yoursearch'];
        if (item !== undefined) item.integrity = 'sha512-other';
      },
    });
    expect(output).toMatch(/npm installed another yoursearch than the recorded one/);
    expect(status).toBe(1);
    expect(calls).toHaveLength(1);
  });

  it('refuses another commit, another run, a failed one, and other digests', async () => {
    const runUrl = `https://api.github.com/repos/Mahipkaushal/yoursearch/actions/runs/${String(RUN)}`;
    const [commit, run, failed, other, trusted] = await Promise.all([
      verify('check-published-install', { options: { commit: reviewed } }),
      verify('check-published-install', { options: { run: '99' } }),
      verify('check-published-install', {
        answers: (answers) => {
          const { text } = answers[runUrl] as { text: string };
          answers[runUrl] = { text: text.replace('"success"', '"failure"') };
        },
      }),
      verify('check-published-install', { digestsVersion: '0.1.1' }),
      verify('check-published-install', {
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
    { script: 'verify-published.ts', message: /--commit must be a full commit id/ },
    { script: 'verify-partial.ts', message: /--commit must be a full commit id/ },
    { script: 'check-assessment.ts', message: /--assessment <file> is required/ },
    { script: 'check-published-install.ts', message: /is not a release version/ },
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

describe('check-assessment', () => {
  const open = {
    version: '0.0.9',
    package: '@yoursearch/core',
    stageId: '00000000-0000-4000-8000-0000000000ff',
    status: 'UNKNOWN',
    evidence: [{ source: 'session-0.0.9.txt', found: 'SENT without an answer' }],
    couldAffect: true,
    impact: 'a late publication could move the dist-tag latest',
    assessment: 'nobody knows what npm does then',
    disposition: 'INSUFFICIENT_EVIDENCE',
    assessedAt: '2026-01-16T08:50:00.000Z',
  };
  const settled = { ...open, status: 'NOT_PUBLISHED', disposition: 'NO_IMPACT' };
  const unrelated = { ...open, couldAffect: false, disposition: 'NO_IMPACT' };

  it('ends with 0 for the outcomes A and B only, asks npm nothing, and authorizes nothing', async () => {
    const [none, resolved, other] = await Promise.all([
      verify('check-assessment'),
      verify('check-assessment', { requests: [settled] }),
      verify('check-assessment', { requests: [unrelated] }),
    ]);
    expect(none.output).toContain(
      '\nOutcome A: no request is named that could affect this release.\n',
    );
    expect(resolved.output).toMatch(/\nOutcome B: every named request .* is resolved/);
    expect(other.output).toMatch(/\nOutcome A: /);
    // It is shown, although it does not block.
    expect(other.output).toContain('\n@yoursearch/core@0.0.9: UNKNOWN\n');
    for (const result of [none, resolved, other]) {
      expect(result.status).toBe(0);
      expect(result.output).toContain('This does NOT authorize anyone to approve or publish');
      expect(result.output).toContain('\nChecked   TD-31: every request');
      expect(result.output).toContain('\nAssessed  at 2026-01-16T09:00:00.000Z');
      expect(result.output).toContain('It changes the quarantine of no release.');
      expect(result.output).not.toMatch(/BLOCKED/);
      expect(result.calls).toEqual([]);
      expect(result.approved).toBeUndefined();
    }
  });

  it('ends with 1 for the outcome C, with every reason and no exception', async () => {
    const [unknown, claimed, impact] = await Promise.all([
      verify('check-assessment', { requests: [open] }),
      verify('check-assessment', {
        requests: [
          unrelated,
          { ...settled, status: 'UNKNOWN', stageId: '00000000-0000-4000-8000-0000000000fe' },
        ],
      }),
      verify('check-assessment', { requests: [{ ...settled, disposition: 'POTENTIAL_IMPACT' }] }),
    ]);
    expect(unknown.output).toMatch(
      /could affect this release and is UNKNOWN\n.*INSUFFICIENT_EVIDENCE\n/,
    );
    expect(claimed.output).toMatch(/00fe: could affect this release and is UNKNOWN\n/);
    expect(impact.output).toMatch(/the disposition is POTENTIAL_IMPACT\n/);
    for (const result of [unknown, claimed, impact]) {
      expectRefused(result, /\nBLOCKED, outcome C: do not authorize the approval of 0\.1\.0\.\n/);
      expect(result.output).toContain('\nThere is no exception.');
      expect(result.output).not.toMatch(/Outcome [AB]/);
    }
  });

  it('takes no assessment, a missing file, or one of this release for no clean one', async () => {
    const [absent, own, foreign] = await Promise.all([
      verify('check-assessment', { options: { assessment: at('nowhere.json') } }),
      verify('check-assessment', { requests: [{ ...settled, version: VERSION }] }),
      verify('check-assessment', {
        approval: (approval) => Object.assign(approval, { version: '0.2.0' }),
      }),
    ]);
    expectRefused(absent, /ENOENT/);
    expectRefused(own, /request 1 is of this release: strict quarantine applies to it/);
    expectRefused(foreign, /v0\.2\.0/);
    for (const { output } of [absent, own, foreign]) expect(output).not.toMatch(/Outcome [AB]/);
  });

  it('is read by no other check: an open request elsewhere stops none of them', async () => {
    // The file lies next to the other inputs in every run. What the checks say about requests of
    // this release and of others is the same with it and without it.
    const [plain, staged, partial] = await Promise.all([
      verify('verify-staged'),
      verify('verify-staged', { requests: [open] }),
      verify('verify-partial', {
        requests: [open],
        npm: (state) => (state.failing = 'stage list'),
      }),
    ]);
    const shown = (result: Result): string =>
      result.output.replace(/^.*(?:Time|as checked at|keep this file).*$/gm, '');
    expect(plain.status).toBe(0);
    expect(staged.status).toBe(0);
    expect(shown(staged)).toBe(shown(plain));
    for (const result of [plain, staged, partial])
      expect(result.output).toContain(LIMIT.join('\n'));
    expect(partial.output).toMatch(/Approve nothing more in this release\.\n/);
  });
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

  it.each([
    ['verify-staged.ts', ['package-manifest.ts']],
    ['verify-published.ts', ['package-manifest.ts']],
    ['verify-partial.ts', ['package-manifest.ts', 'verify-published.ts', 'verify-staged.ts']],
    ['check-assessment.ts', []],
  ])('%s needs nothing but Node.js and the files next to it', (script, others) => {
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
    visit(script);
    const expected = [
      'main-module.ts',
      'pinned-verifier.ts',
      'provenance/certificate.ts',
      'provenance/der.ts',
      'provenance/error.ts',
      'provenance/log-entry.ts',
      'provenance/trusted-root.ts',
      'provenance/tuf.ts',
      'provenance/verify.ts',
      'release-common.ts',
      script,
      ...others,
    ];
    expect([...seen].sort()).toEqual(expected.sort());
  });

  it('pins the metadata root byte for byte', () => {
    const bytes = readFileSync(join(root, 'scripts', 'provenance', 'tuf-root.json'));
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(
      '27aea7e372aa7864065174f0661784fcf8b0e28b1dbfebeada31a0f1fb19167f',
    );
  });
});

/**
 * The security rules of the workflows (docs/reviews/M5_S3_RELEASE_READINESS_PLAN.md sections 6.10,
 * 7, and 11), and the shell steps of the jobs that run no repository code, executed here with
 * a stand-in for npm.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import { digestTarballs, RELEASE_ORDER, tarballName } from '../release-common.ts';
import { parseStageRecord } from '../pinned-verifier.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const folder = join(root, '.github', 'workflows');
// The YAML parser of @yoursearch/adapters; the root package does not depend on one.
const { parse } = createRequire(join(root, 'packages', 'adapters', 'package.json'))('yaml') as {
  parse: (text: string) => unknown;
};

interface Step {
  readonly name?: string;
  readonly uses?: string;
  readonly run?: string;
  readonly with?: Readonly<Record<string, unknown>>;
}
interface Job {
  readonly permissions?: Readonly<Record<string, string>>;
  readonly 'timeout-minutes'?: number;
  readonly environment?: unknown;
  readonly uses?: string;
  readonly if?: string;
  readonly needs?: unknown;
  readonly steps?: readonly Step[];
}
interface Workflow {
  readonly name?: string;
  readonly on: unknown;
  readonly permissions?: Readonly<Record<string, string>>;
  readonly jobs: Readonly<Record<string, Job>>;
}

const sources = new Map(
  readdirSync(folder).map((file) => [file, readFileSync(join(folder, file), 'utf8')]),
);
const workflows = new Map(
  [...sources].map(([file, text]) => [file, parse(text) as Workflow] as const),
);
const jobs = [...workflows].flatMap(([file, workflow]) =>
  Object.entries(workflow.jobs).map(([id, job]) => ({ id: `${file} ${id}`, file, job })),
);
const steps = jobs.flatMap(({ id, job }) => (job.steps ?? []).map((step) => ({ id, step })));
const job = (id: string): Job => {
  const found = jobs.find((item) => item.id === id)?.job;
  if (found === undefined) throw new Error(`no job ${id}`);
  return found;
};
const script = (id: string, name: string): string => {
  const found = job(id).steps?.find((step) => step.name === name)?.run;
  if (found === undefined) throw new Error(`no step ${name} in ${id}`);
  return found;
};

/**
 * The verifiers of a release that a shell script names, except in a message that it only prints.
 * They belong in the pinned clone. In a workflow they would be the release's own.
 *
 * This is a regression guard and no security boundary. It finds the scripts by their names,
 * in the workflow steps and in the package scripts of the workspace, so that nobody adds such a
 * step by mistake. A verifier that was renamed or copied, a name put together at run time, or
 * another script that imports or starts a verifier passes unnoticed. The install check even does
 * that on purpose: check-published-install.ts imports a function of verify-published.ts. So this
 * test does not prove that no workflow can execute verifier logic. What protects a release is that
 * its verification runs from the pinned clone, and that no result of a workflow stands in for it.
 */
const verifiersIn = (run: string): string[] =>
  run
    .replace(/^\s*echo '[^']*'\s*$/gm, '')
    .match(/\b(?:verify-(?:staged|published|partial)|check-assessment)\b/g) ?? [];

describe('workflows: security rules', () => {
  it('are the five known workflows', () => {
    expect([...sources.keys()].sort()).toEqual([
      'ci-matrix.yml',
      'ci.yml',
      'pages.yml',
      'release-verify.yml',
      'release.yml',
    ]);
  });

  it('pin every action to a full commit SHA with its version in a comment', () => {
    for (const [file, text] of sources) {
      for (const line of text.split('\n').filter((item) => /^\s*(?:- )?uses:/.test(item))) {
        expect(line, file).toMatch(
          /uses: (?:\.\/\.github\/workflows\/ci-matrix\.yml|[\w-]+\/[\w-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+)$/,
        );
      }
    }
  });

  it('use one commit per action everywhere', () => {
    const pins = new Map<string, Set<string>>();
    for (const { step } of steps) {
      const [action, sha] = (step.uses ?? '').split('@');
      if (action === undefined || sha === undefined) continue;
      pins.set(action, (pins.get(action) ?? new Set()).add(sha));
    }
    expect(pins.size).toBe(8);
    for (const [action, shas] of pins) expect(shas.size, action).toBe(1);
  });

  it('have no privileged trigger, and the release and site workflows run only by hand', () => {
    for (const [file, { on }] of workflows) {
      const triggers = Object.keys(on as object).sort();
      if (/^(?:release|pages)/.test(file)) expect(triggers, file).toEqual(['workflow_dispatch']);
      for (const trigger of ['pull_request_target', 'workflow_run', 'issue_comment']) {
        expect(triggers, file).not.toContain(trigger);
      }
    }
  });

  it('grant write permissions to the publish job and the site deployment only', () => {
    const allowed: Readonly<Record<string, unknown>> = {
      'release.yml publish': [['id-token', 'write']],
      'pages.yml deploy': [
        ['pages', 'write'],
        ['id-token', 'write'],
      ],
    };
    for (const { id, file, job: item } of jobs) {
      expect(item.permissions, id).toBeDefined();
      const writes = Object.entries(item.permissions ?? {}).filter(([, level]) => level !== 'read');
      expect(writes, id).toEqual(allowed[id] ?? []);
      const defaults = workflows.get(file)?.permissions;
      expect(defaults, file).toEqual(/^(?:release|pages)/.test(file) ? {} : { contents: 'read' });
    }
    expect(job('release.yml publish').permissions).toEqual({ 'id-token': 'write' });
    expect(job('release.yml rehearsal').permissions).toEqual({});
  });

  // The token of the site deployment must never help to publish a package.
  it('deploy the site from main only, in an environment of its own, without repository code', () => {
    expect(job('pages.yml build').if).toBe("github.ref == 'refs/heads/main'");
    const deploy = job('pages.yml deploy');
    expect(deploy.needs).toBe('build');
    // No condition: one like always() would deploy after a skipped or failed build.
    expect(deploy.if).toBeUndefined();
    expect(deploy.environment).toMatchObject({ name: 'github-pages' });
    expect(deploy.steps?.map((step) => step.uses?.split('@')[0])).toEqual(['actions/deploy-pages']);
    const site = workflows.get('pages.yml')?.jobs ?? {};
    expect(Object.keys(site)).toEqual(['build', 'deploy']);
    expect(sources.get('pages.yml')).not.toMatch(/npm publish|npm stage|environment: npm-publish/);
  });

  it('use no secret except the workflow token, and no npm token', () => {
    for (const [file, text] of sources) {
      expect(text, file).not.toMatch(/secrets[.[]|NODE_AUTH_TOKEN|NPM_TOKEN|registry-url/);
    }
  });

  it('never put an expression into a script of a release workflow', () => {
    for (const { id, step } of steps.filter((item) => item.id.startsWith('release'))) {
      expect(step.run ?? '', id).not.toContain('${{');
    }
  });

  it('limit every job in time', () => {
    for (const { id, job: item } of jobs.filter(({ job: { uses } }) => uses === undefined)) {
      expect(item['timeout-minutes'], id).toBeGreaterThan(0);
    }
  });

  it('use no cache in release jobs, and never keep the checkout credentials', () => {
    for (const { id, step } of steps) {
      if (step.uses?.startsWith('actions/checkout@') === true) {
        expect(step.with?.['persist-credentials'], id).toBe(false);
      }
      if (!id.startsWith('release')) continue;
      expect(step.uses ?? '', id).not.toMatch(/^actions\/cache/);
      if (step.uses?.startsWith('actions/setup-node@') === true) {
        expect(step.with?.['package-manager-cache'], id).toBe(false);
        expect(step.with?.cache, id).toBeUndefined();
      }
    }
  });

  it('publish only from a tag, in the protected environment, without repository code', () => {
    const publish = job('release.yml publish');
    expect(publish.if).toBe("inputs.mode == 'stage' && github.ref_type == 'tag'");
    expect(publish.environment).toBe('npm-publish');
    expect(
      jobs
        .filter((item) => item.job.environment !== undefined)
        .map((item) => item.id)
        .sort(),
    ).toEqual(['pages.yml deploy', 'release.yml publish']);
    const actions = (id: string): string[] =>
      (job(id).steps ?? []).flatMap((step) => step.uses?.split('@')[0] ?? []);
    for (const id of ['release.yml publish', 'release.yml rehearsal']) {
      expect(actions(id)).toEqual(['actions/setup-node', 'actions/download-artifact']);
      const scripts = (job(id).steps ?? []).map((step) => step.run ?? '').join('\n');
      expect(scripts).not.toMatch(/\bpnpm\b|npm (?:ci|install|i|exec|run)\b|npx|scripts\/\S+\.ts"/);
    }
    // The rehearsal checks the tarballs with the very same script.
    expect(script('release.yml rehearsal', 'Check the tarballs')).toBe(
      script('release.yml publish', 'Check the tarballs'),
    );
  });

  it('contain no publishing command outside the publish job, nor do package scripts', () => {
    const forbidden =
      /changeset\s+(?:publish|git-tag|tag)|(?:pnpm|yarn)\s+(?:-\S+\s+)*publish|npm\s+(?:-\S+\s+)*(?:publish|unpublish|dist-tag|deprecate|trust|token|login)|npm\s+stage\s+(?!publish --dry-run )\S+/g;
    const commands = [
      ...steps.map(({ id, step }) => ({ id, text: step.run ?? '' })),
      ...['', ...readdirSync(join(root, 'packages')).map((dir) => join('packages', dir))].map(
        (dir) => {
          const { scripts } = JSON.parse(readFileSync(join(root, dir, 'package.json'), 'utf8')) as {
            scripts?: Record<string, string>;
          };
          return { id: join(dir, 'package.json'), text: Object.values(scripts ?? {}).join('\n') };
        },
      ),
    ];
    const found = commands.flatMap(({ id, text }) =>
      // Comments and messages may name a command.
      (text.replace(/^\s*echo .*$|^.*\bfail\('.*$/gm, '').match(forbidden) ?? []).map(
        (match) => `${id}: ${match}`,
      ),
    );
    expect(found).toEqual(['release.yml publish: npm stage publish']);
    expect(script('release.yml publish', 'Stage the packages')).toContain(
      'npm stage publish --provenance --access public --tag latest "./release-tarballs/$file"',
    );
  });

  it('install a published release without calling that its verification', () => {
    const { inputs } = (
      workflows.get('release-verify.yml')?.on as {
        workflow_dispatch: { inputs: Record<string, { required?: boolean }> };
      }
    ).workflow_dispatch;
    for (const name of ['version', 'release_commit', 'release_run_id']) {
      expect(inputs[name]?.required, name).toBe(true);
    }
    const id = 'release-verify.yml check-install';
    const command = script(id, 'Install and use the published packages');
    expect(command).toContain('node scripts/check-published-install.ts');
    expect(command).toContain('--commit "$COMMIT"');
    expect(workflows.get('release-verify.yml')?.name).toBe('Published install check');
  });

  // Found by name only: see verifiersIn for what this cannot show.
  it('name none of the release verifiers in a step, nor in a package script', () => {
    expect(steps.flatMap(({ id, step }) => verifiersIn(step.run ?? '').map(() => id))).toEqual([]);
    const folders = ['packages', 'examples'].flatMap((parent) =>
      readdirSync(join(root, parent)).map((dir) => join(parent, dir)),
    );
    const manifests = ['', 'benchmarks', ...folders]
      .map((dir) => join(root, dir, 'package.json'))
      .filter((file) => existsSync(file));
    expect(manifests.length).toBeGreaterThan(8);
    for (const file of manifests) {
      const { scripts } = JSON.parse(readFileSync(file, 'utf8')) as {
        scripts?: Record<string, string>;
      };
      expect(verifiersIn(Object.values(scripts ?? {}).join('\n')), file).toEqual([]);
    }
  });

  it('would find a package script that starts a verifier, but not a renamed copy', () => {
    for (const name of [
      'verify-staged',
      'verify-published',
      'verify-partial',
      'check-assessment',
    ]) {
      expect(verifiersIn(`pnpm build && node scripts/${name}.ts --commit x`)).toEqual([name]);
    }
    // The documented limit of a search by name.
    expect(verifiersIn('node scripts/check-release.ts')).toEqual([]);
  });

  it.each(['verify-staged', 'verify-published', 'verify-partial', 'check-assessment'])(
    'would not pass with %s in the workflow after a release',
    (name) => {
      const text = sources.get('release-verify.yml') ?? '';
      const own = 'run: node scripts/check-published-install.ts';
      expect(text).toContain(own);
      for (const command of [
        `node scripts/${name}.ts`,
        `node ./scripts/${name}.ts`,
        `node "$GITHUB_WORKSPACE/scripts/${name}.ts"`,
        `echo 'checking'; node scripts/${name}.ts`,
      ]) {
        const changed = parse(text.replace(own, () => `run: ${command}`)) as Workflow;
        const run = changed.jobs['check-install']?.steps?.at(-1)?.run ?? '';
        expect(run).toContain(command);
        expect(verifiersIn(run), command).toEqual([name]);
      }
      // A message for the maintainer, as release.yml prints it, is no call.
      expect(verifiersIn(`  echo 'Run \`scripts/${name}.ts\` next.'\n`)).toEqual([]);
    },
  );

  it('update actions weekly, and nothing else automatically', () => {
    const { updates } = parse(readFileSync(join(root, '.github', 'dependabot.yml'), 'utf8')) as {
      updates: ReadonlyArray<Record<string, unknown>>;
    };
    expect(updates.map((item) => item['package-ecosystem'])).toEqual(['github-actions']);
    expect(updates[0]?.cooldown).toEqual({ 'default-days': 7 });
  });
});

// Release jobs run on Linux. Git Bash (MSYSTEM) runs the same scripts on a developer's machine.
describe.runIf(process.platform === 'linux' || process.env.MSYSTEM !== undefined)(
  'release.yml: the scripts of the jobs without repository code',
  () => {
    const created: string[] = [];
    afterEach(() => {
      for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true });
    });

    /** A runner's work directory with seven tarballs and a stand-in for npm. */
    function runner(options: { npmVersion?: string; failAt?: string } = {}) {
      const work = mkdtempSync(join(tmpdir(), 'ys-workflow-'));
      created.push(work);
      const tarballs = join(work, 'release-tarballs');
      const bin = join(work, 'bin');
      mkdirSync(tarballs);
      mkdirSync(bin);
      for (const name of RELEASE_ORDER) {
        writeFileSync(join(tarballs, tarballName(name, '0.1.0')), `bytes of ${name}`);
      }
      const digests = digestTarballs(tarballs, '0.1.0');
      writeFileSync(join(tarballs, 'integrity.json'), JSON.stringify(digests));
      writeFileSync(join(tarballs, 'SHA256SUMS'), '');
      const npm = [
        '#!/usr/bin/env bash',
        `if [ "$1" = --version ]; then echo "${options.npmVersion ?? '11.21.3'}"; exit 0; fi`,
        'echo "$*" >> "$RUNNER_TEMP/calls.txt"',
        `case "$*" in *"${options.failAt ?? 'nothing fails'}"*) echo "npm error" >&2; exit 1;; esac`,
        'n=$(wc -l < "$RUNNER_TEMP/calls.txt" | tr -d " ")',
        'echo "npm notice stage Provenance statement published to transparency log: https://search.sigstore.dev/?logIndex=400000000$n" >&2',
        'echo "+ package (staged with id 00000000-0000-4000-8000-00000000000$n)"',
      ].join('\n');
      writeFileSync(join(bin, 'npm'), `${npm}\n`);
      chmodSync(join(bin, 'npm'), 0o755);
      // cmd.exe, which Node.js uses on Windows, does not run the script above.
      writeFileSync(join(bin, 'npm.cmd'), `@echo ${options.npmVersion ?? '11.21.3'}\r\n`);
      const summary = join(work, 'summary.md');
      const run = (text: string, env: Record<string, string> = {}) =>
        spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', text], {
          cwd: work,
          encoding: 'utf8',
          env: {
            ...process.env,
            PATH: `${bin}${delimiter}${process.env.PATH ?? ''}`,
            RUNNER_TEMP: work.replaceAll('\\', '/'),
            GITHUB_STEP_SUMMARY: summary.replaceAll('\\', '/'),
            GITHUB_REF: 'refs/tags/v0.1.0',
            GITHUB_RUN_ID: '1234',
            GITHUB_RUN_ATTEMPT: '1',
            DIGESTS: JSON.stringify(digests),
            ...env,
          },
        });
      const read = (file: string): string => readFileSync(join(work, file), 'utf8');
      const record = (): string => /```json\n([\s\S]*?)```/.exec(read('summary.md'))?.[1] ?? '';
      return { tarballs, digests, run, read, record };
    }
    const check = script('release.yml publish', 'Check the tarballs');
    const stage = script('release.yml publish', 'Stage the packages');
    const rehearse = script('release.yml rehearsal', 'Rehearse staging');

    it('stage the seven packages in order and record what verify-staged needs', () => {
      const { run, read, record } = runner();
      const checked = run(check);
      expect(checked.stderr).toBe('');
      expect(checked.status).toBe(0);
      const staged = run(stage);
      expect(staged.status, staged.stderr).toBe(0);
      expect(read('calls.txt').trim().split('\n')).toEqual(
        RELEASE_ORDER.map(
          (name) =>
            `stage publish --provenance --access public --tag latest ./release-tarballs/${tarballName(name, '0.1.0')}`,
        ),
      );
      const parsed = parseStageRecord(record());
      expect(parsed).toMatchObject({ version: '0.1.0', runId: 1234, runAttempt: 1 });
      expect(parsed.packages[6]).toEqual({
        name: 'yoursearch',
        stageId: '00000000-0000-4000-8000-000000000007',
        logIndex: 4000000007,
      });
    });

    it('rehearse with dry runs only', () => {
      const { run, read } = runner();
      run(check);
      expect(run(rehearse).status).toBe(0);
      const calls = read('calls.txt').trim().split('\n');
      expect(calls).toHaveLength(7);
      for (const call of calls) expect(call).toMatch(/^stage publish --dry-run /);
    });

    it('stop at the first failure and still record what was staged', () => {
      const { run, read, record } = runner({ failAt: 'yoursearch-adapters' });
      run(check);
      expect(run(stage).status).not.toBe(0);
      expect(read('calls.txt').trim().split('\n')).toHaveLength(3);
      const partial = JSON.parse(record()) as { packages: Array<{ name: string }> };
      expect(partial.packages.map((item) => item.name)).toEqual(RELEASE_ORDER.slice(0, 2));
      expect(() => parseStageRecord(record())).toThrow(/exactly the seven/);
    });

    it('stage nothing on another tag', () => {
      const { run, read } = runner();
      run(check);
      expect(run(stage, { GITHUB_REF: 'refs/tags/v0.1.1' }).status).not.toBe(0);
      expect(() => read('calls.txt')).toThrow();
    });

    it('refuse a changed, missing, extra, or renamed tarball, other digests, and an old npm', () => {
      const rejected = (
        change: (r: ReturnType<typeof runner>) => Record<string, string> | undefined,
        options?: Parameters<typeof runner>[0],
      ): string => {
        const r = runner(options);
        const result = r.run(check, change(r));
        expect(result.status).toBe(1);
        return result.stderr;
      };
      const core = tarballName('@yoursearch/core', '0.1.0');
      const nothing = (): undefined => undefined;
      expect(
        rejected(({ tarballs }) => {
          writeFileSync(join(tarballs, core), 'tampered');
          return undefined;
        }),
      ).toMatch(/differs from its recorded digest/);
      expect(
        rejected(({ tarballs }) => {
          rmSync(join(tarballs, core));
          return undefined;
        }),
      ).toMatch(/unexpected files/);
      expect(
        rejected(({ tarballs }) => {
          writeFileSync(join(tarballs, 'extra-1.0.0.tgz'), '');
          return undefined;
        }),
      ).toMatch(/unexpected files/);
      expect(
        rejected(({ digests }) => ({
          DIGESTS: JSON.stringify({ ...digests, packages: digests.packages.slice(1) }),
        })),
      ).toMatch(/exactly the seven packages/);
      expect(
        rejected(({ digests }) => ({
          DIGESTS: JSON.stringify({ ...digests, version: '0.1.0-rc.1' }),
        })),
      ).toMatch(/unexpected version/);
      expect(rejected(nothing, { npmVersion: '11.14.9' })).toMatch(/11\.15\.0 or later/);
    });

    it('compares with SHA-512, as npm does', () => {
      const { digests } = runner();
      const bytes = Buffer.from('bytes of yoursearch');
      expect(digests.packages[6]?.integrity).toBe(
        `sha512-${createHash('sha512').update(bytes).digest('base64')}`,
      );
    });
  },
);

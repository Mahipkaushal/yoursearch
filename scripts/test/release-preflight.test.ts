import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { PUBLISHED_PACKAGES } from '../check-licenses.ts';
import { PUBLISHED, readTarball } from '../package-manifest.ts';
import { BOOTSTRAP_VERSION, makeBootstrapTarballs } from '../make-bootstrap-tarballs.ts';
import { RELEASE_ORDER } from '../release-common.ts';
import {
  environmentProblems,
  fullCiProblems,
  preflight,
  readFileFacts,
  type FileFacts,
  type ReleaseFacts,
} from '../release-preflight.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const each = <T>(value: T): Record<string, T> =>
  Object.fromEntries(RELEASE_ORDER.map((name) => [name, value]));

const files: FileFacts = {
  versions: each('0.1.0'),
  changelogs: each('# Changelog\n\n## 0.1.0\n\n- First release.\n'),
  fixedGroups: [[...RELEASE_ORDER]],
  preMode: false,
  pendingChangesets: [],
  staleVersionModules: [],
};
const release: ReleaseFacts = {
  refType: 'tag',
  refName: 'v0.1.0',
  onMain: true,
  fullCiProblems: [],
  environmentProblems: [],
};
const onMainBranch: ReleaseFacts = {
  ...release,
  refType: 'branch',
  refName: 'main',
  environmentProblems: ['no environment yet'],
};

/** A fetch that answers GitHub API paths from a table; anything else is a 404. */
const api =
  (answers: Record<string, unknown>): typeof fetch =>
  (url) => {
    const path = (url as string).split('/yoursearch')[1]?.split('?')[0] ?? '';
    return Promise.resolve(
      path in answers ? Response.json(answers[path]) : new Response('', { status: 404 }),
    );
  };

describe('release packages', () => {
  it('are the same seven in every list, each after its internal dependencies', () => {
    const names = [...RELEASE_ORDER].sort();
    expect(PUBLISHED.map((p) => p.name)).toEqual([...RELEASE_ORDER]);
    expect([...PUBLISHED_PACKAGES].sort()).toEqual(names);
    expect(readFileFacts().fixedGroups.map((group) => [...group].sort())).toEqual([names]);
    const seen = new Set<string>();
    for (const { dir, name } of PUBLISHED) {
      const manifest = JSON.parse(
        readFileSync(join(root, 'packages', dir, 'package.json'), 'utf8'),
      ) as Record<'dependencies' | 'peerDependencies', Record<string, string> | undefined>;
      const needed = Object.keys({ ...manifest.dependencies, ...manifest.peerDependencies });
      for (const dependency of needed.filter((item) => names.includes(item as never))) {
        expect(seen.has(dependency), `${name} needs ${dependency}`).toBe(true);
      }
      seen.add(name);
    }
  });
});

describe('release preflight', () => {
  it('passes a complete release, candidate, and version pull request', () => {
    expect(preflight('stage', files, release)).toEqual({
      errors: [],
      warnings: [],
      status: 'release',
    });
    const candidate = preflight('dry-run', files, onMainBranch);
    expect(candidate.errors).toEqual([]);
    expect(candidate.warnings).toHaveLength(2);
    expect(candidate.status).toBe('release candidate');
    expect(preflight('version-pr', files).errors).toEqual([]);
  });

  const broken: Array<[string, Partial<FileFacts>, RegExp]> = [
    ['a missing changelog entry', { changelogs: each('## 0.0.9\n') }, /no changelog entry/],
    [
      'a changelog entry that only starts alike',
      { changelogs: each('## 0.1.0-rc.1') },
      /no changelog/,
    ],
    ['prerelease mode', { preMode: true }, /prerelease mode/],
    ['a pending changeset', { pendingChangesets: ['a.md'] }, /pending changeset a\.md/],
    ['a prerelease version', { versions: each('0.1.0-rc.1') }, /not a release version/],
    ['the unversioned state', { versions: each('0.0.0') }, /not a release version/],
  ];
  it.each(broken)(
    'refuses %s, and calls a dry run of it a pipeline check',
    (_, change, message) => {
      const facts = { ...files, ...change };
      expect(preflight('stage', facts, release).errors.join('\n')).toMatch(message);
      expect(preflight('version-pr', facts).errors.join('\n')).toMatch(message);
      const dryRun = preflight('dry-run', facts, onMainBranch);
      expect(dryRun.errors).toEqual([]);
      expect(dryRun.warnings.join('\n')).toMatch(message);
      expect(dryRun.status).toBe('pipeline check');
    },
  );

  const wrong: Array<[string, Partial<FileFacts>, RegExp]> = [
    ['another fixed group', { fixedGroups: [RELEASE_ORDER.slice(1)] }, /fixed group/],
    ['a split fixed group', { fixedGroups: [[...RELEASE_ORDER], []] }, /fixed group/],
    [
      'versions out of lockstep',
      { versions: { ...files.versions, yoursearch: '0.2.0' } },
      /lockstep/,
    ],
    ['a stale version module', { staleVersionModules: ['version.ts'] }, /generate-versions/],
  ];
  it.each(wrong)('refuses %s in every mode', (_, change, message) => {
    const facts = { ...files, ...change };
    for (const mode of ['version-pr', 'dry-run', 'stage'] as const) {
      expect(preflight(mode, facts, release).errors.join('\n'), mode).toMatch(message);
    }
  });

  const unready: Array<[string, Partial<ReleaseFacts>, RegExp]> = [
    ['another tag', { refName: 'v0.1.1' }, /not tag "v0\.1\.0"/],
    ['a branch named like the tag', { refType: 'branch' }, /not tag/],
    ['a commit outside main', { onMain: false }, /not on main/],
    ['missing full CI', { fullCiProblems: ['no full CI'] }, /no full CI/],
    ['a missing environment protection', { environmentProblems: ['no reviewer'] }, /no reviewer/],
  ];
  it.each(unready)('refuses to stage with %s', (_, change, message) => {
    expect(preflight('stage', files, { ...release, ...change }).errors.join('\n')).toMatch(message);
  });

  it('calls a dry run without full CI or outside main a pipeline check', () => {
    for (const change of [{ fullCiProblems: ['no full CI'] }, { onMain: false }]) {
      const { status, errors } = preflight('dry-run', files, { ...onMainBranch, ...change });
      expect(errors).toEqual([]);
      expect(status).toBe('pipeline check');
    }
  });

  it('reads the repository, whose unversioned state passes only as a pipeline check', () => {
    const facts = readFileFacts();
    expect(facts.staleVersionModules).toEqual([]);
    expect(preflight('dry-run', facts, onMainBranch).errors).toEqual([]);
  });
});

describe('release preflight: full CI evidence', () => {
  const commit = 'a'.repeat(40);
  const runs = '/actions/workflows/ci.yml/runs';
  const jobs = '/actions/runs/5/attempts/2/jobs';
  const run = { id: 5, run_attempt: 2, head_sha: commit };
  const determinism = (conclusion: string) => ({
    jobs: [{ name: 'validate / cross-platform determinism', conclusion }],
  });

  it('needs a successful determinism job of a manual run on this commit', async () => {
    const check = (answers: Record<string, unknown>) => fullCiProblems(commit, api(answers));
    expect(
      await check({ [runs]: { workflow_runs: [run] }, [jobs]: determinism('success') }),
    ).toEqual([]);
    const refused: Array<Record<string, unknown>> = [
      { [runs]: { workflow_runs: [] } },
      { [runs]: { workflow_runs: [run] }, [jobs]: determinism('skipped') },
      { [runs]: { workflow_runs: [run] }, [jobs]: { jobs: [] } },
      {
        [runs]: { workflow_runs: [{ ...run, head_sha: 'b'.repeat(40) }] },
        [jobs]: determinism('success'),
      },
      {},
    ];
    for (const answers of refused) expect(await check(answers)).toHaveLength(1);
  });
});

describe('release preflight: the publishing environment', () => {
  const path = '/environments/npm-publish';
  const policies = `${path}/deployment-branch-policies`;
  const environment = {
    can_admins_bypass: false,
    protection_rules: [{ type: 'required_reviewers', reviewers: [{ type: 'User' }] }],
    deployment_branch_policy: { protected_branches: false, custom_branch_policies: true },
  };
  const tags = { branch_policies: [{ name: 'v*', type: 'tag' }] };

  it('must exist with a reviewer, the v* tag rule, and no administrator bypass', async () => {
    const check = (answers: Record<string, unknown>) => environmentProblems(api(answers));
    expect(await check({ [path]: environment, [policies]: tags })).toEqual([]);
    const refused: Array<Record<string, unknown>> = [
      {},
      { [path]: environment },
      { [path]: { ...environment, can_admins_bypass: true }, [policies]: tags },
      { [path]: { ...environment, can_admins_bypass: undefined }, [policies]: tags },
      { [path]: { ...environment, protection_rules: [] }, [policies]: tags },
      { [path]: { ...environment, deployment_branch_policy: null }, [policies]: tags },
      { [path]: environment, [policies]: { branch_policies: [{ name: 'v*', type: 'branch' }] } },
      {
        [path]: environment,
        [policies]: {
          branch_policies: [...tags.branch_policies, { name: 'main', type: 'branch' }],
        },
      },
    ];
    for (const answers of refused) {
      expect(await check(answers), JSON.stringify(answers)).toHaveLength(1);
    }
  });
});

describe('make-bootstrap-tarballs', () => {
  it('writes seven placeholders with a manifest and a README and nothing else', () => {
    const work = mkdtempSync(join(tmpdir(), 'ys-bootstrap-test-'));
    try {
      const written = makeBootstrapTarballs(join(work, 'out'));
      expect(written).toHaveLength(7);
      for (const [index, file] of written.entries()) {
        const name = RELEASE_ORDER[index] ?? '';
        const entries = readTarball(readFileSync(file));
        expect([...entries.keys()].sort()).toEqual(['README.md', 'package.json']);
        const manifest = JSON.parse(entries.get('package.json')?.toString('utf8') ?? '') as object;
        expect(Object.keys(manifest).sort()).toEqual(
          [
            'bugs',
            'description',
            'homepage',
            'license',
            'name',
            'repository',
            'version',
            ...(name.startsWith('@') ? ['publishConfig'] : []),
          ].sort(),
        );
        expect(manifest).toMatchObject({ name, version: BOOTSTRAP_VERSION, license: 'MIT' });
      }
      // Never overwrites: the directory must be new.
      expect(() => makeBootstrapTarballs(join(work, 'out'))).toThrow(/EEXIST/);
    } finally {
      rmSync(work, { recursive: true, force: true, maxRetries: 5 });
    }
  });
});

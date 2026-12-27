/**
 * What an assessment of open approval requests of other versions means for gate B (RELEASING.md,
 * "Open requests of other versions"). release-entry-points.test.ts runs the script itself.
 */
import { describe, expect, it } from 'vitest';

import {
  outcomeOf,
  parseAssessment,
  type AssessedRequest,
  type Assessment,
} from '../check-assessment.ts';
import type { ApprovalRecord } from '../pinned-verifier.ts';
import { RELEASE_ORDER } from '../release-common.ts';

const stageId = (last: string): string => `00000000-0000-4000-8000-00000000000${last}`;
const NOW = new Date('2026-01-16T12:00:00.000Z');
const approval: ApprovalRecord = {
  version: '0.1.1',
  commit: 'a'.repeat(40),
  verifier: 'b'.repeat(40),
  runId: 1234,
  runAttempt: 1,
  verifiedAt: '2026-01-16T08:30:00.000Z',
  packages: RELEASE_ORDER.map((name, index) => ({
    name,
    stageId: stageId(String(index)),
    logIndex: index + 1,
    integrity: '',
    signedAt: '2026-01-15T12:00:00.000Z',
  })),
};
const none: Assessment = {
  version: approval.version,
  commit: approval.commit,
  assessedAt: '2026-01-16T09:00:00.000Z',
  sources: [{ source: 'TD-31', found: 'no open request of another version' }],
  finding: 'NO_REQUESTS',
  requests: [],
};
/** Resolved, relevant, and without an identified impact, unless changed. */
const request: AssessedRequest = {
  version: '0.1.0',
  package: '@yoursearch/core',
  stageId: stageId('a'),
  status: 'NOT_PUBLISHED',
  evidence: [{ source: "npm's support, case 1", found: 'this stage id was cancelled for good' }],
  couldAffect: true,
  impact: 'a late publication would have moved the dist-tag latest',
  assessment: 'it can not be published any more',
  disposition: 'NO_IMPACT',
  assessedAt: '2026-01-16T08:50:00.000Z',
};
const naming = (...changes: readonly object[]): object => ({
  ...none,
  finding: 'REQUESTS',
  requests: changes.map((change, index) => ({
    ...request,
    stageId: stageId(String.fromCodePoint(97 + index)),
    ...change,
  })),
});
const parse = (value: object | string): Assessment =>
  parseAssessment(typeof value === 'string' ? value : JSON.stringify(value), approval, NOW);
const outcome = (...changes: readonly object[]) => outcomeOf(parse(naming(...changes)));
const without = (value: object, field: string): object =>
  Object.fromEntries(Object.entries(value).filter(([name]) => name !== field));

const UNRELATED = { status: 'UNKNOWN', couldAffect: false, disposition: 'NO_IMPACT' };

describe('assessment of other versions: outcomes', () => {
  it('is A when no request is known, with what was checked and when', () => {
    const assessment = parse(none);
    expect(assessment).toEqual(none);
    expect(outcomeOf(assessment)).toEqual({ outcome: 'A', reasons: [] });
  });

  it('is B when each relevant request is resolved and has no identified impact', () => {
    expect(outcome({})).toEqual({ outcome: 'B', reasons: [] });
    expect(outcome({}, { status: 'PUBLISHED' }, UNRELATED).outcome).toBe('B');
  });

  it('is C for a potential impact and for insufficient evidence, also when it is resolved', () => {
    for (const disposition of ['POTENTIAL_IMPACT', 'INSUFFICIENT_EVIDENCE']) {
      for (const status of ['PUBLISHED', 'NOT_PUBLISHED']) {
        expect(outcome({ status, disposition })).toEqual({
          outcome: 'C',
          reasons: [
            `@yoursearch/core@0.1.0, stage id ${stageId('a')}: the disposition is ${disposition}`,
          ],
        });
      }
    }
  });

  it('is C for an UNKNOWN request that could affect the release, whatever its disposition', () => {
    const { outcome: result, reasons } = outcome({ status: 'UNKNOWN', disposition: 'NO_IMPACT' });
    expect(result).toBe('C');
    expect(reasons).toEqual([
      `@yoursearch/core@0.1.0, stage id ${stageId('a')}: could affect this release and is UNKNOWN`,
    ]);
    expect(
      outcome({ status: 'UNKNOWN', disposition: 'INSUFFICIENT_EVIDENCE' }).reasons,
    ).toHaveLength(2);
  });

  it('is C when one of several requests blocks, wherever it stands', () => {
    const blocking = { status: 'UNKNOWN' };
    expect(outcome(blocking, {}, UNRELATED).outcome).toBe('C');
    expect(outcome({}, UNRELATED, blocking).outcome).toBe('C');
  });

  it('is not blocked by an open request that could not affect the release', () => {
    // No quarantine of other versions follows from the mere existence of the request.
    expect(outcome(UNRELATED)).toEqual({ outcome: 'A', reasons: [] });
    expect(outcome({ ...UNRELATED, version: '0.0.0-bootstrap.0' }).outcome).toBe('A');
  });
});

describe('assessment of other versions: what is no assessment', () => {
  it('needs every field, so that a missing one is never read as clean', () => {
    for (const field of Object.keys(none)) {
      expect(() => parse(without(none, field)), field).toThrow(
        /has no "|is for undefined|commit undefined/,
      );
    }
    for (const field of Object.keys(request)) {
      const value = { ...none, finding: 'REQUESTS', requests: [without(request, field)] };
      expect(() => parse(value), field).toThrow(`request 1 has no "${field}"`);
    }
    for (const text of ['', '{', 'null', '[]', '{}']) expect(() => parse(text), text).toThrow();
  });

  it('needs a finding that fits: an empty list alone says nothing', () => {
    expect(() => parse({ ...none, finding: 'REQUESTS' })).toThrow(/names 0 requests/);
    expect(() => parse({ ...naming({}), finding: 'NO_REQUESTS' })).toThrow(/names 1 requests/);
    expect(() => parse({ ...none, finding: 'NONE' })).toThrow(/the finding is "NONE", expected/);
    expect(() => parse({ ...none, requests: null })).toThrow(/no list of requests/);
  });

  it('needs the sources that were checked, for the search and for each request', () => {
    const empty = { source: 'TD-31', found: ' ' };
    for (const sources of [[], null, 'TD-31', [{ source: 'TD-31' }], [empty]]) {
      expect(() => parse({ ...none, sources })).toThrow(/no source|has no "found"|not filled in/);
      expect(() => parse(naming({ evidence: sources }))).toThrow(
        /no source|has no "found"|not filled in/,
      );
    }
  });

  it('needs texts that somebody wrote, not those of the template', () => {
    for (const text of ['', '  ', '<what it could do>', 7, null]) {
      expect(() => parse(naming({ impact: text }))).toThrow(/the impact is not filled in/);
      expect(() => parse(naming({ assessment: text }))).toThrow(/the assessment is not filled in/);
    }
  });

  it('refuses a status, a disposition, or a relevance that it does not know', () => {
    const cases: Array<[object, RegExp]> = [
      [{ status: 'pending' }, /the status is "pending", expected one of UNKNOWN, PUBLISHED/],
      [{ status: 'unknown' }, /the status is "unknown"/],
      [{ status: null }, /the status is null/],
      [{ disposition: 'OK' }, /the disposition is "OK"/],
      [{ couldAffect: 'no' }, /"couldAffect" must be true or false/],
      [{ couldAffect: null }, /"couldAffect" must be true or false/],
      [{ couldAffect: false, disposition: 'INSUFFICIENT_EVIDENCE' }, /could not affect .* but/],
      [{ couldAffect: false, disposition: 'POTENTIAL_IMPACT' }, /could not affect .* but/],
    ];
    for (const [change, message] of cases) expect(() => parse(naming(change))).toThrow(message);
  });

  it('refuses a request that it cannot identify, instead of leaving it out', () => {
    const cases: Array<[object, RegExp]> = [
      [{ package: '@yoursearch/other' }, /the package is "@yoursearch\/other"/],
      [{ stageId: 'abc' }, /no valid stage id/],
      [{ version: 'latest' }, /no valid version/],
      [{ note: 'also core@0.0.9 is open' }, /request 1 has an unknown field "note"/],
    ];
    for (const [change, message] of cases) expect(() => parse(naming(change))).toThrow(message);
    expect(() => parse({ ...none, openRequests: [request] })).toThrow(/unknown field "openReq/);
    expect(() => parse(naming({}, { stageId: request.stageId }))).toThrow(/twice/);
    expect(() => parse({ ...none, finding: 'REQUESTS', requests: ['core'] })).toThrow(
      /request 1 is not an object/,
    );
  });

  it('refuses a repeated field, which JSON.parse would use to drop a request', () => {
    const text = JSON.stringify(naming({ status: 'UNKNOWN' }));
    const dropped = text
      .replace('"finding":"REQUESTS"', '"finding":"REQUESTS","finding":"NO_REQUESTS"')
      .replace(/\}$/, ',"requests":[]}');
    expect(JSON.parse(dropped)).toEqual(none);
    expect(() => parse(dropped)).toThrow(/has a field twice/);
    // Quotes and colons inside a text are no fields.
    const quoted = { ...none, sources: [{ source: 'TD-31 "a": \\', found: '{"b": "c"}' }] };
    expect(parse(quoted)).toEqual(quoted);
  });

  it('refuses a request of the release itself, which stays in strict quarantine', () => {
    const message = /request 1 is of this release: strict quarantine applies to it/;
    expect(() => parse(naming({ version: approval.version }))).toThrow(message);
    expect(() => parse(naming({ stageId: stageId('3') }))).toThrow(message);
    expect(() => parse(naming({ ...UNRELATED, version: approval.version }))).toThrow(message);
  });

  it('must be for exactly this release, and its times must be possible', () => {
    expect(() => parse({ ...none, version: '0.1.0' })).toThrow(
      /is for 0\.1\.0, .* expected 0\.1\.1/,
    );
    expect(() => parse({ ...none, commit: 'c'.repeat(40) })).toThrow(/is for .* expected/);
    expect(() => parse({ ...none, assessedAt: '2026-01-16' })).toThrow(/is not a time/);
    expect(() => parse({ ...none, assessedAt: '2026-01-16T12:00:00.001Z' })).toThrow(/future/);
    expect(() => parse(naming({ assessedAt: 'today' }))).toThrow(/is not a time/);
    expect(() => parse(naming({ assessedAt: '2026-01-16T09:00:00.001Z' }))).toThrow(
      /request 1 was assessed after/,
    );
  });
});

/**
 * Checks the maintainer's assessment of open approval requests of **other versions**, which gate
 * B needs before it can authorize an approval (RELEASING.md, "Open requests of other versions"):
 *
 *   node scripts/check-assessment.ts --verifier <commit> --commit <commit> --approval <file>
 *     --assessment <file>
 *
 * It only reads. It runs from the same clone at the same pinned commit as verify-staged.ts, which
 * wrote the record `--approval`: that one says which release is meant. It asks npm nothing.
 *
 * The outcome follows from what the maintainer wrote, and is one of three:
 *
 * - A: no request is named that could affect this release;
 * - B: such requests are named, all are resolved, and none has an identified impact;
 * - C: anything else. Gate B stays blocked, and there is no exception.
 *
 * A request that is still `UNKNOWN` and could affect this release is always C, whatever its
 * disposition says. Whatever is missing, unknown, or contradictory is an error and never a clean
 * assessment.
 *
 * **It enforces nothing and cannot replace the maintainer's judgment.** It cannot know a request
 * that the file does not name, or whether a statement is true. A or B authorizes no approval,
 * says nothing about whether another version is safe, and changes the quarantine of no release: a
 * request of this release does not belong into the file, and is refused.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { isMain } from './main-module.ts';
import { isUtcTime, recordedRelease, STAGE_ID, type ApprovalRecord } from './pinned-verifier.ts';
import { option, RELEASE_ORDER } from './release-common.ts';

/** `UNKNOWN`, or one of the two ways in which the runbook lets a request be resolved. */
const STATUSES = ['UNKNOWN', 'PUBLISHED', 'NOT_PUBLISHED'] as const;
const DISPOSITIONS = ['NO_IMPACT', 'POTENTIAL_IMPACT', 'INSUFFICIENT_EVIDENCE'] as const;
/** Said explicitly, so that an empty list alone is no finding. */
const FINDINGS = ['NO_REQUESTS', 'REQUESTS'] as const;

/** Something that was looked at, and what it showed. */
export interface EvidenceSource {
  readonly source: string;
  readonly found: string;
}

/** An approval request of another version. */
export interface AssessedRequest {
  readonly version: string;
  readonly package: string;
  readonly stageId: string;
  readonly status: (typeof STATUSES)[number];
  readonly evidence: readonly EvidenceSource[];
  /** Whether it could reasonably affect the release that is to be approved. In doubt, true. */
  readonly couldAffect: boolean;
  /** What it could do to that release, or why it cannot do anything. */
  readonly impact: string;
  readonly assessment: string;
  readonly disposition: (typeof DISPOSITIONS)[number];
  readonly assessedAt: string;
}

export interface Assessment {
  /** The release that is to be approved. */
  readonly version: string;
  readonly commit: string;
  readonly assessedAt: string;
  /** Everything that was searched for open requests. */
  readonly sources: readonly EvidenceSource[];
  readonly finding: (typeof FINDINGS)[number];
  readonly requests: readonly AssessedRequest[];
}

export interface Outcome {
  readonly outcome: 'A' | 'B' | 'C';
  /** Why gate B is blocked. Empty unless the outcome is C. */
  readonly reasons: readonly string[];
}

/** An object with exactly these fields: a field nobody reads could hold something that matters. */
function fieldsOf(value: unknown, names: readonly string[], what: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`${what} is not an object`);
  }
  for (const name of names) {
    if (!Object.hasOwn(value, name)) throw new Error(`${what} has no "${name}"`);
  }
  for (const name of Object.keys(value)) {
    if (!names.includes(name)) throw new Error(`${what} has an unknown field "${name}"`);
  }
  return value as Record<string, unknown>;
}

/** A text that somebody wrote: not empty, and not a placeholder of the runbook's template. */
function textOf(value: unknown, what: string): string {
  if (typeof value !== 'string' || value.trim() === '' || /^\s*<.*>\s*$/s.test(value)) {
    throw new Error(`${what} is not filled in`);
  }
  return value;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], what: string): T {
  const found = allowed.find((item) => item === value);
  if (found === undefined) {
    throw new Error(`${what} is ${JSON.stringify(value)}, expected one of ${allowed.join(', ')}`);
  }
  return found;
}

function timeOf(value: unknown, what: string): string {
  if (!isUtcTime(value)) throw new Error(`${what} is not a time such as 2026-01-16T08:30:00.000Z`);
  return value;
}

function sourcesOf(value: unknown, what: string): EvidenceSource[] {
  if (!Array.isArray(value) || value.length === 0) throw new Error(`${what} names no source`);
  return value.map((item: unknown, index) => {
    const where = `${what}, entry ${String(index + 1)}`;
    const fields = fieldsOf(item, ['source', 'found'], where);
    return {
      source: textOf(fields.source, `${where}: "source"`),
      found: textOf(fields.found, `${where}: "found"`),
    };
  });
}

/** JSON.parse keeps only the last of two fields with one name, and would so drop a request. */
function assertNoRepeatedField(text: string, value: unknown): void {
  const written = [...text.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?/g)].filter(
    (match) => match[1] !== undefined,
  ).length;
  const count = (item: unknown): number =>
    typeof item === 'object' && item !== null
      ? (Array.isArray(item) ? 0 : Object.keys(item).length) +
        Object.values(item).reduce((sum: number, inner) => sum + count(inner), 0)
      : 0;
  if (count(value) !== written) throw new Error('the assessment has a field twice');
}

/** Read an assessment for the release of `approval`. Anything incomplete is an error. */
export function parseAssessment(text: string, approval: ApprovalRecord, now: Date): Assessment {
  const json = JSON.parse(text) as unknown;
  assertNoRepeatedField(text, json);
  const top = fieldsOf(
    json,
    ['version', 'commit', 'assessedAt', 'sources', 'finding', 'requests'],
    'the assessment',
  );
  const { version, commit } = approval;
  if (top.version !== version || top.commit !== commit) {
    throw new Error(
      `the assessment is for ${String(top.version)}, commit ${String(top.commit)}, expected ${version}, commit ${commit}`,
    );
  }
  const assessedAt = timeOf(top.assessedAt, 'the time of the assessment');
  if (Date.parse(assessedAt) > now.getTime()) {
    throw new Error(`the time of the assessment, ${assessedAt}, is in the future`);
  }
  const sources = sourcesOf(top.sources, 'the list of what was checked');
  const finding = oneOf(top.finding, FINDINGS, 'the finding');
  if (!Array.isArray(top.requests)) throw new Error('the assessment has no list of requests');
  if ((finding === 'NO_REQUESTS') !== (top.requests.length === 0)) {
    throw new Error(
      `the finding is ${finding}, but the assessment names ${String(top.requests.length)} requests`,
    );
  }

  const seen = new Set<string>();
  const requests = top.requests.map((item: unknown, index): AssessedRequest => {
    const what = `request ${String(index + 1)}`;
    const fields = fieldsOf(
      item,
      [
        'version',
        'package',
        'stageId',
        'status',
        'evidence',
        'couldAffect',
        'impact',
        'assessment',
        'disposition',
        'assessedAt',
      ],
      what,
    );
    const { stageId } = fields;
    if (typeof stageId !== 'string' || !STAGE_ID.test(stageId)) {
      throw new Error(`${what} has no valid stage id`);
    }
    // Also a placeholder of the bootstrap, whose version is no release version.
    const other = fields.version;
    if (typeof other !== 'string' || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(other)) {
      throw new Error(`${what} has no valid version`);
    }
    if (other === version || approval.packages.some((staged) => staged.stageId === stageId)) {
      throw new Error(
        `${what} is of this release: strict quarantine applies to it, and no assessment lifts that`,
      );
    }
    if (seen.has(stageId)) throw new Error(`the assessment names the stage id ${stageId} twice`);
    seen.add(stageId);
    if (typeof fields.couldAffect !== 'boolean') {
      throw new Error(`${what}: "couldAffect" must be true or false`);
    }
    const disposition = oneOf(fields.disposition, DISPOSITIONS, `${what}: the disposition`);
    if (!fields.couldAffect && disposition !== 'NO_IMPACT') {
      throw new Error(
        `${what} could not affect this release, but its disposition is ${disposition}`,
      );
    }
    const time = timeOf(fields.assessedAt, `${what}: the time of the assessment`);
    if (Date.parse(time) > Date.parse(assessedAt)) {
      throw new Error(`${what} was assessed after the assessment was finished`);
    }
    return {
      version: other,
      package: oneOf(fields.package, RELEASE_ORDER, `${what}: the package`),
      stageId,
      status: oneOf(fields.status, STATUSES, `${what}: the status`),
      evidence: sourcesOf(fields.evidence, `the evidence of ${what}`),
      couldAffect: fields.couldAffect,
      impact: textOf(fields.impact, `${what}: the impact`),
      assessment: textOf(fields.assessment, `${what}: the assessment`),
      disposition,
      assessedAt: time,
    };
  });
  return { version, commit, assessedAt, sources, finding, requests };
}

/** What the assessment means for gate B of its release, and for nothing else. */
export function outcomeOf({ requests }: Assessment): Outcome {
  const relevant = requests.filter((request) => request.couldAffect);
  const reasons = relevant.flatMap(({ package: name, version, stageId, status, disposition }) => {
    const request = `${name}@${version}, stage id ${stageId}`;
    return [
      ...(status === 'UNKNOWN' ? [`${request}: could affect this release and is UNKNOWN`] : []),
      ...(disposition === 'NO_IMPACT' ? [] : [`${request}: the disposition is ${disposition}`]),
    ];
  });
  if (reasons.length > 0) return { outcome: 'C', reasons };
  return { outcome: relevant.length === 0 ? 'A' : 'B', reasons };
}

const MEANING = {
  A: 'no request is named that could affect this release',
  B: 'every named request that could affect this release is resolved, without an identified impact',
} as const;

async function main(): Promise<void> {
  const file = option('assessment');
  if (file === undefined) throw new Error('--assessment <file> is required');
  const { approval } = await recordedRelease();
  const bytes = readFileSync(file);
  const assessment = parseAssessment(bytes.toString('utf8'), approval, new Date());
  const { outcome, reasons } = outcomeOf(assessment);

  console.log(`Assessed  at ${assessment.assessedAt}, by the maintainer's clock`);
  console.log(`sha256    ${createHash('sha256').update(bytes).digest('hex')}`);
  for (const { source, found } of assessment.sources) console.log(`Checked   ${source}: ${found}`);
  for (const request of assessment.requests) {
    console.log(`\n${request.package}@${request.version}: ${request.status}`);
    console.log(`  stage id      ${request.stageId}`);
    console.log(`  could affect  ${request.couldAffect ? 'yes' : 'no'}: ${request.impact}`);
    console.log(`  disposition   ${request.disposition}: ${request.assessment}`);
  }
  if (outcome === 'C') {
    process.exitCode = 1;
    console.log(`\nBLOCKED, outcome C: do not authorize the approval of ${assessment.version}.`);
    for (const reason of reasons) console.log(`  ${reason}`);
    console.log('There is no exception. See RELEASING.md, "Open requests of other versions".');
  } else {
    console.log(`\nOutcome ${outcome}: ${MEANING[outcome]}.`);
    console.log('This does NOT authorize anyone to approve or publish anything, in any version.');
    console.log('What else is needed for that: RELEASING.md, "Approval gates".');
  }
  console.log(
    '\nLIMIT: this follows only from what the file says. A request that it does not name,',
  );
  console.log(
    'or a statement that is wrong, is not noticed. It changes the quarantine of no release.',
  );
}

if (isMain(import.meta.url)) {
  await main();
}

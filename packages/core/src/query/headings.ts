import type { InternalAnalyzer } from '../analysis/analyzer.ts';
import type { StoredDocument } from '../types.ts';
import type { BestHeading, HeadingCandidate } from './contracts.ts';
import type { TermMatcher } from './matching.ts';

/**
 * Choose the best heading (ARCHITECTURE section 7.3). The searchable `headings` field
 * only provides scoring; the stored, ordered heading list identifies which heading
 * matched. Each stored heading is re-analyzed with the index analyzer (locked by its
 * fingerprint), restricted to index terms the engine reported as matching in
 * `headings`. Ranking: distinct query terms covered, then exact matches, then the
 * earliest position.
 */
export function selectBestHeading(
  document: StoredDocument,
  headingMatches: ReadonlySet<string>,
  analyzer: InternalAnalyzer,
  matcher: TermMatcher,
): { best?: BestHeading; candidates: HeadingCandidate[] } {
  if (headingMatches.size === 0) return { candidates: [] };
  const candidates: HeadingCandidate[] = [];
  document.headings.forEach((heading, position) => {
    const covered = new Set<number>();
    const exact = new Set<number>();
    for (const term of analyzer.indexTerms(heading.text)) {
      if (!headingMatches.has(term)) continue;
      const match = matcher.match(term);
      match.queries.forEach((q) => covered.add(q));
      match.exact.forEach((q) => exact.add(q));
    }
    if (covered.size === 0) return;
    candidates.push({
      position,
      text: heading.text,
      ...(heading.anchor === undefined ? {} : { anchor: heading.anchor }),
      coveredTerms: covered.size,
      exactTerms: exact.size,
    });
  });
  candidates.sort(
    (a, b) =>
      b.coveredTerms - a.coveredTerms || b.exactTerms - a.exactTerms || a.position - b.position,
  );
  const top = candidates[0];
  if (top === undefined) return { candidates };
  const best: BestHeading = {
    text: top.text,
    ...(top.anchor === undefined ? {} : { anchor: top.anchor }),
    url: top.anchor === undefined ? document.url : `${document.url}#${top.anchor}`,
  };
  return { best, candidates };
}

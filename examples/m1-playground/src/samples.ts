/** Sample inputs shown at start-up and run by `/demo` (or `--demo`). */
export interface Sample {
  /** Exactly what you would type at the prompt. */
  readonly input: string;
  readonly shows: string;
}

export const samples: readonly Sample[] = [
  { input: 'react server state', shows: 'natural language, ranked by field weights' },
  { input: 'useEffect cleanup', shows: 'code identifier plus the best matching heading' },
  { input: 'vite.config.ts', shows: 'file name kept as one term' },
  { input: '@tanstack/react-query', shows: 'scoped package name' },
  { input: 'XMLHttpRequest', shows: 'PascalCase identifier with an acronym' },
  { input: 'use effect', shows: 'split words find useEffect through index-time sub-terms' },
  { input: 'get_user_by_id', shows: 'snake_case identifier' },
  { input: 'pipeline backpressure', shows: 'heading deep link' },
  { input: 'tsconfg strict', shows: 'typo corrected by fuzzy matching' },
  { input: 'cafe naive', shows: 'accent folding (café, naïve)' },
  { input: 'squash rebase kubernetes', shows: 'AND finds nothing, so the query is relaxed to OR' },
  { input: '/s react que', shows: 'suggestions for the last term, constrained by "react"' },
  { input: '/s deb', shows: 'single-term suggestions from the completion dictionary' },
];

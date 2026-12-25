import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { PUBLISHED_DIRS } from '../build-publish.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const REPOSITORY = 'https://github.com/Mahipkaushal/yoursearch';

/** Every Markdown link target in `text` (inline links only; the READMEs use no references). */
const links = (text: string): string[] =>
  [...text.replace(/```[\s\S]*?```/g, '').matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1] ?? '');

/** GitHub's anchor for a heading (lower case, punctuation dropped, spaces to dashes). */
const slug = (heading: string): string =>
  heading
    .toLowerCase()
    .replace(/[`*_]/g, '')
    .replace(/[^\p{L}\p{N} -]/gu, '')
    .replace(/ /g, '-');

// M5 S2: the READMEs are published to npm, where relative links do not resolve.
describe('package README links', () => {
  for (const dir of PUBLISHED_DIRS) {
    const file = join(root, 'packages', dir, 'README.md');
    const text = readFileSync(file, 'utf8');

    it(`${dir}: links are absolute, and repository links resolve at HEAD on main`, () => {
      expect(text).not.toMatch(/not published yet/i);
      expect(text).not.toMatch(/\bMilestone M\d/);
      for (const target of links(text)) {
        if (target.startsWith('#')) {
          const headings = [...text.matchAll(/^#{1,6} (.+)$/gm)].map((m) => slug(m[1] ?? ''));
          expect(headings, `${dir}: ${target}`).toContain(target.slice(1));
          continue;
        }
        expect(target, `${dir}: ${target}`).toMatch(/^https:\/\//);
        if (!target.startsWith(REPOSITORY)) continue;
        const rest = target.slice(REPOSITORY.length).split('#')[0] ?? '';
        if (rest === '') continue;
        const match = /^\/(blob|tree)\/main\/(.+)$/.exec(rest);
        expect(match, `${dir}: ${target} must point to main`).not.toBeNull();
        const path = join(root, decodeURIComponent(match?.[2] ?? ''));
        expect(existsSync(path), `${dir}: ${target}`).toBe(true);
        expect(statSync(path).isDirectory(), `${dir}: ${target}`).toBe(match?.[1] === 'tree');
      }
    });
  }
});

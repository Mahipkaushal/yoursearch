/**
 * Reads the steps of docs/guide/getting-started.md, so that a test can follow them as a reader
 * would (M5 planning review, criterion E.2). A fenced block is a step if its info string says so:
 *
 *   ```sh                    each line is a command
 *   ```jsx src/main.jsx      a file with this content
 *
 * Other blocks (expected output, a part of a file) are not steps.
 */
export type GuideStep =
  | { readonly kind: 'command'; readonly command: string }
  | { readonly kind: 'file'; readonly path: string; readonly content: string };

const FENCE = /^```([^\n`]*)\n([\s\S]*?)^```$/gm;
/** A relative path without `..`: a guide never writes outside the reader's folder. */
const FILE = /^(?!.*\.\.)[\w-][\w./-]*\.[a-z]+$/;

export function guideSteps(markdown: string): GuideStep[] {
  return [...markdown.replaceAll('\r\n', '\n').matchAll(FENCE)].flatMap(
    ([, info = '', content = '']): GuideStep[] => {
      const [language, path, ...rest] = info.trim().split(/\s+/);
      if (path !== undefined) {
        if (rest.length > 0 || !FILE.test(path)) throw new Error(`not a file name: ${info}`);
        return [{ kind: 'file', path, content }];
      }
      if (language !== 'sh') return [];
      return content
        .split('\n')
        .filter((line) => line.trim() !== '')
        .map((command) => ({ kind: 'command', command }));
    },
  );
}

import rehypeParse from 'rehype-parse';
import { unified } from 'unified';

/** Elements whose content is never indexed (CONTENT_MODEL section 6.1). */
export const DROPPED_ELEMENTS: ReadonlySet<string> = new Set([
  'script',
  'style',
  'template',
  'iframe',
  'noscript',
]);
/** Elements that start a new line of text. */
const BLOCK = new Set([
  'address',
  'article',
  'aside',
  'blockquote',
  'br',
  'dd',
  'details',
  'div',
  'dl',
  'dt',
  'figcaption',
  'figure',
  'footer',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hr',
  'li',
  'main',
  'nav',
  'ol',
  'p',
  'pre',
  'section',
  'summary',
  'table',
  'tr',
  'ul',
]);

interface HastNode {
  readonly type: string;
  readonly tagName?: string;
  readonly value?: string;
  readonly children?: readonly HastNode[];
}

const parser = unified().use(rehypeParse, { fragment: true });

/**
 * Reduce an HTML fragment (raw HTML inside Markdown) to plain text. Nothing is rendered
 * or executed; `script`, `style`, `template`, `iframe`, and `noscript` are dropped. The
 * walk is iterative and stops descending below `maxDepth`.
 */
export function htmlToText(
  html: string,
  maxDepth: number,
): { text: string; truncatedDepth: boolean } {
  const tree = parser.parse(html) as HastNode;
  let out = '';
  let truncatedDepth = false;
  const stack: Array<{ node: HastNode; depth: number } | '\n'> = [{ node: tree, depth: 0 }];
  while (stack.length > 0) {
    const item = stack.pop() as (typeof stack)[number];
    if (item === '\n') {
      out += '\n';
      continue;
    }
    const { node, depth } = item;
    if (node.type === 'text') {
      out += node.value ?? '';
      continue;
    }
    if (node.type !== 'element' && node.type !== 'root') continue;
    const tag = node.tagName ?? '';
    if (DROPPED_ELEMENTS.has(tag)) continue;
    if (depth >= maxDepth) {
      truncatedDepth = true;
      continue;
    }
    const block = BLOCK.has(tag);
    if (block) stack.push('\n');
    const children = node.children ?? [];
    for (let i = children.length - 1; i >= 0; i--) {
      stack.push({ node: children[i] as HastNode, depth: depth + 1 });
    }
    if (block) stack.push('\n');
  }
  return { text: out, truncatedDepth };
}

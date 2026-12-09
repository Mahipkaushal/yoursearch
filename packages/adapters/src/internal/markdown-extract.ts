import GithubSlugger from 'github-slugger';

import { DROPPED_ELEMENTS, htmlToText } from './html.ts';

/** The subset of mdast (plus MDX nodes) the extractor reads. */
export interface MdNode {
  readonly type: string;
  readonly value?: string;
  readonly depth?: number;
  readonly name?: string | null;
  readonly alt?: string | null;
  readonly attributes?: ReadonlyArray<{
    readonly type: string;
    readonly name?: string;
    readonly value?: unknown;
  }>;
  readonly children?: readonly MdNode[];
  readonly position?: { readonly start: { readonly line: number } };
}

export interface ExtractOptions {
  /** Where fenced code blocks go. Inline code always stays in the prose. */
  readonly code: 'field' | 'content' | 'drop';
  readonly anchors: 'github' | 'none';
  readonly maxDepth: number;
  readonly jsx?:
    | {
        readonly excludeComponents: ReadonlySet<string>;
        readonly indexAttributes: ReadonlyMap<string, readonly string[]>;
      }
    | undefined;
}

export interface ExtractedHeading {
  readonly depth: number;
  readonly text: string;
  readonly anchor?: string;
}

export interface Extraction {
  readonly blocks: readonly string[];
  readonly code: readonly string[];
  readonly headings: readonly ExtractedHeading[];
  /** Index into `headings` of the first depth-1 heading, if any. */
  readonly firstH1: number | undefined;
  readonly firstParagraph: string | undefined;
  /** Raw YAML of a leading frontmatter block and the line it starts on. */
  readonly frontmatter: { readonly value: string; readonly line: number } | undefined;
  /** Content below `maxDepth` was dropped. */
  readonly depthExceeded: boolean;
}

/** Nodes whose content is never indexed: MDX ESM and expressions are dropped, never run. */
const DROPPED = new Set([
  'mdxjsEsm',
  'mdxFlowExpression',
  'mdxTextExpression',
  'definition',
  'footnoteReference',
  'imageReference',
]);
const JSX = new Set(['mdxJsxFlowElement', 'mdxJsxTextElement']);

/** Walk a Markdown or MDX tree and collect plain text (CONTENT_MODEL sections 6.1-6.2). */
export function extract(tree: MdNode, options: ExtractOptions): Extraction {
  const state = { depthExceeded: false };
  const blocks: string[] = [];
  const code: string[] = [];
  const headings: ExtractedHeading[] = [];
  const slugger = new GithubSlugger();
  let firstH1: number | undefined;
  let firstParagraph: string | undefined;
  let frontmatter: Extraction['frontmatter'];

  const first = tree.children?.[0];
  if (first?.type === 'yaml') {
    frontmatter = { value: first.value ?? '', line: first.position?.start.line ?? 1 };
  }

  const stack: Array<{ node: MdNode; depth: number }> = [{ node: tree, depth: 0 }];
  while (stack.length > 0) {
    const { node, depth } = stack.pop() as { node: MdNode; depth: number };
    if (depth > options.maxDepth) {
      state.depthExceeded = true;
      continue;
    }
    if (DROPPED.has(node.type) || node.type === 'yaml' || node.type === 'toml') continue;
    switch (node.type) {
      case 'heading': {
        const text = inlineText(node, depth, options, state);
        blocks.push(text);
        const level = node.depth ?? 1;
        // Slug every heading in document order, as rehype-slug does on the rendered page,
        // so anchors match even when the first depth-1 heading later becomes the title.
        const anchor = options.anchors === 'github' ? slugger.slug(text.trim()) : undefined;
        if (level === 1 && firstH1 === undefined) firstH1 = headings.length;
        headings.push({
          depth: level,
          text,
          ...(anchor === undefined || anchor === '' ? {} : { anchor }),
        });
        continue;
      }
      case 'paragraph': {
        const text = inlineText(node, depth, options, state);
        blocks.push(text);
        if (firstParagraph === undefined && text.trim() !== '') firstParagraph = text;
        continue;
      }
      case 'code':
        if (options.code === 'field') code.push(node.value ?? '');
        else if (options.code === 'content') blocks.push(node.value ?? '');
        continue;
      case 'html': {
        const html = htmlToText(node.value ?? '', Math.max(0, options.maxDepth - depth));
        if (html.truncatedDepth) state.depthExceeded = true;
        blocks.push(html.text);
        continue;
      }
      case 'tableRow': {
        blocks.push(
          (node.children ?? [])
            .map((cell) => inlineText(cell, depth + 1, options, state))
            .join(' '),
        );
        continue;
      }
      case 'text':
      case 'inlineCode':
        blocks.push(node.value ?? '');
        continue;
      default:
        break;
    }
    if (JSX.has(node.type)) {
      if (isExcludedElement(node, options)) continue;
      const attributeText = jsxAttributeText(node, options);
      if (attributeText !== '') blocks.push(attributeText);
      if (node.type === 'mdxJsxTextElement') {
        blocks.push(inlineText(node, depth, options, state));
        continue;
      }
    }
    const children = node.children ?? [];
    for (let i = children.length - 1; i >= 0; i--) {
      stack.push({ node: children[i] as MdNode, depth: depth + 1 });
    }
  }

  return {
    blocks,
    code,
    headings,
    firstH1,
    firstParagraph,
    frontmatter,
    depthExceeded: state.depthExceeded,
  };
}

/** Concatenated text of inline content, iterative and depth-bounded. */
function inlineText(
  root: MdNode,
  rootDepth: number,
  options: ExtractOptions,
  state: { depthExceeded: boolean },
): string {
  let out = '';
  // Inline raw HTML arrives as separate nodes: `<script>`, then text, then `</script>`.
  // While inside such a dropped element, its text is skipped.
  let insideDropped: string | undefined;
  const stack: Array<{ node: MdNode; depth: number }> = [];
  const children = root.children ?? [];
  for (let i = children.length - 1; i >= 0; i--)
    stack.push({ node: children[i] as MdNode, depth: rootDepth + 1 });
  while (stack.length > 0) {
    const { node, depth } = stack.pop() as { node: MdNode; depth: number };
    if (depth > options.maxDepth) {
      state.depthExceeded = true;
      continue;
    }
    if (DROPPED.has(node.type) || node.type === 'image') continue;
    if (insideDropped !== undefined) {
      if (node.type === 'html' && closesTag(node.value ?? '', insideDropped))
        insideDropped = undefined;
      continue;
    }
    switch (node.type) {
      case 'text':
      case 'inlineCode':
        out += node.value ?? '';
        continue;
      case 'break':
        out += ' ';
        continue;
      case 'html': {
        const opened = openedDroppedTag(node.value ?? '');
        if (opened !== undefined) {
          insideDropped = opened;
          continue;
        }
        const html = htmlToText(node.value ?? '', Math.max(0, options.maxDepth - depth));
        if (html.truncatedDepth) state.depthExceeded = true;
        out += html.text;
        continue;
      }
      default:
        break;
    }
    if (JSX.has(node.type)) {
      if (isExcludedElement(node, options)) continue;
      const attributeText = jsxAttributeText(node, options);
      if (attributeText !== '') out += ` ${attributeText} `;
    }
    const kids = node.children ?? [];
    for (let i = kids.length - 1; i >= 0; i--)
      stack.push({ node: kids[i] as MdNode, depth: depth + 1 });
  }
  return out;
}

/** The tag name when `html` is only the opening tag of a dropped element (`<script ...>`). */
function openedDroppedTag(html: string): string | undefined {
  const match = /^<([A-Za-z]+)(?:\s[^>]*)?>$/.exec(html.trim());
  const tag = match?.[1]?.toLowerCase();
  return tag !== undefined && DROPPED_ELEMENTS.has(tag) ? tag : undefined;
}

function closesTag(html: string, tag: string): boolean {
  return new RegExp(`^</${tag}\\s*>$`, 'i').test(html.trim());
}

/**
 * JSX elements whose content is not indexed: HTML elements that never carry readable text
 * (`script`, `style`, ...; the same set as raw HTML) and components listed in
 * `jsx.excludeComponents`.
 */
function isExcludedElement(node: MdNode, options: ExtractOptions): boolean {
  const name = node.name ?? '';
  return DROPPED_ELEMENTS.has(name) || options.jsx?.excludeComponents.has(name) === true;
}

/** String-literal values of the attributes listed in `jsx.indexAttributes` for this component. */
function jsxAttributeText(node: MdNode, options: ExtractOptions): string {
  const wanted = options.jsx?.indexAttributes.get(node.name ?? '');
  if (wanted === undefined) return '';
  const parts: string[] = [];
  for (const name of wanted) {
    const attribute = node.attributes?.find(
      (a) => a.type === 'mdxJsxAttribute' && a.name === name && typeof a.value === 'string',
    );
    if (attribute !== undefined) parts.push(attribute.value as string);
  }
  return parts.join(' ');
}

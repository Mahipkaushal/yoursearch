/**
 * Renders page data (src/page-data.ts) as React elements (M4 planning review section 9.5,
 * M4-D19). Text stays text: React escapes it, and nothing is ever inserted as HTML. The
 * page build has already resolved every link and replaced every unsupported construct, so
 * this renders a closed set of node types only.
 *
 * After a page is shown, focus moves to the heading the URL's #anchor names (headings with
 * an anchor take focus through tabIndex -1), or, after a navigation, to the page's first
 * heading; a deep link scrolls to its heading (WCAG 2.4.3, M4 planning review section 8.3).
 * After a navigation to a page that failed to load, focus moves to its error heading.
 *
 * A page prepared by a search selection (src/page-loading.ts) shows on the first render.
 */
import { createElement, useEffect, useRef, useState, type ReactNode } from 'react';

import { withBase } from './base.ts';
import { Diagram } from './Diagram.tsx';
import { SECTION_TITLES, type BlockNode, type InlineNode, type PageData } from './page-data.ts';
import { fetchPageData, peekPrepared, takePrepared, type Loaded } from './page-loading.ts';
import type { SiteLocation } from './router.ts';

function inline(nodes: readonly InlineNode[]): ReactNode[] {
  return nodes.map((node, index) => {
    switch (node.type) {
      case 'text':
        return node.value;
      case 'inlineCode':
        return <code key={index}>{node.value}</code>;
      case 'emphasis':
        return <em key={index}>{inline(node.children)}</em>;
      case 'strong':
        return <strong key={index}>{inline(node.children)}</strong>;
      case 'delete':
        return <del key={index}>{inline(node.children)}</del>;
      case 'break':
        return <br key={index} />;
      case 'link':
        return (
          <a
            key={index}
            href={withBase(node.href)}
            {...(node.internal ? {} : { rel: 'noopener noreferrer' })}
          >
            {inline(node.children)}
          </a>
        );
    }
  });
}

function blocks(nodes: readonly BlockNode[]): ReactNode[] {
  return nodes.map((node, index) => block(node, index));
}

function block(node: BlockNode, key: number): ReactNode {
  switch (node.type) {
    case 'heading':
      return createElement(
        `h${String(node.depth)}`,
        node.id === undefined ? { key } : { key, id: node.id, tabIndex: -1 },
        inline(node.children),
      );
    case 'paragraph':
      return <p key={key}>{inline(node.children)}</p>;
    case 'blockquote':
      return <blockquote key={key}>{blocks(node.children)}</blockquote>;
    case 'list': {
      const items = node.items.map((item, index) => (
        <li key={index}>
          {item.checked === undefined ? null : (
            <span className="task-marker">{item.checked ? '[x] ' : '[ ] '}</span>
          )}
          {blocks(item.children)}
        </li>
      ));
      return node.ordered ? (
        <ol key={key} {...(node.start === undefined ? {} : { start: node.start })}>
          {items}
        </ol>
      ) : (
        <ul key={key}>{items}</ul>
      );
    }
    case 'table': {
      const [head = [], ...body] = node.rows;
      const alignClass = (column: number): string | undefined => {
        const align = node.align[column];
        return align === undefined || align === null ? undefined : `align-${align}`;
      };
      return (
        // Wide tables scroll inside this region, which keyboard users can focus to scroll.
        <div key={key} className="table-scroll" tabIndex={0} role="region" aria-label="Table">
          <table>
            <thead>
              <tr>
                {head.map((cell, column) => (
                  <th key={column} scope="col" className={alignClass(column)}>
                    {inline(cell)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {body.map((row, index) => (
                <tr key={index}>
                  {row.map((cell, column) => (
                    <td key={column} className={alignClass(column)}>
                      {inline(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }
    case 'code':
      return (
        // Long lines scroll inside the block, which keyboard users can focus to scroll.
        <pre
          key={key}
          tabIndex={0}
          {...(node.lang === undefined ? {} : { 'data-lang': node.lang })}
        >
          <code>{node.value}</code>
        </pre>
      );
    case 'diagram':
      return <Diagram key={key} node={node} />;
    case 'thematicBreak':
      return <hr key={key} />;
    case 'callout':
      return (
        <div key={key} className="callout" role="note">
          {node.title === undefined ? null : <p className="callout-title">{node.title}</p>}
          {blocks(node.children)}
        </div>
      );
  }
}

/** The text of inline nodes, without markup (for the contents list). */
function plainText(nodes: readonly InlineNode[]): string {
  return nodes
    .map((node) =>
      node.type === 'text' || node.type === 'inlineCode'
        ? node.value
        : 'children' in node
          ? plainText(node.children)
          : ' ',
    )
    .join('');
}

/**
 * "On this page": the page's second- and third-level headings, on wide screens. Links are
 * same-page anchors, so the router focuses the heading like any other anchor.
 */
function Contents({ page }: { readonly page: PageData }): ReactNode {
  const headings = page.body.flatMap((node) =>
    node.type === 'heading' && node.id !== undefined && (node.depth === 2 || node.depth === 3)
      ? [{ id: node.id, depth: node.depth, text: plainText(node.children) }]
      : [],
  );
  if (headings.length < 2) return null;
  return (
    <nav aria-label="On this page" className="hidden xl:block">
      <div className="sticky top-24 max-h-[calc(100dvh-7rem)] overflow-y-auto border-l border-line pl-4">
        <p className="mb-3 text-xs font-semibold tracking-wider text-muted uppercase">
          On this page
        </p>
        <ul className="space-y-2 text-sm">
          {headings.map((heading) => (
            <li key={heading.id} className={heading.depth === 3 ? 'pl-3' : undefined}>
              <a
                href={`#${heading.id}`}
                className="block text-muted transition-colors hover:text-fg"
              >
                {heading.text}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </nav>
  );
}

/** The page body, for tests and the page component. */
export function PageBody({ page }: { readonly page: PageData }): ReactNode {
  return <>{blocks(page.body)}</>;
}

const LOADING: Loaded = { state: 'loading' };
const FAILED: Loaded = { state: 'error' };

/** One page of the site: loads its data, shows it, and moves focus as described above. */
export function DocPage({
  route,
  location,
}: {
  readonly route: string;
  readonly location: SiteLocation;
}): ReactNode {
  // The state belongs to a route; for a new route, a prepared result shows at once.
  const [shown, setShown] = useState(() => ({ route, loaded: peekPrepared(route) ?? LOADING }));
  const loaded = shown.route === route ? shown.loaded : (peekPrepared(route) ?? LOADING);
  const article = useRef<HTMLElement>(null);
  const errorHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const prepared = peekPrepared(route);
    if (prepared !== undefined) {
      takePrepared(route);
      setShown({ route, loaded: prepared });
      return;
    }
    const controller = new AbortController();
    setShown({ route, loaded: LOADING });
    fetchPageData(route, controller.signal)
      .then((page) => {
        setShown({ route, loaded: { state: 'ready', page } });
      })
      .catch(() => {
        if (!controller.signal.aborted) setShown({ route, loaded: FAILED });
      });
    return () => {
      controller.abort();
    };
  }, [route]);

  const ready = loaded.state === 'ready' ? loaded.page : undefined;
  const failed = loaded.state === 'error';
  useEffect(() => {
    if (ready === undefined) return;
    document.title = `${ready.title} | YourSearch`;
    const target =
      location.hash === ''
        ? location.key === 0
          ? null
          : article.current?.querySelector<HTMLElement>('h1, h2, h3, h4, h5, h6')
        : document.getElementById(location.hash);
    if (target === null || target === undefined) {
      if (location.key > 0) window.scrollTo(0, 0);
      return;
    }
    if (!target.hasAttribute('tabindex')) target.tabIndex = -1;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'start' });
  }, [ready, location.key, location.hash]);

  useEffect(() => {
    if (failed && location.key > 0) errorHeading.current?.focus();
  }, [failed, location.key]);

  if (loaded.state === 'error') {
    return (
      <article className="page doc-prose prose max-w-3xl">
        <h1 ref={errorHeading} tabIndex={-1}>
          Page not available
        </h1>
        <p>This page could not be loaded. Check the connection and reload the page.</p>
      </article>
    );
  }
  if (ready === undefined) {
    return (
      <article className="page" aria-busy="true">
        <p className="loading text-muted">Loading...</p>
      </article>
    );
  }
  return (
    <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_13rem] xl:gap-12">
      <article
        className="page doc-prose prose max-w-3xl min-w-0 prose-headings:tracking-tight"
        ref={article}
      >
        <p className="not-prose mb-3 text-sm font-semibold text-accent">
          {SECTION_TITLES[ready.section]}
        </p>
        <PageBody page={ready} />
        <p className="page-source not-prose mt-12 border-t border-line pt-5 text-sm text-muted">
          Source: <code className="font-mono text-xs">{ready.source}</code>
        </p>
      </article>
      <Contents page={ready} />
    </div>
  );
}

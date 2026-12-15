/**
 * Renders page data (src/page-data.ts) as React elements (M4 planning review section 9.5,
 * M4-D19). Text stays text: React escapes it, and nothing is ever inserted as HTML. The
 * page build has already resolved every link and replaced every unsupported construct, so
 * this renders a closed set of node types only.
 *
 * After a page is shown, focus moves to the heading the URL's #anchor names (headings with
 * an anchor take focus through tabIndex -1), or, after a navigation, to the page's first
 * heading; a deep link scrolls to its heading (WCAG 2.4.3, M4 planning review section 8.3).
 */
import { createElement, useEffect, useRef, useState, type ReactNode } from 'react';

import { pageDataPath, type BlockNode, type InlineNode, type PageData } from './page-data.ts';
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
            href={node.href}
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

/** The page body, for tests and the page component. */
export function PageBody({ page }: { readonly page: PageData }): ReactNode {
  return <>{blocks(page.body)}</>;
}

type Loaded =
  | { readonly state: 'loading' }
  | { readonly state: 'ready'; readonly page: PageData }
  | { readonly state: 'error' };

/** One page of the site: loads its data, shows it, and moves focus as described above. */
export function DocPage({
  route,
  location,
}: {
  readonly route: string;
  readonly location: SiteLocation;
}): ReactNode {
  const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' });
  const article = useRef<HTMLElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoaded({ state: 'loading' });
    fetch(pageDataPath(route), { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
        return (await response.json()) as PageData;
      })
      .then((page) => {
        setLoaded({ state: 'ready', page });
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoaded({ state: 'error' });
      });
    return () => {
      controller.abort();
    };
  }, [route]);

  const ready = loaded.state === 'ready' ? loaded.page : undefined;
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

  if (loaded.state === 'error') {
    return (
      <article className="page">
        <h1>Page not available</h1>
        <p>This page could not be loaded. Check the connection and reload the page.</p>
      </article>
    );
  }
  if (ready === undefined) {
    return (
      <article className="page" aria-busy="true">
        <p className="loading">Loading...</p>
      </article>
    );
  }
  return (
    <article className="page" ref={article}>
      <PageBody page={ready} />
      <p className="page-source">
        Source: <code>{ready.source}</code>
      </p>
    </article>
  );
}

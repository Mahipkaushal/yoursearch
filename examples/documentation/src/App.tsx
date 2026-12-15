/**
 * The documentation site: a header, the page list by section, and the current page. Pages
 * are listed in public/pages/site.json, written by scripts/build-pages.ts. The search
 * dialog joins the header in step S9.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';

import { DocPage } from './DocPage.tsx';
import { PAGE_INDEX_PATH, SECTION_TITLES, type PageIndexEntry, type Section } from './page-data.ts';
import { interceptLinks, useSiteLocation } from './router.ts';

const SECTION_ORDER: readonly Section[] = ['guides', 'docs', 'packages', 'reference'];

type SiteIndex = readonly PageIndexEntry[] | 'loading' | 'error';

function PageList({
  pages,
  current,
}: {
  readonly pages: readonly PageIndexEntry[];
  readonly current: string;
}): ReactNode {
  return SECTION_ORDER.map((section) => {
    const inSection = pages.filter((page) => page.section === section && page.listed);
    if (inSection.length === 0) return null;
    return (
      <section key={section} className="nav-section" aria-labelledby={`nav-${section}`}>
        <h2 id={`nav-${section}`}>{SECTION_TITLES[section]}</h2>
        <ul>
          {inSection.map((page) => (
            <li key={page.route}>
              <a href={page.route} {...(page.route === current ? { 'aria-current': 'page' } : {})}>
                {page.title}
              </a>
            </li>
          ))}
        </ul>
      </section>
    );
  });
}

function Home({ pages }: { readonly pages: readonly PageIndexEntry[] }): ReactNode {
  useEffect(() => {
    document.title = 'YourSearch documentation';
  }, []);
  return (
    <article className="page">
      <h1>YourSearch documentation</h1>
      <p>
        Static-first search for developer content. This site is built from the repository&apos;s own
        documentation, and indexed and searched with YourSearch.
      </p>
      <PageList pages={pages} current="/" />
    </article>
  );
}

function NotFound(): ReactNode {
  useEffect(() => {
    document.title = 'Page not found | YourSearch';
  }, []);
  return (
    <article className="page">
      <h1>Page not found</h1>
      <p>
        There is no page at this address. <a href="/">Go to the start page</a>.
      </p>
    </article>
  );
}

export function App(): ReactNode {
  const location = useSiteLocation();
  const [index, setIndex] = useState<SiteIndex>('loading');

  useEffect(() => {
    fetch(PAGE_INDEX_PATH)
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
        setIndex((await response.json()) as PageIndexEntry[]);
      })
      .catch(() => {
        setIndex('error');
      });
  }, []);

  const routes = useMemo(
    () => new Set(typeof index === 'string' ? [] : index.map((page) => page.route)),
    [index],
  );
  useEffect(() => interceptLinks((path) => path === '/' || routes.has(path)), [routes]);

  let content: ReactNode;
  if (index === 'loading') content = <p className="loading">Loading...</p>;
  else if (index === 'error') {
    content = <p>The list of pages could not be loaded. Reload the page to try again.</p>;
  } else if (location.path === '/') content = <Home pages={index} />;
  else if (routes.has(location.path)) {
    content = <DocPage route={location.path} location={location} />;
  } else content = <NotFound />;

  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="site-header">
        <a className="site-title" href="/">
          YourSearch
        </a>
        <span className="site-subtitle">documentation</span>
      </header>
      <div className="layout">
        <nav className="sidebar" aria-label="Pages">
          {typeof index === 'string' ? null : <PageList pages={index} current={location.path} />}
        </nav>
        <main id="main" tabIndex={-1}>
          {content}
        </main>
      </div>
    </>
  );
}

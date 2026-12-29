/**
 * The documentation site: a sticky header, the page list by section, and the current page.
 * Pages are listed in public/pages/site.json, written by scripts/build-pages.ts. The search
 * dialog (src/search.tsx) and the theme choice (src/theme.tsx) are in the header; the footer
 * says where search runs once its index is loaded. Styled with Tailwind CSS (src/site.css).
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';

import type { ClientState } from '@yoursearch/runtime-browser';
import { useSearchClient } from '@yoursearch/ui/react';

import { withBase } from './base.ts';
import { DocPage } from './DocPage.tsx';
import { PAGE_INDEX_PATH, SECTION_TITLES, type PageIndexEntry, type Section } from './page-data.ts';
import { interceptLinks, useSiteLocation } from './router.ts';
import { createSiteClient, SiteSearch, useClientState } from './search.tsx';
import { ThemeSelect } from './theme.tsx';

const SECTION_ORDER: readonly Section[] = ['guide', 'docs', 'packages', 'reference', 'about'];

const SECTION_SUMMARIES: Readonly<Record<Section, string>> = {
  guide: 'Install, configure, style, and host search on your own site.',
  docs: 'How YourSearch is designed: architecture, content model, and decisions.',
  packages: 'The README of every package in the repository.',
  reference: 'The error codes of the browser client and the core.',
  about: 'How this site is built, and how its own search works.',
};

type SiteIndex = readonly PageIndexEntry[] | 'loading' | 'error';

const listed = (pages: readonly PageIndexEntry[], section: Section): PageIndexEntry[] =>
  pages.filter((page) => page.section === section && page.listed);

/** The sidebar: every listed page by section, the current one marked. */
function PageList({
  pages,
  current,
}: {
  readonly pages: readonly PageIndexEntry[];
  readonly current: string;
}): ReactNode {
  return SECTION_ORDER.map((section) => {
    const inSection = listed(pages, section);
    if (inSection.length === 0) return null;
    // A heading and a list, not a named section: named sections would add a region landmark
    // per group, inside the navigation landmark.
    return (
      <div key={section} className="nav-section mb-6">
        <h2 className="mb-2 px-3 text-xs font-semibold tracking-wider text-muted uppercase">
          {SECTION_TITLES[section]}
        </h2>
        <ul className="space-y-0.5">
          {inSection.map((page) => {
            const isCurrent = page.route === current;
            return (
              <li key={page.route}>
                <a
                  href={withBase(page.route)}
                  className={
                    isCurrent
                      ? 'block rounded-md bg-accent-soft px-3 py-1.5 text-sm font-medium text-accent'
                      : 'block rounded-md px-3 py-1.5 text-sm text-muted transition-colors hover:bg-surface hover:text-fg'
                  }
                  {...(isCurrent ? { 'aria-current': 'page' } : {})}
                >
                  {page.title}
                </a>
              </li>
            );
          })}
        </ul>
      </div>
    );
  });
}

/** The home page: an introduction and a card per section. */
function Home({ pages }: { readonly pages: readonly PageIndexEntry[] }): ReactNode {
  useEffect(() => {
    document.title = 'YourSearch documentation';
  }, []);
  return (
    <div className="page">
      <div className="relative overflow-hidden rounded-2xl border border-line bg-surface px-6 py-12 sm:px-10 sm:py-16">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 size-80 rounded-full bg-glow blur-3xl"
        />
        <p className="relative text-sm font-semibold text-accent">
          Static-first search for developer content
        </p>
        <h1 className="relative mt-3 text-4xl font-bold tracking-tight text-fg sm:text-5xl">
          YourSearch documentation
        </h1>
        <p className="relative mt-5 max-w-2xl text-lg leading-relaxed text-muted">
          This site is built from the repository&apos;s own documentation, indexed at build time,
          and searched in your browser with YourSearch. No server, no third-party service.
        </p>
        <p className="relative mt-6 text-sm text-muted">
          Press{' '}
          <kbd className="rounded-md border border-line bg-canvas px-1.5 py-0.5 font-sans text-xs font-semibold text-fg">
            Ctrl K
          </kbd>{' '}
          (or{' '}
          <kbd className="rounded-md border border-line bg-canvas px-1.5 py-0.5 font-sans text-xs font-semibold text-fg">
            Cmd K
          </kbd>{' '}
          on macOS) to search, or use the search button.
        </p>
      </div>

      <div className="mt-10 grid gap-5 sm:grid-cols-2">
        {SECTION_ORDER.map((section) => {
          const inSection = listed(pages, section);
          if (inSection.length === 0) return null;
          return (
            <div
              key={section}
              className="rounded-xl border border-line bg-canvas p-6 transition-colors hover:border-accent"
            >
              <h2 className="text-lg font-semibold text-fg">{SECTION_TITLES[section]}</h2>
              <p className="mt-1 text-sm text-muted">{SECTION_SUMMARIES[section]}</p>
              <ul className="mt-4 space-y-1.5">
                {inSection.map((page) => (
                  <li key={page.route}>
                    <a
                      href={withBase(page.route)}
                      className="text-sm font-medium text-accent underline-offset-4 hover:underline"
                    >
                      {page.title}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function NotFound(): ReactNode {
  useEffect(() => {
    document.title = 'Page not found | YourSearch';
  }, []);
  return (
    <div className="page py-16 text-center">
      <p className="text-sm font-semibold text-accent">404</p>
      <h1 className="mt-2 text-3xl font-bold tracking-tight text-fg">Page not found</h1>
      <p className="mt-4 text-muted">
        There is no page at this address.{' '}
        <a href={withBase('/')} className="font-medium text-accent underline underline-offset-4">
          Go to the start page
        </a>
        .
      </p>
    </div>
  );
}

/** Where search runs, once known; not a live region (the search components announce). */
function searchStatus(state: ClientState): string {
  switch (state.status) {
    case 'idle':
      return 'Search loads its index when you open it.';
    case 'loading':
      return 'Search is loading its index...';
    case 'ready':
      return state.execution === 'worker'
        ? 'Search runs in a Web Worker.'
        : 'Search runs on the main thread.';
    case 'error':
      return 'Search is not available right now.';
  }
}

/** The site's mark: a magnifier in the brand gradient. Decorative. */
function Logo(): ReactNode {
  return (
    <span
      aria-hidden="true"
      className="grid size-8 place-items-center rounded-lg bg-gradient-to-br from-[#8957e5] to-[#6639ba] text-white shadow-sm"
    >
      <svg
        viewBox="0 0 24 24"
        className="size-4"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
      >
        <circle cx="11" cy="11" r="6.5" />
        <path d="m20 20-4-4" strokeLinecap="round" />
      </svg>
    </span>
  );
}

export function App(): ReactNode {
  const location = useSiteLocation();
  const [index, setIndex] = useState<SiteIndex>('loading');

  useEffect(() => {
    fetch(withBase(PAGE_INDEX_PATH))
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
  const isPage = useCallback((path: string) => path === '/' || routes.has(path), [routes]);
  useEffect(() => interceptLinks(isPage), [isPage]);
  const client = useSearchClient(createSiteClient);
  const search = useClientState(client);

  let content: ReactNode;
  if (index === 'loading') content = <p className="loading text-muted">Loading...</p>;
  else if (index === 'error') {
    content = <p>The list of pages could not be loaded. Reload the page to try again.</p>;
  } else if (location.path === '/') content = <Home pages={index} />;
  else if (routes.has(location.path)) {
    content = <DocPage route={location.path} location={location} />;
  } else content = <NotFound />;

  return (
    <div className="flex min-h-dvh flex-col">
      <a
        className="skip-link sr-only z-50 rounded-md bg-canvas px-3 py-2 font-medium text-fg shadow focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
        href="#main"
      >
        Skip to content
      </a>
      <header className="site-header sticky top-0 z-40 border-b border-line bg-canvas/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[90rem] items-center gap-3 px-4 sm:gap-4 sm:px-6">
          <a className="site-title flex items-center gap-2.5 text-fg" href={withBase('/')}>
            <Logo />
            {/* Very narrow screens (WCAG 1.4.10 reflow at 320 CSS px): the logo alone; the
                name stays the link's accessible name. */}
            <span className="text-lg font-bold tracking-tight max-[26rem]:sr-only">YourSearch</span>
            <span className="hidden rounded-full border border-line px-2 py-0.5 text-xs font-medium text-muted sm:inline">
              docs
            </span>
          </a>
          <div className="site-tools ml-auto flex items-center gap-2 sm:gap-3">
            <SiteSearch client={client} isPage={isPage} />
            <ThemeSelect />
          </div>
        </div>
      </header>
      <div className="layout mx-auto grid w-full max-w-[90rem] flex-1 gap-x-10 px-4 sm:px-6 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <nav
          className="sidebar order-last border-t border-line py-8 lg:sticky lg:top-16 lg:order-none lg:-ml-3 lg:h-[calc(100dvh-4rem)] lg:overflow-y-auto lg:border-t-0 lg:py-10"
          aria-label="Pages"
        >
          {typeof index === 'string' ? null : <PageList pages={index} current={location.path} />}
        </nav>
        <main id="main" tabIndex={-1} className="min-w-0 py-8 lg:py-10">
          {content}
        </main>
      </div>
      <footer className="site-footer border-t border-line">
        <div className="mx-auto flex max-w-[90rem] flex-wrap items-center justify-between gap-2 px-4 py-6 text-sm text-muted sm:px-6">
          <p>Built from this repository&apos;s documentation and searched with YourSearch.</p>
          <p
            data-search-status={search.status}
            {...(search.status === 'ready' ? { 'data-search-execution': search.execution } : {})}
          >
            {searchStatus(search)}
          </p>
        </div>
      </footer>
    </div>
  );
}

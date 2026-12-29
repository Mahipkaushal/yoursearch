/**
 * The page data the site renders (M4 planning review section 9.5, M4-D19). scripts/build-pages.ts
 * turns Markdown and MDX into these nodes and writes them as JSON; DocPage.tsx renders them
 * to React elements. The set is closed: the build maps every other mdast node to one of
 * these (or drops it) and warns, so the renderer never meets an unknown type, and nothing
 * in the data is HTML. Shared by the build (Node) and the site (browser): no imports.
 */

export type InlineNode =
  | { readonly type: 'text'; readonly value: string }
  | { readonly type: 'inlineCode'; readonly value: string }
  | { readonly type: 'emphasis' | 'strong' | 'delete'; readonly children: readonly InlineNode[] }
  | { readonly type: 'break' }
  | {
      readonly type: 'link';
      /** A site route with an optional `#anchor`, an `#anchor` alone, or a safe absolute URL. */
      readonly href: string;
      /** True for routes of this site, which the router handles without reloading. */
      readonly internal: boolean;
      readonly children: readonly InlineNode[];
    };

export type TableAlign = 'left' | 'center' | 'right' | null;

export type BlockNode =
  | {
      readonly type: 'heading';
      readonly depth: 1 | 2 | 3 | 4 | 5 | 6;
      /** The github-slugger anchor, equal to the one the Markdown adapter stores. */
      readonly id?: string;
      readonly children: readonly InlineNode[];
    }
  | { readonly type: 'paragraph'; readonly children: readonly InlineNode[] }
  | { readonly type: 'blockquote'; readonly children: readonly BlockNode[] }
  | {
      readonly type: 'list';
      readonly ordered: boolean;
      readonly start?: number;
      readonly items: ReadonlyArray<{
        /** Task list state, shown as a read-only text marker; absent for ordinary items. */
        readonly checked?: boolean;
        readonly children: readonly BlockNode[];
      }>;
    }
  | {
      readonly type: 'table';
      readonly align: readonly TableAlign[];
      /** The first row is the header. */
      readonly rows: ReadonlyArray<ReadonlyArray<readonly InlineNode[]>>;
    }
  | { readonly type: 'code'; readonly lang?: string; readonly value: string }
  /**
   * A Mermaid diagram, drawn at build time (scripts/render-diagrams.ts) into two static SVG
   * images on this site, for the light and the dark scheme. `code` is its source, which the
   * page also offers as the diagram's text alternative.
   */
  | {
      readonly type: 'diagram';
      readonly code: string;
      readonly light: string;
      readonly dark: string;
      readonly width: number;
      readonly height: number;
    }
  | { readonly type: 'thematicBreak' }
  /** The allowlisted MDX component `<Callout title="...">`. */
  | { readonly type: 'callout'; readonly title?: string; readonly children: readonly BlockNode[] };

export type Section = 'guide' | 'docs' | 'packages' | 'reference' | 'about';

export interface PageData {
  readonly route: string;
  readonly title: string;
  readonly section: Section;
  /** The repository path of the source, shown on the page. */
  readonly source: string;
  /** Shown in the page lists; error codes are reached through their overview instead. */
  readonly listed: boolean;
  readonly body: readonly BlockNode[];
}

export interface PageIndexEntry {
  readonly route: string;
  readonly title: string;
  readonly section: Section;
  readonly listed: boolean;
}

/** Where the page data of a route is published (below the site root). The home page has none. */
export function pageDataPath(route: string): string {
  return `/pages${route}.json`;
}

/** Where the list of every page is published (no route is `/site`, so it cannot collide). */
export const PAGE_INDEX_PATH = '/pages/site.json';

export const SECTION_TITLES: Readonly<Record<Section, string>> = {
  guide: 'User guide',
  docs: 'Design documents',
  packages: 'Packages',
  reference: 'Reference',
  about: 'About this site',
};

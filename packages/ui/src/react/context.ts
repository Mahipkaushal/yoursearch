/**
 * The contexts `SearchProvider` fills and the hooks and components read. Internal:
 * applications reach them through the hooks only.
 */
import { createContext } from 'react';

import type {
  SearchController,
  SearchControllerState,
  SearchSelection,
} from '../controller/index.ts';
import { DEFAULT_MESSAGES, type SearchMessages } from './messages.ts';

export interface SearchContextValue {
  readonly controller: SearchController;
  /** The snapshot at creation: the server snapshot for useSyncExternalStore. */
  readonly initialState: SearchControllerState;
  /** controller.subscribe, bound once, so useSyncExternalStore never resubscribes. */
  readonly subscribe: (listener: () => void) => () => void;
  /**
   * The element of the provider's SearchResults panel, so SearchBox can tell a blur into the
   * panel (its buttons) from a blur that leaves the search.
   */
  readonly panel: { current: HTMLElement | null };
  /**
   * The root element of the provider's SearchBox (the input and Clear search), so the results
   * panel can tell a blur back into the search box from a blur that leaves the search.
   */
  readonly searchBox: { current: HTMLElement | null };
  /** Called on every selection, before onSelect or the default navigation (SearchDialog closes). */
  readonly selectionListeners: Set<(selection: SearchSelection) => void>;
}

export const SearchContext = createContext<SearchContextValue | null>(null);
SearchContext.displayName = 'YourSearch';

export const MessagesContext = createContext<SearchMessages>(DEFAULT_MESSAGES);
MessagesContext.displayName = 'YourSearchMessages';

/**
 * Set by SearchDialog for its content. In the dialog the results panel is always shown,
 * Escape closes the dialog, and leaving the input does not collapse the listbox.
 */
export const DialogContext = createContext<{ readonly close: () => void } | null>(null);
DialogContext.displayName = 'YourSearchDialog';

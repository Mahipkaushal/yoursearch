/**
 * The contexts `SearchProvider` fills and the hooks read. Internal: applications reach them
 * through the hooks only.
 */
import { createContext } from 'react';

import type { SearchController, SearchControllerState } from '../controller/index.ts';
import { DEFAULT_MESSAGES, type SearchMessages } from './messages.ts';

export interface SearchContextValue {
  readonly controller: SearchController;
  /** The snapshot at creation: the server snapshot for useSyncExternalStore. */
  readonly initialState: SearchControllerState;
  /** controller.subscribe, bound once, so useSyncExternalStore never resubscribes. */
  readonly subscribe: (listener: () => void) => () => void;
}

export const SearchContext = createContext<SearchContextValue | null>(null);
SearchContext.displayName = 'YourSearch';

export const MessagesContext = createContext<SearchMessages>(DEFAULT_MESSAGES);
MessagesContext.displayName = 'YourSearchMessages';

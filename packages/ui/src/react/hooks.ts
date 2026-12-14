/**
 * The React hooks (M4 planning review section 6.2). They use only APIs that React 18.3 has
 * (TD-29 M4-D4): useSyncExternalStore, useInsertionEffect, useContext, and the basic hooks.
 */
import {
  useContext,
  useEffect,
  useInsertionEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import type {
  SearchClientLike,
  SearchController,
  SearchControllerState,
} from '../controller/index.ts';
import { MessagesContext, SearchContext, type SearchContextValue } from './context.ts';
import type { SearchMessages } from './messages.ts';

function useSearchContext(hook: string): SearchContextValue {
  const value = useContext(SearchContext);
  if (value === null) throw new Error(`${hook} must be used inside a <SearchProvider>`);
  return value;
}

/** The provider's controller, for imperative calls (for example setQuery from a URL). */
export function useSearchController(): SearchController {
  return useSearchContext('useSearchController').controller;
}

/**
 * Subscribe to part of the controller state. The component re-renders only when the selected
 * value changes by `isEqual` (default Object.is). The selector may be an inline function.
 *
 * On the server and during hydration the state is the controller's initial snapshot, so both
 * sides render the same markup.
 */
export function useSearchState<T>(
  selector: (state: SearchControllerState) => T,
  isEqual: (a: T, b: T) => boolean = Object.is,
): T {
  const { controller, initialState, subscribe } = useSearchContext('useSearchState');
  // The last value this component rendered, so a new selector (an inline function on every
  // render) that selects an equal value returns the same object.
  const rendered = useRef<{ readonly value: T } | null>(null);
  const [getSnapshot, getServerSnapshot] = useMemo(() => {
    let memo: { readonly state: SearchControllerState; readonly value: T } | undefined;
    const select = (state: SearchControllerState): T => {
      if (memo?.state === state) return memo.value;
      const next = selector(state);
      const previous = memo ?? rendered.current;
      const value = previous !== null && isEqual(previous.value, next) ? previous.value : next;
      memo = { state, value };
      return value;
    };
    return [() => select(controller.getState()), () => select(initialState)] as const;
  }, [controller, initialState, selector, isEqual]);
  const value = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  useEffect(() => {
    rendered.current = { value };
  }, [value]);
  return value;
}

/**
 * Create a search client with `factory` after mount (never during render, so never on the
 * server), destroy it when the component unmounts, and return null until it exists.
 *
 * Only the factory current when the effect sets up is called: a new function on a later
 * render (an inline arrow function) never recreates the client. To create a different client
 * (another manifest URL or options), change the `key` of the component that calls this hook.
 *
 * The hook owns the client it created: the application must not destroy it, and neither
 * `SearchProvider` nor the controller ever does. In React's StrictMode (development) the
 * effect sets up, cleans up, and sets up again: the first client is destroyed before the
 * second is created, and with the default `preload: 'none'` it never loads anything.
 */
export function useSearchClient<C extends SearchClientLike & { destroy(): void }>(
  factory: () => C,
): C | null {
  const [client, setClient] = useState<C | null>(null);
  const latest = useRef(factory);
  // Updated before any effect of the same commit runs, so a StrictMode replay uses the
  // latest factory; never written during render.
  useInsertionEffect(() => {
    latest.current = factory;
  });
  useEffect(() => {
    const created = latest.current();
    setClient(created);
    return () => {
      // null first: no render committed after this cleanup sees the destroyed client.
      setClient(null);
      created.destroy();
    };
  }, []);
  return client;
}

/** The messages of the nearest provider, merged over the defaults. Internal (components). */
export function useSearchMessages(): SearchMessages {
  return useContext(MessagesContext);
}

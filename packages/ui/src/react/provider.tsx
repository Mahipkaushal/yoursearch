/**
 * `SearchProvider` (M4 planning review section 6.2): one controller per provider, connected
 * to the `client` prop. Every component inside reads the same controller, so one search
 * session sends one request per query.
 */
import {
  useEffect,
  useId,
  useInsertionEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import {
  createSearchController,
  type SearchClientLike,
  type SearchControllerOptions,
  type SearchSelection,
} from '../controller/index.ts';
import { MessagesContext, SearchContext, type SearchContextValue } from './context.ts';
import { MESSAGE_KEYS, resolveMessages, type SearchMessages } from './messages.ts';

export interface SearchProviderProps extends Omit<SearchControllerOptions, 'idPrefix'> {
  /**
   * The client to search with, for example from useSearchClient. null renders an idle UI (on
   * the server, and on the client until the client exists). A different client reconnects:
   * the controller cancels its request and searches the current query again.
   */
  readonly client: SearchClientLike | null;
  /** Replaces some or all of the default words. Keep function messages stable (module scope). */
  readonly messages?: Partial<SearchMessages>;
  readonly children?: ReactNode;
}

interface Callbacks {
  readonly onSelect: SearchControllerOptions['onSelect'];
  readonly onSubmit: SearchControllerOptions['onSubmit'];
  readonly onQueryChange: SearchControllerOptions['onQueryChange'];
}

/**
 * Provide a search controller to the components inside.
 *
 * The options `debounceMs`, `pageSize`, `maxOffset`, `facets`, `initialQuery`, and
 * `initialFilters` are read once, when the provider mounts; to change them, give the provider
 * a new `key`. The callbacks `onSelect`, `onSubmit`, and `onQueryChange` may change on every
 * render: the latest one is called. Element ids come from useId, so they match between the
 * server and the browser.
 */
export function SearchProvider(props: SearchProviderProps): ReactNode {
  const { client, messages, children, onSelect, onSubmit, onQueryChange } = props;
  const idPrefix = useId();
  const callbacks = useRef<Callbacks>({ onSelect, onSubmit, onQueryChange });
  useInsertionEffect(() => {
    callbacks.current = { onSelect, onSubmit, onQueryChange };
  });

  // Created once (construction is pure: no timers, no client calls). StrictMode may run this
  // initializer twice; the extra controller is discarded unused.
  const [context] = useState((): SearchContextValue => {
    const {
      client: _client,
      messages: _messages,
      children: _children,
      onSelect: _onSelect,
      onSubmit: _onSubmit,
      onQueryChange: _onQueryChange,
      ...structural
    } = props;
    const controller = createSearchController({
      ...structural,
      idPrefix,
      onSelect: (selection: SearchSelection) => callbacks.current.onSelect?.(selection),
      onSubmit: (query: string) => callbacks.current.onSubmit?.(query),
      onQueryChange: (query: string) => callbacks.current.onQueryChange?.(query),
    });
    return {
      controller,
      initialState: controller.getState(),
      subscribe: (listener) => controller.subscribe(listener),
    };
  });

  // Connect in an effect, never during render. The controller is never disposed here:
  // StrictMode runs this cleanup and then the effect again on the same controller.
  useEffect(
    () => (client === null ? undefined : context.controller.connect(client)),
    [context, client],
  );

  // A new merged object only when a message changes, not on every render.
  const resolved = useMemo(
    () => resolveMessages(messages),
    MESSAGE_KEYS.map((key) => messages?.[key]),
  );

  return (
    <SearchContext.Provider value={context}>
      <MessagesContext.Provider value={resolved}>{children}</MessagesContext.Provider>
    </SearchContext.Provider>
  );
}

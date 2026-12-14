/**
 * `SearchResults` (M4 planning review section 6.3): the listbox of results, "load more",
 * "no results", and the error with its retry button. Options are not interactive elements
 * (M4-D9): they contain no links, buttons, or tab stops, and a primary-button click or Enter
 * in the input selects one. There is no middle-click handling.
 */
import { memo, useContext, useEffect, useRef, type MouseEvent, type ReactNode } from 'react';

import type { SearchResult } from '@yoursearch/core';

import type { SearchController } from '../controller/index.ts';
import { classNames, reactAttributes } from './attributes.ts';
import { DialogContext, SearchContext } from './context.ts';
import { Highlight } from './highlight.tsx';
import { useSearchController, useSearchMessages, useSearchState } from './hooks.ts';

export interface SearchResultsProps {
  readonly className?: string;
  /**
   * Replaces the default option content (title, heading, snippet). The option element itself
   * stays. Keep the function stable (module scope or useCallback): a new function re-renders
   * every option. The content must not be interactive (no links or buttons).
   */
  readonly renderResult?: (
    result: SearchResult,
    context: { readonly index: number; readonly active: boolean },
  ) => ReactNode;
}

/** The default option content: the highlighted title, the best heading, and the snippet. */
function DefaultResult({ result }: { readonly result: SearchResult }): ReactNode {
  return (
    <>
      <Highlight
        className="ys-result-title"
        text={result.document.title}
        ranges={result.titleHighlights}
      />
      {result.bestHeading === undefined ? null : (
        <span className="ys-result-heading">{result.bestHeading.text}</span>
      )}
      {result.snippet.text === '' ? null : (
        <Highlight
          className="ys-result-snippet"
          text={result.snippet.text}
          ranges={result.snippet.highlights}
        />
      )}
    </>
  );
}

interface OptionProps {
  readonly controller: SearchController;
  readonly result: SearchResult;
  readonly index: number;
  readonly active: boolean;
  /** aria-setsize: part of the props, so a new total re-renders the option. */
  readonly setSize: number;
  readonly renderResult: SearchResultsProps['renderResult'];
}

/** One option. Memoized: moving the active option re-renders the old and the new one only. */
const ResultOption = memo(function ResultOption({
  controller,
  result,
  index,
  active,
  renderResult,
}: OptionProps): ReactNode {
  const element = useRef<HTMLLIElement>(null);
  useEffect(() => {
    // Keep the active option visible without moving focus out of the input (WCAG 2.4.11).
    if (active) element.current?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const onClick = (event: MouseEvent<HTMLLIElement>): void => {
    // Only the primary button: other buttons fire auxclick, which is not handled (M4-D9).
    if (event.button !== 0) return;
    controller.select(index, {
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      shiftKey: event.shiftKey,
    });
  };

  return (
    <li
      ref={element}
      {...reactAttributes(controller.getOptionAttributes(index))}
      className={classNames('ys-result', active && 'ys-result-active')}
      onClick={onClick}
    >
      {renderResult === undefined ? (
        <DefaultResult result={result} />
      ) : (
        renderResult(result, { index, active })
      )}
    </li>
  );
});

/** The results panel: the listbox, and the messages and buttons that go with it. */
export function SearchResults({ className, renderResult }: SearchResultsProps): ReactNode {
  const controller = useSearchController();
  const context = useContext(SearchContext);
  const dialog = useContext(DialogContext);
  const messages = useSearchMessages();
  const results = useSearchState((s) => s.results);
  const activeIndex = useSearchState((s) => s.activeIndex);
  const status = useSearchState((s) => s.status);
  const total = useSearchState((s) => s.total);
  const resultsKey = useSearchState((s) => s.resultsKey);
  const hasMore = useSearchState((s) => s.hasMore);
  const error = useSearchState((s) => s.error);
  const expanded = useSearchState((s) => s.expanded);
  const { ids } = controller;

  const panel = useRef<HTMLDivElement | null>(null);
  const setPanel = (element: HTMLDivElement | null): void => {
    panel.current = element;
    if (context !== null) context.panel.current = element;
  };

  // A button that disappears while focused (the last page loaded, or a retry succeeded)
  // would drop focus to the page: move it back to the input instead.
  const focusedButton = useRef<HTMLButtonElement | null>(null);
  const retryShown = error?.retryable === true;
  useEffect(() => {
    const button = focusedButton.current;
    const dropped = document.activeElement === null || document.activeElement === document.body;
    if (button !== null && !button.isConnected && dropped) {
      focusedButton.current = null;
      document.getElementById(ids.combobox)?.focus();
    }
  }, [hasMore, retryShown, ids]);

  const visible = dialog !== null || expanded;
  const noResults =
    status === 'ready' && resultsKey !== null && resultsKey.q !== '' && results.length === 0;

  return (
    <div
      ref={setPanel}
      className={classNames('ys-results-panel', className)}
      hidden={!visible}
      onMouseDown={(event) => {
        // A primary-button press inside the panel keeps focus in the input, so the listbox
        // does not collapse before the click lands. Other buttons keep their default.
        if (event.button === 0) event.preventDefault();
      }}
      onBlur={(event) => {
        // Focus left the panel's buttons for somewhere other than the input: collapse.
        if (dialog !== null) return;
        const next = event.relatedTarget;
        const inside =
          next instanceof Node &&
          (panel.current?.contains(next) === true ||
            next === document.getElementById(ids.combobox));
        if (!inside) controller.setExpanded(false);
      }}
    >
      <ul
        {...reactAttributes(controller.getListboxAttributes())}
        className="ys-results"
        aria-label={messages.resultsLabel}
      >
        {results.map((result, index) => (
          <ResultOption
            key={`${String(index)}:${result.id}`}
            controller={controller}
            result={result}
            index={index}
            active={index === activeIndex}
            setSize={total ?? results.length}
            renderResult={renderResult}
          />
        ))}
      </ul>
      {noResults ? <p className="ys-empty">{messages.noResults(resultsKey.q)}</p> : null}
      {error === null ? null : (
        <div className="ys-error">
          <p className="ys-error-message">{messages.error(error)}</p>
          {error.retryable ? (
            <button
              type="button"
              className="ys-retry"
              onFocus={(event) => {
                focusedButton.current = event.currentTarget;
              }}
              onClick={() => {
                controller.retry();
              }}
            >
              {messages.retry}
            </button>
          ) : null}
        </div>
      )}
      {hasMore ? (
        <button
          type="button"
          className="ys-load-more"
          onFocus={(event) => {
            focusedButton.current = event.currentTarget;
          }}
          onClick={() => {
            controller.loadMore();
          }}
        >
          {messages.loadMore}
        </button>
      ) : null}
    </div>
  );
}

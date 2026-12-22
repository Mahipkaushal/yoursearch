/**
 * `SearchResults` (M4 planning review section 6.3): the listbox of results, "load more",
 * "no results", and the error with its retry button. Options are not interactive elements
 * (M4-D9): they contain no links, buttons, or tab stops, and a primary-button click or Enter
 * in the input selects one. There is no middle-click handling.
 *
 * Each result is a row (`li.ys-result`, presentational) of two parts (manual check M-3):
 *
 * - the option (`.ys-result-option`, role option): the title alone. Its name is its visible
 *   text (WCAG 2.5.3, label in name), and a screen reader says the title and the position
 *   ("2 of 12") without reading the whole result first;
 * - the details (`.ys-result-details`), such as the heading and the snippet: shown in the
 *   row, hidden from the accessibility tree there, and read as the option's description
 *   (aria-describedby).
 *
 * A click anywhere on the row selects the result. The active row has `data-ys-active`.
 */
import { memo, useContext, useEffect, useRef, type MouseEvent, type ReactNode } from 'react';

import type { SearchResult } from '@yoursearch/core';

import type { SearchController } from '../controller/index.ts';
import { classNames, reactAttributes } from './attributes.ts';
import { DialogContext, SearchContext } from './context.ts';
import { Highlight } from './highlight.tsx';
import { useSearchController, useSearchMessages, useSearchState } from './hooks.ts';

/** The content of one result, from `renderResult`. */
export interface ResultContent {
  /** In the option: its accessible name. Keep it to the title. */
  readonly title: ReactNode;
  /**
   * Beside the option, in the same row: its description, read after the name and the
   * position each time the option becomes active, so keep it short. Omit for none.
   */
  readonly details?: ReactNode;
}

export interface SearchResultsProps {
  readonly className?: string;
  /**
   * Replaces the default content of a result (the title; the heading and the snippet as
   * details). The row and the option element stay. Keep the function stable (module scope
   * or useCallback): a new function re-renders every option. Nothing in it may be
   * interactive (no links or buttons).
   */
  readonly renderResult?: (
    result: SearchResult,
    context: { readonly index: number; readonly active: boolean },
  ) => ResultContent;
}

/** The default content: the highlighted title; the best heading and the snippet as details. */
function defaultResult(result: SearchResult): ResultContent {
  const heading = result.bestHeading?.text;
  const snippet = result.snippet.text;
  return {
    title: (
      <Highlight
        className="ys-result-title"
        text={result.document.title}
        ranges={result.titleHighlights}
      />
    ),
    details:
      heading === undefined && snippet === '' ? undefined : (
        <>
          {heading === undefined ? null : <span className="ys-result-heading">{heading}</span>}
          {snippet === '' ? null : (
            <Highlight
              className="ys-result-snippet"
              text={snippet}
              ranges={result.snippet.highlights}
            />
          )}
        </>
      ),
  };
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

/** One result row. Memoized: moving the active option re-renders the old and the new one. */
const ResultOption = memo(function ResultOption({
  controller,
  result,
  index,
  active,
  renderResult,
}: OptionProps): ReactNode {
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => {
    // Keep the active row visible without moving focus out of the input (WCAG 2.4.11).
    if (active) row.current?.scrollIntoView({ block: 'nearest' });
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

  const content =
    renderResult === undefined ? defaultResult(result) : renderResult(result, { index, active });
  const option = controller.getOptionAttributes(index);
  const detailsId = `${option.id ?? ''}-details`;
  const hasDetails =
    content.details !== undefined && content.details !== null && content.details !== false;

  return (
    <li
      ref={row}
      role="presentation"
      className="ys-result"
      {...(active ? { 'data-ys-active': 'true' } : {})}
      onClick={onClick}
    >
      <div
        {...reactAttributes(option)}
        className="ys-result-option"
        {...(hasDetails ? { 'aria-describedby': detailsId } : {})}
      >
        {content.title}
      </div>
      {hasDetails ? (
        <div id={detailsId} className="ys-result-details" aria-hidden="true">
          {content.details}
        </div>
      ) : null}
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
        // Focus left the panel's buttons for somewhere outside the search (the search box
        // holds the input and Clear search): collapse.
        if (dialog !== null) return;
        const next = event.relatedTarget;
        const inside =
          next instanceof Node &&
          (panel.current?.contains(next) === true ||
            context?.searchBox.current?.contains(next) === true ||
            next === document.getElementById(ids.combobox));
        if (!inside) controller.setExpanded(false);
      }}
    >
      {/* Not a Tab stop (F-13): the listbox is the scroll container, and Chromium and Firefox
          make a scrolling element keyboard-focusable. Its options are reached from the input
          (aria-activedescendant); focus on the list itself would leave the combobox. */}
      <ul
        {...reactAttributes(controller.getListboxAttributes())}
        className="ys-results"
        aria-label={messages.resultsLabel}
        tabIndex={-1}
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
          className="ys-more"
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

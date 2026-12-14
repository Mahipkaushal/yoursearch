/**
 * `SearchBox` (M4 planning review section 6.3): the input (role combobox), a clear button,
 * and the live status region. The controller decides; this component forwards events and
 * renders the controller's attributes.
 */
import {
  useContext,
  useRef,
  type ChangeEvent,
  type CompositionEvent,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';

import type { SearchAnnouncement, SearchKeyInput } from '../controller/index.ts';
import { classNames, reactAttributes } from './attributes.ts';
import { DialogContext, SearchContext } from './context.ts';
import { useSearchController, useSearchMessages, useSearchState } from './hooks.ts';
import type { SearchMessages } from './messages.ts';

export interface SearchBoxProps {
  readonly className?: string;
  /** Focus the input when the component mounts. Inside SearchDialog the input is always focused on open. */
  readonly autoFocus?: boolean;
}

function announcementText(
  announcement: SearchAnnouncement | null,
  messages: SearchMessages,
): string {
  if (announcement === null) return '';
  switch (announcement.kind) {
    case 'loading':
      return messages.loading;
    case 'results':
      return announcement.total === 0
        ? messages.noResults(announcement.query)
        : messages.results(announcement.total, announcement.query, announcement.relaxed);
    case 'error':
      return messages.error(announcement.error);
  }
}

/** A `<input type="search">` with the combobox attributes, a clear button, and the status region. */
export function SearchBox({ className, autoFocus }: SearchBoxProps): ReactNode {
  const controller = useSearchController();
  const context = useContext(SearchContext);
  const dialog = useContext(DialogContext);
  const messages = useSearchMessages();
  const input = useRef<HTMLInputElement>(null);
  const query = useSearchState((s) => s.query);
  // The attributes depend on these values only; selecting them re-renders this component
  // exactly when the attributes change.
  useSearchState((s) => s.expanded);
  useSearchState((s) => s.activeIndex);
  const announcement = useSearchState((s) => s.announcement);
  const { ids } = controller;

  const onChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const native = event.nativeEvent as Partial<InputEvent>;
    controller.setQuery(event.currentTarget.value, { composing: native.isComposing === true });
  };

  const onCompositionEnd = (event: CompositionEvent<HTMLInputElement>): void => {
    // Some engines send the last input event before compositionend: schedule the final text.
    controller.setQuery(event.currentTarget.value);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    // The controller's key input: keyCode 229 marks an IME key in engines that report
    // isComposing late (section 5.6).
    const native: SearchKeyInput = event.nativeEvent;
    const composing = native.isComposing || native.keyCode === 229;
    if (dialog !== null && !composing) {
      if (event.key === 'Escape') {
        // In the dialog, Escape closes it (and never clears the search field natively).
        event.preventDefault();
        dialog.close();
        return;
      }
      // In the dialog the results stay visible: Tab moves on without collapsing.
      if (event.key === 'Tab') return;
    }
    if (event.key === 'Tab' && !event.shiftKey && panelHasControls()) {
      // Tab moves into the results panel (load more, retry): keep it open.
      return;
    }
    if (controller.handleKeyDown(native)) event.preventDefault();
  };

  const panelHasControls = (): boolean =>
    context?.panel.current?.querySelector('button:not([disabled])') != null;

  const onBlur = (event: FocusEvent<HTMLInputElement>): void => {
    if (dialog !== null) return;
    const next = event.relatedTarget;
    if (next instanceof Node && context?.panel.current?.contains(next) === true) return;
    controller.setExpanded(false);
  };

  const clear = (): void => {
    controller.setQuery('');
    input.current?.focus();
  };

  const text = announcementText(announcement, messages);

  return (
    <div className={classNames('ys-search-box', className)}>
      <label className="ys-label" htmlFor={ids.combobox}>
        {messages.inputLabel}
      </label>
      <input
        ref={input}
        {...reactAttributes(controller.getComboboxAttributes())}
        className="ys-input"
        type="search"
        value={query}
        placeholder={messages.placeholder}
        spellCheck={false}
        autoCapitalize="none"
        autoCorrect="off"
        enterKeyHint="search"
        autoFocus={autoFocus}
        onChange={onChange}
        onCompositionEnd={onCompositionEnd}
        onKeyDown={onKeyDown}
        onFocus={() => {
          controller.activate();
        }}
        onBlur={onBlur}
      />
      {query === '' ? null : (
        <button type="button" className="ys-clear" aria-label={messages.clear} onClick={clear}>
          <span aria-hidden="true">×</span>
        </button>
      )}
      <div id={ids.status} className="ys-status" role="status">
        {/* A new node per announcement, so repeated text is announced again. */}
        {text === '' || announcement === null ? null : <span key={announcement.id}>{text}</span>}
      </div>
    </div>
  );
}

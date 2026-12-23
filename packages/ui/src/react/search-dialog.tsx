/**
 * `SearchDialog` (M4 planning review section 6.3, M4-D15): a trigger button and a native
 * modal `<dialog>` (showModal: the page behind is inert, no portal and no focus trap are
 * needed) holding SearchBox, SearchFilters, and SearchResults.
 *
 * - Opens from the trigger and from Ctrl+K or ⌘+K anywhere in the page; the input is focused.
 * - Closes with Escape, the close button, a click on the backdrop, or a selection (without
 *   Ctrl or ⌘). The open state always follows the dialog's `close` event, because engines
 *   with close watchers may close it even when `cancel` is prevented.
 * - On close, focus returns to the element that had it before opening, if it still exists,
 *   unless the application has already moved focus elsewhere (after a selection, a
 *   single-page app focuses the page it shows).
 * - The query and the results stay while the dialog is closed.
 */
import {
  useContext,
  useEffect,
  useId,
  useInsertionEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react';

import type { SearchSelection } from '../controller/index.ts';
import { classNames } from './attributes.ts';
import { DialogContext, SearchContext } from './context.ts';
import { useSearchController, useSearchMessages } from './hooks.ts';
import { SearchBox } from './search-box.tsx';
import { SearchFilters, type SearchFiltersProps } from './search-filters.tsx';
import { SearchResults } from './search-results.tsx';

export interface SearchDialogProps {
  /** Controlled open state. Update it from onOpenChange. */
  readonly open?: boolean;
  /** Uncontrolled initial open state. Default false. */
  readonly defaultOpen?: boolean;
  readonly onOpenChange?: (open: boolean) => void;
  /** Global shortcut. Default 'mod+k' (Ctrl+K, and ⌘+K on macOS); false disables it. */
  readonly shortcut?: 'mod+k' | false;
  /** Passed to the default SearchFilters; omitted means no filter panel. */
  readonly filters?: SearchFiltersProps['fields'];
  /** Replaces the default dialog content (SearchBox, SearchFilters, SearchResults). */
  readonly children?: ReactNode;
  readonly className?: string;
}

const isShortcut = (event: KeyboardEvent): boolean =>
  (event.key === 'k' || event.key === 'K') &&
  (event.ctrlKey || event.metaKey) &&
  !event.altKey &&
  !event.shiftKey &&
  !event.isComposing;

/** The shortcut's label, decided after mount (it depends on the platform). */
function shortcutLabel(): string {
  const platform =
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ??
    navigator.platform;
  return /mac|iphone|ipad/i.test(platform) ? '⌘ K' : 'Ctrl K';
}

/** A trigger button and a modal search dialog. */
export function SearchDialog({
  open,
  defaultOpen = false,
  onOpenChange,
  shortcut = 'mod+k',
  filters,
  children,
  className,
}: SearchDialogProps): ReactNode {
  const controller = useSearchController();
  const context = useContext(SearchContext);
  const messages = useSearchMessages();
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  /** The element to give focus back to on close. */
  const restore = useRef<Element | null>(null);
  const [uncontrolled, setUncontrolled] = useState(defaultOpen);
  const isOpen = open ?? uncontrolled;
  const [label, setLabel] = useState<string | null>(null);

  // The latest state and callbacks, for the listeners registered once below.
  const latest = useRef({ isOpen, open, onOpenChange });
  useInsertionEffect(() => {
    latest.current = { isOpen, open, onOpenChange };
  });

  const setOpen = (next: boolean): void => {
    const current = latest.current;
    if (current.isOpen === next) return;
    if (current.open === undefined) setUncontrolled(next);
    current.onOpenChange?.(next);
  };
  const setOpenRef = useRef(setOpen);
  useInsertionEffect(() => {
    setOpenRef.current = setOpen;
  });
  // Stable, so the dialog content does not re-render when this component does.
  const [dialogContext] = useState(() => ({
    close: () => {
      setOpenRef.current(false);
    },
  }));

  const focusInput = (): void => {
    dialog.current?.querySelector<HTMLInputElement>('input[role="combobox"]')?.focus();
  };

  // Open and close the native dialog to match the state.
  useEffect(() => {
    const element = dialog.current;
    if (element === null) return;
    if (isOpen && !element.open) {
      const active = document.activeElement;
      restore.current = active !== null && active !== document.body ? active : trigger.current;
      element.showModal();
      focusInput();
      controller.activate();
    } else if (!isOpen && element.open) {
      element.close();
    }
  }, [isOpen, controller]);

  // The dialog's own close (Escape through cancel, form method=dialog, close()) updates the
  // state and restores focus. Registered once; reads the latest state through refs.
  useEffect(() => {
    const element = dialog.current;
    if (element === null) return;
    const onClose = (): void => {
      setOpenRef.current(false);
      const target = restore.current;
      restore.current = null;
      // Only when focus is lost (on the body) or still in the closed dialog. The close event
      // comes after the commit that closed the dialog, so an application may already have
      // moved focus on purpose: a single-page app focuses the heading it navigated to.
      const active = document.activeElement;
      const lost = active === null || active === document.body || element.contains(active);
      if (lost && target instanceof HTMLElement && target.isConnected) target.focus();
    };
    element.addEventListener('close', onClose);
    return () => {
      element.removeEventListener('close', onClose);
    };
  }, []);

  // A selection closes the dialog, unless Ctrl or ⌘ opened it in another tab.
  useEffect(() => {
    if (context === null) return;
    const listener = (selection: SearchSelection): void => {
      if (!selection.modifiers.ctrlKey && !selection.modifiers.metaKey) setOpenRef.current(false);
    };
    context.selectionListeners.add(listener);
    return () => {
      context.selectionListeners.delete(listener);
    };
  }, [context]);

  // The global shortcut, from anywhere in the page (also inside other inputs).
  useEffect(() => {
    if (shortcut === false) return;
    setLabel(shortcutLabel());
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!isShortcut(event)) return;
      // Also stops the browser's own Ctrl+K (Firefox focuses its search bar).
      event.preventDefault();
      if (latest.current.isOpen) focusInput();
      else setOpenRef.current(true);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      setLabel(null);
    };
  }, [shortcut]);

  const onDialogClick = (event: MouseEvent<HTMLDialogElement>): void => {
    // A click on the backdrop targets the dialog element itself, outside its box.
    const element = dialog.current;
    if (element === null || event.target !== element) return;
    const box = element.getBoundingClientRect();
    const outside =
      event.clientX < box.left ||
      event.clientX > box.right ||
      event.clientY < box.top ||
      event.clientY > box.bottom;
    if (outside) setOpen(false);
  };

  const activate = (): void => {
    controller.activate();
  };

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="ys-dialog-trigger"
        aria-haspopup="dialog"
        aria-keyshortcuts={shortcut === false ? undefined : 'Control+K Meta+K'}
        onClick={() => {
          setOpen(true);
        }}
        onFocus={activate}
        onPointerEnter={activate}
      >
        <span className="ys-dialog-trigger-label">{messages.trigger}</span>
        {label === null ? null : <kbd className="ys-shortcut">{label}</kbd>}
      </button>
      <dialog
        ref={dialog}
        className={classNames('ys-dialog', className)}
        aria-labelledby={titleId}
        onClick={onDialogClick}
      >
        <div className="ys-dialog-content">
          <h2 id={titleId} className="ys-dialog-title">
            {messages.dialogTitle}
          </h2>
          <DialogContext.Provider value={dialogContext}>
            {children ?? (
              <>
                <SearchBox />
                {filters === undefined ? null : <SearchFilters fields={filters} />}
                <SearchResults />
              </>
            )}
          </DialogContext.Provider>
          <button
            type="button"
            className="ys-dialog-close"
            aria-label={messages.close}
            onClick={() => {
              setOpen(false);
            }}
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>
      </dialog>
    </>
  );
}

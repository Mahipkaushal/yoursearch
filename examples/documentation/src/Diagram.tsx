/**
 * A Mermaid diagram of a page: the build drew it into two static SVG images, one per color
 * scheme (scripts/render-diagrams.ts). CSS shows the image of the current scheme and hides
 * the other (display: none also hides it from assistive technology). The Mermaid source,
 * in a disclosure below, is the text alternative.
 *
 * Reading help:
 * - zoom out, zoom in, and fit to width, above the diagram; a wide diagram scrolls sideways
 *   in its frame, which keyboard users can focus;
 * - full screen: a modal dialog over the page, opened by its button or a click on the
 *   diagram, fitted to the screen at first, with the same zoom controls. Escape, the close
 *   button, or a click on the backdrop closes it, and focus returns to the full-screen
 *   button.
 *
 * Zooming changes the images' width and height attributes: no inline styles, so the strict
 * CSP holds. The zoom level is announced politely.
 */
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react';

import { withBase } from './base.ts';
import type { BlockNode } from './page-data.ts';

type DiagramNode = Extract<BlockNode, { type: 'diagram' }>;

/** Zoom levels, relative to the size the build drew the diagram at. */
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4;
const STEP = 1.25;

const clamp = (zoom: number): number => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));

/** What kind of Mermaid diagram a source draws, from its first word. */
export function diagramKind(code: string): string {
  const first = /^\s*(\w[\w-]*)/.exec(code)?.[1] ?? '';
  if (first === 'flowchart' || first === 'graph') return 'Flowchart';
  if (first.startsWith('stateDiagram')) return 'State diagram';
  if (first === 'sequenceDiagram') return 'Sequence diagram';
  return 'Diagram';
}

/** The zoom that fits the diagram into an element's content box (never above 1 for width). */
function fitZoom(node: DiagramNode, box: HTMLElement | null, height: boolean): number {
  if (box === null) return 1;
  const style = getComputedStyle(box);
  const width =
    box.clientWidth - parseFloat(style.paddingInlineStart) - parseFloat(style.paddingInlineEnd);
  let zoom = width / node.width;
  if (height) {
    const available =
      box.clientHeight - parseFloat(style.paddingBlockStart) - parseFloat(style.paddingBlockEnd);
    zoom = Math.min(zoom, available / node.height, 2);
  } else {
    zoom = Math.min(zoom, 1);
  }
  return clamp(zoom);
}

function Icon({ path }: { readonly path: string }): ReactNode {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-4"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={path} />
    </svg>
  );
}

const ICONS = {
  zoomOut: 'M5 12h14',
  zoomIn: 'M12 5v14M5 12h14',
  fit: 'M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4',
  fullScreen: 'M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7',
  close: 'M6 6l12 12M18 6 6 18',
} as const;

function ToolButton({
  label,
  icon,
  onClick,
  disabled = false,
  buttonRef,
}: {
  readonly label: string;
  readonly icon: keyof typeof ICONS;
  readonly onClick: () => void;
  readonly disabled?: boolean;
  readonly buttonRef?: RefObject<HTMLButtonElement | null>;
}): ReactNode {
  return (
    <button
      ref={buttonRef}
      type="button"
      className="diagram-button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon path={ICONS[icon]} />
    </button>
  );
}

/** Zoom out, the level, zoom in, and fit. */
function ZoomControls({
  zoom,
  setZoom,
  fit,
  fitLabel,
}: {
  readonly zoom: number;
  readonly setZoom: (zoom: number) => void;
  readonly fit: () => void;
  readonly fitLabel: string;
}): ReactNode {
  return (
    <>
      <ToolButton
        label="Zoom out"
        icon="zoomOut"
        disabled={zoom <= MIN_ZOOM}
        onClick={() => {
          setZoom(clamp(zoom / STEP));
        }}
      />
      <span className="diagram-zoom" aria-live="polite">
        {Math.round(zoom * 100)}%
      </span>
      <ToolButton
        label="Zoom in"
        icon="zoomIn"
        disabled={zoom >= MAX_ZOOM}
        onClick={() => {
          setZoom(clamp(zoom * STEP));
        }}
      />
      <ToolButton label={fitLabel} icon="fit" onClick={fit} />
    </>
  );
}

function Images({
  node,
  zoom,
  alt,
}: {
  readonly node: DiagramNode;
  readonly zoom: number;
  readonly alt: string;
}): ReactNode {
  const size = {
    width: Math.round(node.width * zoom),
    height: Math.round(node.height * zoom),
    alt,
    decoding: 'async',
  } as const;
  return (
    <>
      <img className="diagram-light" src={withBase(node.light)} {...size} />
      <img className="diagram-dark" src={withBase(node.dark)} {...size} />
    </>
  );
}

export function Diagram({ node }: { readonly node: DiagramNode }): ReactNode {
  const kind = diagramKind(node.code);
  const alt = `${kind}, described by its Mermaid source below`;
  const titleId = useId();
  const [zoom, setZoom] = useState(1);
  const [fullZoom, setFullZoom] = useState(1);
  const [open, setOpen] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);

  // Open and close the native dialog to match the state.
  useEffect(() => {
    const element = dialog.current;
    if (element === null) return;
    if (open && !element.open) {
      element.showModal();
      setFullZoom(fitZoom(node, body.current, true));
    } else if (!open && element.open) {
      element.close();
    }
  }, [open, node]);

  // Escape and close() end in the close event: follow it, and give focus back.
  useEffect(() => {
    const element = dialog.current;
    if (element === null) return;
    const onClose = (): void => {
      setOpen(false);
      opener.current?.focus();
    };
    element.addEventListener('close', onClose);
    return () => {
      element.removeEventListener('close', onClose);
    };
  }, []);

  const openFull = (): void => {
    setOpen(true);
  };

  return (
    <figure className="diagram not-prose">
      <div className="diagram-toolbar" role="group" aria-label={`${kind} view`}>
        <ZoomControls
          zoom={zoom}
          setZoom={setZoom}
          fitLabel="Fit to width"
          fit={() => {
            setZoom(fitZoom(node, frame.current, false));
          }}
        />
        <ToolButton label="Full screen" icon="fullScreen" onClick={openFull} buttonRef={opener} />
      </div>
      {/* A click opens the full-screen view (the button above does it from the keyboard). */}
      <div
        ref={frame}
        className="diagram-frame"
        tabIndex={0}
        role="region"
        aria-label={kind}
        onClick={(event) => {
          if (event.target instanceof HTMLImageElement) openFull();
        }}
      >
        <Images node={node} zoom={zoom} alt={alt} />
      </div>
      <details className="diagram-source">
        <summary>Diagram source (Mermaid)</summary>
        <pre tabIndex={0} data-lang="mermaid">
          <code>{node.code}</code>
        </pre>
      </details>
      <dialog
        ref={dialog}
        className="diagram-dialog"
        aria-labelledby={titleId}
        onClick={(event) => {
          // The backdrop: a click on the dialog element itself, outside its content.
          if (event.target === dialog.current) setOpen(false);
        }}
      >
        <div className="diagram-dialog-bar">
          <h2 id={titleId} className="diagram-dialog-title">
            {kind}
          </h2>
          <div className="diagram-toolbar" role="group" aria-label={`${kind} view`}>
            <ZoomControls
              zoom={fullZoom}
              setZoom={setFullZoom}
              fitLabel="Fit to screen"
              fit={() => {
                setFullZoom(fitZoom(node, body.current, true));
              }}
            />
            <ToolButton
              label="Close full screen"
              icon="close"
              onClick={() => {
                setOpen(false);
              }}
            />
          </div>
        </div>
        <div
          ref={body}
          className="diagram-dialog-body"
          tabIndex={0}
          role="region"
          aria-label={kind}
        >
          {open ? <Images node={node} zoom={fullZoom} alt={alt} /> : null}
        </div>
      </dialog>
    </figure>
  );
}

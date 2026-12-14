/**
 * The default for a chosen result when the application passes no `onSelect` (M4 planning
 * review section 5.9). It runs inside the click or keydown handler, so `window.open` counts
 * as a user activation.
 */
import type { SearchSelection } from '../controller/index.ts';

export function navigateTo(selection: SearchSelection): void {
  const { href, modifiers } = selection;
  if (href === undefined) return;
  if (modifiers.ctrlKey || modifiers.metaKey) {
    window.open(href, '_blank', 'noopener');
  } else {
    window.location.assign(href);
  }
}

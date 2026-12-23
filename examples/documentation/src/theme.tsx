/**
 * The light and dark theme choice (M4 planning review section 9.6). The choice is the
 * `data-ys-theme` attribute on the root element, which the search components' tokens
 * (`@yoursearch/ui/styles.css`) and the site's own colors (site.css, theme.css) both
 * follow. Without it, both follow the system setting. The choice is kept in localStorage.
 */
import { useId, useState, type ChangeEvent, type ReactNode } from 'react';

export type Theme = 'system' | 'light' | 'dark';

const STORAGE_KEY = 'yoursearch-docs-theme';

const isTheme = (value: unknown): value is Theme =>
  value === 'system' || value === 'light' || value === 'dark';

/** The stored choice, or 'system' (also when storage is not available). */
export function storedTheme(): Theme {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return isTheme(value) ? value : 'system';
  } catch {
    return 'system';
  }
}

/** Set `data-ys-theme` on the root element ('system' removes it). */
export function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  if (theme === 'system') root.removeAttribute('data-ys-theme');
  else root.setAttribute('data-ys-theme', theme);
}

/** A native select: its label and value are announced, and it needs no script to be usable. */
export function ThemeSelect(): ReactNode {
  const [theme, setTheme] = useState(storedTheme);
  const id = useId();
  const onChange = (event: ChangeEvent<HTMLSelectElement>): void => {
    const next = event.target.value;
    if (!isTheme(next)) return;
    setTheme(next);
    applyTheme(next);
    try {
      if (next === 'system') localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Storage may be unavailable (private browsing): the choice lasts for this page only.
    }
  };
  return (
    <div className="theme-select flex items-center gap-2 text-sm">
      <label htmlFor={id} className="hidden text-muted sm:inline">
        Theme
      </label>
      <select
        id={id}
        value={theme}
        onChange={onChange}
        aria-label="Theme"
        className="min-h-[2.375rem] rounded-[0.625rem] border border-line bg-canvas px-2 text-sm text-fg hover:border-accent"
      >
        <option value="system">System</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
    </div>
  );
}

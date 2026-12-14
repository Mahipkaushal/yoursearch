/**
 * `SearchFilters` (M4 planning review section 6.3): a fieldset of checkboxes per configured
 * field, built from the response's facet counts (the provider needs `facets`). A change
 * searches at once and never moves focus (WCAG 3.2.2). The values and counts are core's,
 * unchanged: core reports a selected value even with no matches (count 0), so it can be
 * cleared.
 */
import { useEffect, useRef, type ReactNode } from 'react';

import type { FilterField } from '@yoursearch/core';

import { classNames } from './attributes.ts';
import { useSearchController, useSearchMessages, useSearchState } from './hooks.ts';

export interface SearchFiltersProps {
  readonly fields: ReadonlyArray<{
    readonly field: FilterField;
    readonly label: string;
    readonly formatValue?: (value: string) => string;
  }>;
  readonly className?: string;
}

/** One fieldset of checkboxes per configured field that has values to show. */
export function SearchFilters({ fields, className }: SearchFiltersProps): ReactNode {
  const controller = useSearchController();
  const messages = useSearchMessages();
  const facets = useSearchState((s) => s.facets);
  const filters = useSearchState((s) => s.filters);
  const root = useRef<HTMLDivElement>(null);
  const focused = useRef<HTMLElement | null>(null);
  useEffect(() => {
    // An unchecked value without matches disappears from the list. If it had focus, keep
    // focus in its fieldset instead of dropping it to the page.
    const element = focused.current;
    const dropped = document.activeElement === null || document.activeElement === document.body;
    if (element === null || element.isConnected || !dropped) return;
    focused.current = null;
    const field = element.getAttribute('data-ys-field');
    const fallback =
      root.current?.querySelector<HTMLElement>(`input[data-ys-field="${field ?? ''}"]`) ??
      root.current?.querySelector<HTMLElement>('input, button');
    fallback?.focus();
  });
  const groups = fields
    .map((config) => ({ ...config, values: facets?.[config.field] ?? [] }))
    .filter((group) => group.values.length > 0);
  if (groups.length === 0) return null;
  const anySelected = Object.values(filters).some(
    (values) => values !== undefined && values.length > 0,
  );

  return (
    <div
      ref={root}
      className={classNames('ys-filters', className)}
      onFocus={(event) => {
        focused.current = event.target;
      }}
    >
      {groups.map(({ field, label, formatValue, values }) => {
        const selected = filters[field] ?? [];
        return (
          <fieldset key={field} className="ys-filter-group">
            <legend className="ys-filter-legend">{label}</legend>
            {values.map(({ value, count }) => (
              <label key={value} className="ys-filter-option">
                <input
                  type="checkbox"
                  className="ys-filter-checkbox"
                  data-ys-field={field}
                  checked={selected.includes(value)}
                  onChange={() => {
                    controller.toggleFilter(field, value);
                  }}
                />
                <span className="ys-filter-value">{formatValue?.(value) ?? value}</span>{' '}
                <span className="ys-filter-count">({count})</span>
              </label>
            ))}
          </fieldset>
        );
      })}
      {/* Always present, so clearing never removes the focused button. */}
      <button
        type="button"
        className="ys-filters-clear"
        aria-disabled={!anySelected}
        onClick={() => {
          if (anySelected) controller.clearFilters();
        }}
      >
        {messages.clearFilters}
      </button>
    </div>
  );
}

/**
 * The controller's ARIA attribute records as React props (internal). The records use HTML
 * attribute names; React spells `autocomplete` as `autoComplete`. `aria-*`, `id`, and
 * `role` are the same in both.
 */
const REACT_NAMES: Readonly<Record<string, string>> = { autocomplete: 'autoComplete' };

export function reactAttributes(
  attributes: Readonly<Record<string, string>>,
): Readonly<Record<string, string>> {
  const props: Record<string, string> = {};
  for (const [name, value] of Object.entries(attributes)) props[REACT_NAMES[name] ?? name] = value;
  return props;
}

/** Class names joined, without empty parts. */
export function classNames(...names: ReadonlyArray<string | false | undefined>): string {
  return names.filter((name) => typeof name === 'string' && name !== '').join(' ');
}

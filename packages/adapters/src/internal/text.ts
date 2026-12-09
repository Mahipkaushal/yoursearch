/**
 * Truncate to at most `max` code points, cutting at the last whitespace when one exists in
 * the second half, and append an ellipsis when anything was cut.
 */
export function truncateWords(text: string, max: number): string {
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  const cut = chars.slice(0, max - 1).join('');
  const space = cut.search(/\s\S*$/);
  return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

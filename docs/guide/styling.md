# Styling and theming

```ts
import '@yoursearch/ui/styles.css';
```

This is the default look, light and dark. All of its rules are in CSS layers, so **any normal rule of your own wins**, without `!important`.

If you do not use a bundler, copy `node_modules/@yoursearch/ui/dist/styles.css` into your site and link to it.

## Colors and sizes

Set custom properties on `:root`, or on an element around the search:

```css
:root {
  --ys-color-accent: #0f766e;
  --ys-radius: 0.5rem;
  --ys-font-family: inherit;
}
```

| Group  | Properties                                                                                                    |
| ------ | ------------------------------------------------------------------------------------------------------------- |
| Colors | `--ys-color-text`, `-muted`, `-background`, `-surface`, `-border`, `-accent`, `-accent-contrast`, `-highlight-background`, `-highlight-text`, `-error`, `-focus` |
| Text   | `--ys-font-family`, `--ys-font-size`, `--ys-line-height`                                                      |
| Shape  | `--ys-radius`, `--ys-shadow`, `--ys-space-1` to `--ys-space-3`, `--ys-focus-width`, `--ys-focus-offset`        |
| Layout | `--ys-dialog-width`, `--ys-dialog-max-height`, `--ys-results-max-height`                                      |
| Motion | `--ys-duration`                                                                                               |

The default colors have enough contrast for WCAG AA in both schemes. Check your own colors too.

## Dark mode

The search follows the setting of the operating system. If your site has its own switch, set `data-ys-theme` to `light` or `dark` on the root element or any other element around the search:

```html
<html data-ys-theme="dark"></html>
```

A property that you set on `:root` applies to both schemes. To change only one:

```css
@media (prefers-color-scheme: dark) {
  :root:not([data-ys-theme='light']) {
    --ys-color-accent: #5eead4;
  }
}
[data-ys-theme='dark'] {
  --ys-color-accent: #5eead4;
}
```

## Class names

Every part has a class that starts with `ys-`, such as `ys-dialog-trigger`, `ys-input`, `ys-result`, and `ys-result-title`:

```css
.ys-dialog-trigger {
  min-width: 14rem;
}
.ys-result[data-ys-active] {
  outline: 2px solid currentColor;
}
```

The [README of `@yoursearch/ui`](../../packages/ui/README.md#styles) lists them all, with the attributes for states. Each component also takes a `className`.

## With Tailwind CSS

Tailwind's reset would undo some of the styles. Name the order of the layers before both imports:

```css
@layer theme, base, yoursearch, components, utilities;
@import 'tailwindcss';
@import '@yoursearch/ui/styles.css';
```

## Your own design

`@yoursearch/ui/base.css` has only the structure: the dialog's size, scrolling, and hidden labels, with no colors or fonts. Import it instead of `styles.css`. The components also work with no stylesheet at all.

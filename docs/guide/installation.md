# Installation

## Packages

| Package                       | Install as             | What it does                                                          |
| ----------------------------- | ---------------------- | --------------------------------------------------------------------- |
| `yoursearch`                  | Development dependency | The command that builds and checks the index                          |
| `@yoursearch/runtime-browser` | Dependency             | Loads the index in the browser and searches it in a Web Worker        |
| `@yoursearch/ui`              | Dependency             | React components, styles, and a controller for other frameworks       |

With React:

```sh
npm install @yoursearch/ui @yoursearch/runtime-browser
npm install --save-dev yoursearch
```

Without React, leave out `@yoursearch/ui`, or use only its [controller](./browser-runtime.md#a-controller-for-your-own-interface).

With pnpm, use `pnpm add` and `pnpm add --save-dev`, and run the command as `pnpm exec yoursearch`. Its strict layout works without extra settings.

The other packages (`@yoursearch/core`, `@yoursearch/config`, `@yoursearch/adapters`, `@yoursearch/indexing`) arrive as dependencies. Install them by name only to write [a configuration in TypeScript](./configuration.md#a-configuration-in-typescript) or your own build script. All packages of one release have the same version: keep them on the same version.

## Requirements

- **Node.js 22.18 or later** to build the index. Nothing runs on Node.js after that.
- **React 18.3 or 19** for `@yoursearch/ui/react`. React is not needed for anything else.
- **A current browser:** Chromium, Firefox, or Safari from the middle of 2023 or later. Every release is tested in the Chromium, Firefox, and WebKit builds of Playwright. Where a Web Worker cannot start, search runs on the page's main thread instead.

The packages are ES modules. There is no CommonJS build.

## TypeScript

Every package includes its types. For the React components, install `@types/react` too, as in any React project:

```sh
npm install --save-dev @types/react
```

`@yoursearch/runtime-browser/worker` is the script of the Web Worker, not a module to import from, so it has no types.

## Memory for the build

A build keeps its content in memory. A single document near the size limits can need about 600 MiB, so give the build about 1 GiB or more on small machines. Node.js usually allows more than that. If a build stops with "heap out of memory", raise the limit:

```sh
NODE_OPTIONS=--max-old-space-size=4096 npx yoursearch build
```

On Windows, set the variable first: `$env:NODE_OPTIONS = '--max-old-space-size=4096'` in PowerShell.

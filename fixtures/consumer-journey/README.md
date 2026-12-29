# Consumer journey pages

Two small sites as a user of the published packages would write them. `scripts/consumer-journey.ts` copies them into fresh projects outside the repository, installs the packed packages there, and searches the pages in real browsers.

| Folder        | What it shows                                                                            |
| ------------- | ---------------------------------------------------------------------------------------- |
| `vite/`       | A React page (18.3 and 19) with `SearchDialog` and `styles.css`, built or served by Vite |
| `no-bundler/` | A plain page that loads the copied `dist/standalone/` files with a module script         |

They import only packages that a user installs by name: `@yoursearch/ui`, `@yoursearch/runtime-browser`, `react`, and `react-dom`. The `data-*` attributes exist for the test.

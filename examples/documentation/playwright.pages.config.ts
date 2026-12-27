/**
 * The browser suite of examples/documentation again, on the site as GitHub Pages serves it: built
 * for the base path /yoursearch/ (M5 planning review, criterion E.3). The same specs and
 * browsers as playwright.config.ts; e2e/fixtures.ts hides the base from them.
 *
 * Workers load this file too, so they and the global setup see the same DOCS_BASE.
 */
import { defineConfig } from '@playwright/test';

import base from './playwright.config.ts';

process.env.DOCS_BASE = 'yoursearch';

export default defineConfig(base, { outputDir: './test-results/pages' });

/* global document */
// `runtime/` is a copy of node_modules/@yoursearch/runtime-browser/dist/standalone/.
import { createSearchClient } from './runtime/client.js';

const input = document.getElementById('q');
const results = document.getElementById('results');
const status = document.getElementById('state');

const client = createSearchClient({ manifestUrl: '/yoursearch/manifest.json' });

client.subscribe((state) => {
  status.dataset.status = state.status;
  if (state.status === 'ready') {
    status.dataset.execution = state.execution;
    status.dataset.integrity = state.integrity;
  }
});

input.addEventListener('input', async () => {
  try {
    const response = await client.search({ q: input.value });
    results.replaceChildren(
      ...response.results.map((result) => {
        const item = document.createElement('li');
        item.textContent = result.document.title;
        return item;
      }),
    );
  } catch (error) {
    // A newer query replaced this one.
    if (error.code !== 'ABORTED') throw error;
  }
});

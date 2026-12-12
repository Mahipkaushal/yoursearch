/**
 * The search page of examples/basic: vanilla TypeScript compiled by `tsc`, no framework and
 * no bundler (TECHNICAL_DECISIONS TD-28, M3-D15).
 *
 * - The runtime is the standalone client next to this file (./runtime/client.js). It starts
 *   its Worker from ./runtime/worker.js and loads its main-thread fallback from the same
 *   folder, so every request stays on this origin.
 * - The index loads when the search box gets focus (`preload()`), not with the page.
 * - Every search and suggestion request goes straight to the client. A newer query
 *   supersedes the older one, which rejects with `ABORTED`; the page ignores those.
 * - Results are built with the DOM API only: text from the index is inserted as text nodes
 *   and highlights become `<mark>` elements. Nothing is parsed as HTML.
 */
import type { SearchResult, Suggestion } from '@yoursearch/core';

import { segments, type Range } from './highlight.ts';
import { createSearchClient, SearchClientError, type ClientState } from './runtime/client.js';

function element<T extends HTMLElement>(id: string, type: new () => T): T {
  const found = document.getElementById(id);
  if (!(found instanceof type)) throw new Error(`the page has no #${id}`);
  return found;
}

const form = element('search', HTMLFormElement);
const input = element('q', HTMLInputElement);
const status = element('status', HTMLParagraphElement);
const retry = element('retry', HTMLButtonElement);
const suggestionList = element('suggestions', HTMLUListElement);
const summary = element('summary', HTMLParagraphElement);
const resultList = element('results', HTMLOListElement);

const client = createSearchClient({ manifestUrl: 'search/manifest.json' });

/** Append `text` to `parent`, with the highlighted ranges wrapped in `<mark>`. */
function appendHighlighted(parent: HTMLElement, text: string, ranges: readonly Range[]): void {
  for (const segment of segments(text, ranges)) {
    if (segment.highlighted) {
      const mark = document.createElement('mark');
      mark.textContent = segment.text;
      parent.append(mark);
    } else {
      parent.append(segment.text);
    }
  }
}

/** Link targets from the index are used only if they are http(s) or relative to this page. */
function safeHref(url: string): string | undefined {
  try {
    const { protocol } = new URL(url, location.href);
    return protocol === 'http:' || protocol === 'https:' ? url : undefined;
  } catch {
    return undefined;
  }
}

function renderResult(result: SearchResult): HTMLLIElement {
  const item = document.createElement('li');
  item.className = 'result';
  const url = result.bestHeading?.url ?? result.document.url;
  const title = document.createElement('a');
  title.className = 'title';
  const href = safeHref(url);
  if (href !== undefined) title.href = href;
  appendHighlighted(title, result.document.title, result.titleHighlights);
  const where = document.createElement('p');
  where.className = 'url';
  where.textContent =
    result.bestHeading === undefined ? url : `${url} (${result.bestHeading.text})`;
  const snippet = document.createElement('p');
  snippet.className = 'snippet';
  appendHighlighted(snippet, result.snippet.text, result.snippet.highlights);
  item.append(title, where, snippet);
  return item;
}

function renderSuggestion(suggestion: Suggestion): HTMLLIElement {
  const item = document.createElement('li');
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = suggestion.text;
  button.addEventListener('click', () => {
    input.value = suggestion.text;
    input.focus();
    void run();
  });
  item.append(button);
  return item;
}

/** A newer query superseded this one: not an error the reader needs to see. */
const isAborted = (error: unknown): boolean =>
  error instanceof SearchClientError && error.code === 'ABORTED';

function showError(error: unknown): void {
  if (isAborted(error)) return;
  const code = (error as { code?: unknown }).code;
  summary.textContent = `Search failed: ${typeof code === 'string' ? code : 'unexpected error'}`;
}

async function run(): Promise<void> {
  const q = input.value.trim();
  if (q === '') {
    summary.textContent = '';
    resultList.replaceChildren();
    suggestionList.replaceChildren();
    return;
  }
  const searching = client.search({ q, limit: 10 }).then((response) => {
    const { total, query } = response;
    const noun = total === 1 ? 'result' : 'results';
    summary.textContent = `${total} ${noun} for "${q}"${query.relaxed ? ' (any word)' : ''}`;
    resultList.replaceChildren(...response.results.map(renderResult));
  }, showError);
  const suggesting = client.suggest({ q, limit: 5 }).then((response) => {
    suggestionList.replaceChildren(...response.suggestions.map(renderSuggestion));
  }, showError);
  await Promise.all([searching, suggesting]);
}

function describe(state: ClientState): string {
  switch (state.status) {
    case 'idle':
      return 'The index loads when you focus the search box.';
    case 'loading':
      return state.totalBytes === null
        ? 'Loading the index...'
        : `Loading the index... ${Math.floor((100 * state.loadedBytes) / state.totalBytes)}%`;
    case 'ready': {
      const where = state.execution === 'worker' ? 'in a Web Worker' : 'on the main thread';
      const fallback = state.fallback === undefined ? '' : ` (Worker fallback: ${state.fallback})`;
      return `Ready: searching ${where}${fallback}, integrity ${state.integrity}.`;
    }
    case 'error':
      return `The index could not be loaded: ${state.error.code}. ${state.error.message}`;
  }
}

function showState(state: ClientState): void {
  status.textContent = describe(state);
  status.dataset.status = state.status;
  if (state.status === 'ready') status.dataset.execution = state.execution;
  else delete status.dataset.execution;
  retry.hidden = !(state.status === 'error' && state.error.retryable);
}

client.subscribe(showState);
showState(client.state);

input.addEventListener('focus', () => {
  void client.preload();
});
input.addEventListener('input', () => {
  void run();
});
form.addEventListener('submit', (event) => {
  event.preventDefault();
  void run();
});
retry.addEventListener('click', () => {
  void client.preload().then(run);
});

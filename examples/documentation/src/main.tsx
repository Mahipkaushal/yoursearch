import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './App.tsx';
// The one stylesheet: Tailwind, the search components' styles, and the site's theme of them.
import './site.css';
import { applyTheme, storedTheme } from './theme.tsx';

// Before the first render, so a stored dark choice does not flash light.
applyTheme(storedTheme());

const root = document.getElementById('root');
if (root === null) throw new Error('index.html has no #root element');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

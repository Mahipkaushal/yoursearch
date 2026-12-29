import { StrictMode, useEffect, useState, version } from 'react';
import { createRoot } from 'react-dom/client';

import { createSearchClient } from '@yoursearch/runtime-browser';
import { SearchDialog, SearchProvider, useSearchClient } from '@yoursearch/ui/react';
import '@yoursearch/ui/styles.css';

function Site() {
  const client = useSearchClient(() =>
    createSearchClient({ manifestUrl: '/yoursearch/manifest.json' }),
  );
  const [state, setState] = useState({ status: 'idle' });
  const [selected, setSelected] = useState();

  useEffect(() => client?.subscribe(setState), [client]);

  return (
    <SearchProvider client={client} onSelect={({ href }) => setSelected(href)}>
      <SearchDialog />
      <p
        id="state"
        data-react={version}
        data-status={state.status}
        data-execution={state.execution}
        data-integrity={state.integrity}
        data-selected={selected}
      />
    </SearchProvider>
  );
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Site />
  </StrictMode>,
);

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { AppProviders } from './app/providers/app-providers';
import { reloadOnHistoryRestore } from './app/reload-on-history-restore';
import { reportCaughtError } from './app/report-caught-error';
import { reloadIntoLogin } from './shared/api/reload-into-login';
import './styles.css';

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('Root element #root was not found.');
}

reloadOnHistoryRestore(window, reloadIntoLogin);

createRoot(rootElement, { onCaughtError: reportCaughtError }).render(
  <StrictMode>
    <AppProviders />
  </StrictMode>,
);

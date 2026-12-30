import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { handleOAuthReturn } from './lib/social/oauthReturn';
import './index.css';

// A social network sending the person back after "Allow LiferOS?" is answered by a plain page, not by the whole app.
if (!handleOAuthReturn()) {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <ErrorBoundary scope="app">
        <App />
      </ErrorBoundary>
    </React.StrictMode>
  );
}

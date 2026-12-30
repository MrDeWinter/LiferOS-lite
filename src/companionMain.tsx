import React from 'react';
import ReactDOM from 'react-dom/client';
import { ErrorBoundary } from './components/ErrorBoundary';
import { CompanionApp } from './components/phone/CompanionApp';
import { isCompanionHost } from './lib/companion/native';
import './index.css';

// companion.html: LiferCompanion's own LiferOS, inside the phone (OnlineRunner.kt). Opened anywhere else, it says so.
const root = ReactDOM.createRoot(document.getElementById('root')!);
if (isCompanionHost()) {
  root.render(
    <React.StrictMode>
      <ErrorBoundary scope="app">
        <CompanionApp />
      </ErrorBoundary>
    </React.StrictMode>,
  );
} else {
  root.render(
    <main className="account-screen">
      <span className="t-subheadline" style={{ color: 'var(--text-muted)' }}>
        This page is LiferCompanion’s. <a href="/">Open LiferOS</a>
      </span>
    </main>,
  );
}

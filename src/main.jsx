import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import AccessGate from './ui/AccessGate.jsx';
import { setWriteGuard } from './db/index.js';
import { access, purgeOfflineShell } from './services/access-runtime.js';
import './styles.css';
class Boundary extends React.Component {
  state = { error: null };
  static getDerivedStateFromError(error) {
    return { error };
  }
  render() {
    return this.state.error ? (
      <div className="boot">
        <h2>Unable to display this view</h2>
        <p>{this.state.error.message}</p>
        <button
          className="btn secondary"
          onClick={() => {
            location.hash = 'dashboard';
            location.reload();
          }}
        >
          Reopen workspace
        </button>
      </div>
    ) : (
      this.props.children
    );
  }
}
// Online-only: every database write requires a fresh server validation, and the heartbeat starts
// before the first render. Service workers/caches from earlier releases are removed.
setWriteGuard(access.assertAuthorized);
access.start();
purgeOfflineShell();
createRoot(document.getElementById('root')).render(
  <AccessGate>
    <Boundary>
      <App />
    </Boundary>
  </AccessGate>,
);

import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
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
createRoot(document.getElementById('root')).render(
  <Boundary>
    <App />
  </Boundary>,
);

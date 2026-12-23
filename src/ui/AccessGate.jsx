import React, { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { access } from '../services/access-runtime.js';
import { Icon, Mark } from './common.jsx';
const MESSAGES = {
  offline: 'This device is offline.',
  denied: 'The server has not authorized access to this application.',
  invalid: 'The server returned an unexpected response.',
  expired: 'The connection to the server was lost.',
  unreachable: 'The server cannot be reached.',
};
/**
 * Shows the application only while the server has recently confirmed access. When access is
 * unavailable the application stays mounted (nothing in IndexedDB or in-memory is discarded) but is
 * hidden and inert, and all database writes are refused by the guard registered in main.jsx.
 */
export default function AccessGate({ children }) {
  const state = useSyncExternalStore(access.subscribe, access.getState);
  const reason = useSyncExternalStore(access.subscribe, access.getReason);
  const shell = useRef(null);
  const open = state === 'authorized';
  useLayoutEffect(() => {
    if (shell.current) shell.current.inert = !open;
  }, [open]);
  useEffect(() => {
    document.title =
      open || state === 'pending' ? 'Servixa · Raw Materials ERP' : 'Access unavailable · Servixa';
  }, [open, state]);
  return (
    <>
      <div ref={shell} style={{ display: open ? 'contents' : 'none' }} aria-hidden={!open}>
        {children}
      </div>
      {!open && (
        <div className="boot" role={state === 'locked' ? 'alert' : 'status'} data-access={state}>
          <Mark size={42} />
          {state === 'locked' ? (
            <>
              <h2>Access unavailable</h2>
              <p style={{ maxWidth: 480 }}>
                An active internet connection and server authorization are required to use Servixa.{' '}
                {MESSAGES[reason] || ''} Your saved records are untouched. Access resumes
                automatically when the connection is restored.
              </p>
              <button className="btn secondary" onClick={() => access.check()}>
                <Icon name="refresh" size={16} /> Try again
              </button>
            </>
          ) : (
            <>
              <h2>Verifying access</h2>
              <p>Contacting the server…</p>
            </>
          )}
        </div>
      )}
    </>
  );
}

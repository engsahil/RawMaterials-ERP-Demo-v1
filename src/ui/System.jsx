import React, { useState, useEffect, useRef } from 'react';
import {
  useApp,
  Icon,
  Button,
  IconButton,
  PageHead,
  PanelHead,
  Select,
  Empty,
  Table,
  Badge,
  fmtDate,
  Field,
  Modal,
  Form,
  Tabs,
  InlineNote,
  download,
  Brand,
  Mark,
} from './common.jsx';
import { CURRENCIES, VERSION, STORES, today, need } from '../core/model.js';
import { signup, login, changeCredentials } from '../services/auth.js';
import { exportBackup } from '../services/backup.js';
import { licenseStatus } from '../services/license.js';
import { readRecord, snapshot } from '../db/index.js';
import { restorePrepared } from '../services/restore.js';
export function Auth({ create = false, locked = false }) {
  const { db, close, afterLogin } = useApp(),
    [show, setShow] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    guard = useRef(false);
  const body = (
    <form
      className="auth-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (guard.current) return;
        guard.current = true;
        setBusy(true);
        setError('');
        try {
          const p = Object.fromEntries(new FormData(e.currentTarget));
          const token = await (create ? signup : login)(db, p);
          await afterLogin(token, create);
        } catch (ex) {
          setError(ex.message);
        } finally {
          guard.current = false;
          setBusy(false);
        }
      }}
    >
      <div className="auth-brand">
        <Mark size={40} />
        <strong>Servixa</strong>
      </div>
      <h2>{create ? 'Create your workspace' : 'Welcome back'}</h2>
      <p>
        {create
          ? 'Create the local account for your business.'
          : 'Sign in to your local business workspace.'}
      </p>
      {create && (
        <>
          <Field label="Owner name">
            <input name="owner" required maxLength="160" autoComplete="name" />
          </Field>
          <Field label="Business name">
            <input name="business" required maxLength="160" autoComplete="organization" />
          </Field>
        </>
      )}
      <Field label="Admin username">
        <input
          name="username"
          required
          autoComplete="username"
          autoCapitalize="none"
          pattern={create ? '[A-Za-z0-9._\\-]{3,50}' : undefined}
          minLength={create ? 3 : undefined}
          maxLength="50"
        />
      </Field>
      <Field
        label="Admin password"
        hint={create ? 'At least 8 characters. Your password stays on this device.' : undefined}
      >
        <span className="password-wrap">
          <input
            required
            name="password"
            autoComplete={create ? 'new-password' : 'current-password'}
            type={show ? 'text' : 'password'}
            minLength={create ? 8 : 1}
            maxLength="256"
          />
          <IconButton
            icon={show ? 'eyeoff' : 'eye'}
            label={show ? 'Hide password' : 'Show password'}
            onClick={() => setShow(!show)}
          />
        </span>
      </Field>
      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}
      <Button type="submit" variant="primary" end="right" disabled={busy}>
        {busy ? 'Please wait…' : create ? 'Create workspace' : 'Sign in'}
      </Button>
      <div className="auth-local">
        <Icon name="lock" size={13} />
        Local-device authentication
      </div>
    </form>
  );
  return locked ? (
    <div className="lock-screen">{body}</div>
  ) : (
    <Modal
      title={create ? 'Local account setup' : 'Local sign-in'}
      onClose={close}
      className="auth-modal"
    >
      {body}
    </Modal>
  );
}
function BackupPane() {
  const { data, db, revision, account, open, refresh, toast, announce } = useApp();
  const [mode, setMode] = useState('replace'),
    [busy, setBusy] = useState(''),
    [error, setError] = useState(''),
    [ready, setReady] = useState(null),
    [confirmation, setConfirmation] = useState(''),
    [safety, setSafety] = useState(false);
  const fileRef = useRef(null),
    job = useRef(null),
    working = useRef(false);
  useEffect(() => {
    let live = true;
    readRecord(db, 'safety', 'latest')
      .then((r) => live && setSafety(!!r))
      .catch(() => {});
    return () => {
      live = false;
      job.current?.terminate();
    };
  }, [db]);
  const saveFile = (b) =>
    download(
      `Servixa-${b.data.settings[0].name.replace(/[^\w-]/g, '-').slice(0, 50)}-${today()}.servixa`,
      JSON.stringify(b),
    );
  async function exp() {
    setBusy('Preparing backup…');
    try {
      const s = await snapshot(db),
        b = await exportBackup(s.data);
      saveFile(b);
      toast('Complete business backup downloaded.');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  }
  async function inspect(file) {
    if (!file) return;
    setError('');
    setReady(null);
    setConfirmation('');
    if (!account) {
      open('signup', {}, false);
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      setError('This file exceeds the 50 MiB import limit.');
      return;
    }
    setBusy('Checking checksum, references and stock balances…');
    const w = new Worker(new URL('../services/backup.worker.js', import.meta.url), {
      type: 'module',
    });
    job.current = w;
    w.onmessage = (e) => {
      setBusy('');
      w.terminate();
      if (e.data.ok) setReady({ ...e.data, revision, mode, bytes: file.size });
      else setError(e.data.error);
    };
    w.onerror = () => {
      setBusy('');
      setError('Backup validation could not finish. No data was changed.');
      w.terminate();
    };
    w.postMessage({ file, local: data, mode });
  }
  async function apply() {
    if (working.current) return;
    working.current = true;
    setBusy('Committing validated records…');
    try {
      need(ready && ready.revision === revision, 'Workspace changed. Validate the file again.');
      need(
        ready.mode === 'merge' || confirmation === 'RESTORE',
        'Type RESTORE to explicitly replace this workspace.',
      );
      await restorePrepared(db, ready.revision, ready.data, mode, saveFile, ready.bytes);
      announce();
      await refresh();
      setReady(null);
      if (mode === 'replace') setSafety(true);
      toast(mode === 'replace' ? 'Backup restored completely.' : 'Merge committed successfully.');
    } catch (e) {
      setError(e.message);
      setReady(null);
    } finally {
      setBusy('');
      working.current = false;
    }
  }
  return (
    <div className="settings-stack">
      <section className="panel">
        <PanelHead title="Business backup">
          <span className="file-type">.servixa</span>
        </PanelHead>
        <div className="settings-body">
          <p>
            Export all business records, stock movements, recipe revisions and settings in one
            integrity-checked file.
          </p>
          <div className="backup-counts">
            <div>
              <b>{data.items.length}</b>
              <span>Inventory items</span>
            </div>
            <div>
              <b>{data.documents.length}</b>
              <span>Transactions</span>
            </div>
            <div>
              <b>{data.ledger.length}</b>
              <span>Ledger entries</span>
            </div>
          </div>
          <Button icon="download" variant="primary" disabled={!!busy} onClick={exp}>
            Export complete backup
          </Button>
        </div>
      </section>
      <section className="panel">
        <PanelHead title="Restore or merge" />
        <div className="settings-body">
          <p>
            Validate a backup before making any changes. Local sign-in credentials are never
            replaced.
          </p>
          <div className="mode-options">
            {[
              ['replace', 'Restore / replace', 'Replace business data after saving a safety copy.'],
              ['merge', 'Merge records', 'Keep local settings and add compatible records.'],
            ].map(([v, n, d]) => (
              <label className={mode === v ? 'chosen' : ''} key={v}>
                <input
                  type="radio"
                  name="importMode"
                  checked={mode === v}
                  disabled={!!busy}
                  onChange={() => {
                    setMode(v);
                    setReady(null);
                  }}
                />
                <span>
                  <b>{n}</b>
                  <small>{d}</small>
                </span>
              </label>
            ))}
          </div>
          <input
            type="file"
            ref={fileRef}
            accept=".servixa,application/json"
            className="visually-hidden"
            aria-label="Select Servixa backup"
            onChange={(e) => {
              inspect(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <Button
            icon="upload"
            disabled={!!busy}
            onClick={() => (account ? fileRef.current.click() : open('signup', {}, false))}
          >
            Select .servixa file
          </Button>
          {busy && (
            <p className="progress-note" role="status">
              <Icon name="loading" size={15} />
              {busy}
            </p>
          )}
          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}
          {ready && (
            <div className="import-review">
              <h3>
                <Icon name="shield" />
                Backup verified
              </h3>
              <p>
                {ready.data.settings[0].name} · Exported {fmtDate(ready.exportedAt)}
              </p>
              <div className="record-counts">
                {Object.entries(ready.counts).map(([k, n]) => (
                  <span key={k}>
                    {k}
                    <b>{n}</b>
                  </span>
                ))}
              </div>
              <p>
                {ready.summary.inserted} records to {mode === 'merge' ? 'add' : 'restore'}
                {mode === 'merge'
                  ? ` · ${ready.summary.identical} identical · ${ready.summary.mapped} mapped aliases. Existing workspace settings are retained.`
                  : '. A complete safety backup will be downloaded and retained on this device.'}
              </p>
              {mode === 'replace' && (
                <Field label="Type RESTORE to confirm replacement">
                  <input
                    value={confirmation}
                    onChange={(e) => setConfirmation(e.target.value)}
                    autoComplete="off"
                  />
                </Field>
              )}
              <div className="inline-actions">
                <Button onClick={() => setReady(null)} disabled={!!busy}>
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  disabled={!!busy || (mode === 'replace' && confirmation !== 'RESTORE')}
                  onClick={apply}
                >
                  Confirm {mode === 'replace' ? 'restore' : 'merge'}
                </Button>
              </div>
            </div>
          )}
        </div>
      </section>
      {safety && (
        <section className="panel">
          <PanelHead title="Previous workspace" />
          <div className="settings-body">
            <p>The safety copy from your most recent replacement is retained locally.</p>
            <Button
              icon="download"
              onClick={async () => {
                try {
                  const r = await readRecord(db, 'safety', 'latest');
                  saveFile(r.backup);
                } catch (e) {
                  setError(e.message);
                }
              }}
            >
              Download safety backup
            </Button>
          </div>
        </section>
      )}
      <InlineNote icon="drive">
        Backups are not encrypted. Store them securely outside this browser. Clearing site data or
        uninstalling your browser can remove your records.
      </InlineNote>
    </div>
  );
}
function LicensePane() {
  const { data, open, account, mutate, toast } = useApp(),
    cfg = data.settings[0],
    [status, setStatus] = useState(null),
    [err, setErr] = useState(''),
    [busy, setBusy] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    let live = true;
    licenseStatus(cfg.license, cfg.businessId, cfg.licenseActive).then((x) => live && setStatus(x));
    return () => {
      live = false;
    };
  }, [cfg]);
  return (
    <section className="panel">
      <PanelHead title="Local license">
        <Badge
          tone={
            status?.state === 'Invalid'
              ? 'amber'
              : status?.state === 'Activated'
                ? 'green'
                : 'neutral'
          }
        >
          {status?.state || 'Checking…'}
        </Badge>
      </PanelHead>
      <div className="settings-body">
        <p>{status?.detail}</p>
        <dl className="facts">
          <dt>Workspace ID</dt>
          <dd className="mono break">{cfg.businessId}</dd>
          <dt>Verification</dt>
          <dd>Local ECDSA P-256 signature</dd>
        </dl>
        <input
          type="file"
          ref={ref}
          className="visually-hidden"
          aria-label="Signed license file"
          accept=".servixa-license,.json"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            setBusy(true);
            setErr('');
            try {
              need(f.size < 32000, 'License file is too large.');
              const l = JSON.parse(await f.text()),
                s = await licenseStatus(l, cfg.businessId);
              await mutate('license', { license: l, active: false });
              if (s.state === 'Invalid') setErr(s.detail);
              else toast('Signed license verified. Ready to activate.');
            } catch (ex) {
              setErr(ex.message);
            } finally {
              setBusy(false);
            }
          }}
        />
        <div className="inline-actions">
          <Button
            icon="key"
            disabled={busy}
            onClick={() => (account ? ref.current.click() : open('signup', {}, false))}
          >
            Import signed license
          </Button>
          {status?.state === 'Valid' && (
            <Button
              variant="primary"
              onClick={async () => {
                try {
                  const s = await licenseStatus(cfg.license, cfg.businessId);
                  need(s.state === 'Valid', s.detail);
                  await mutate('license', { license: cfg.license, active: true });
                  toast('License activated locally.');
                } catch (e) {
                  setErr(e.message);
                }
              }}
            >
              Activate locally
            </Button>
          )}
          {cfg.license && (
            <Button
              onClick={async () => {
                try {
                  await mutate('license', { license: null, active: false });
                  setErr('');
                  toast('License removed.');
                } catch (e) {
                  setErr(e.message);
                }
              }}
            >
              Remove license
            </Button>
          )}
        </div>
        {err && <p className="form-error">{err}</p>}
        <InlineNote>
          Verification never contacts a server. Local licensing does not provide remote revocation
          or tamper-proof enforcement. An inactive license does not block access to your records.
        </InlineNote>
      </div>
    </section>
  );
}
function GeneralSettings() {
  const {
      data,
      account,
      open,
      mutate,
      toast,
      offlineReady,
      installPrompt,
      install,
      update,
      applyUpdate,
    } = useApp(),
    s = data.settings[0],
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [protectedStorage, setProtected] = useState(null);
  useEffect(() => {
    navigator.storage
      ?.persisted?.()
      .then(setProtected)
      .catch(() => {});
  }, []);
  return (
    <div className="settings-stack">
      <section className="panel">
        <PanelHead title="Workspace preferences" />
        <form
          className="settings-body"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!account) {
              open('signup', {}, false);
              return;
            }
            const p = Object.fromEntries(new FormData(e.currentTarget));
            setBusy(true);
            setError('');
            try {
              await mutate('settings', {
                currency: p.currency,
                mode: p.mode,
                compact: p.compact === 'on',
              });
              toast('Workspace preferences saved.');
            } catch (ex) {
              setError(ex.message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <div className="form-grid">
            <Field label="Currency" hint="Locked once catalog prices or transactions exist.">
              <Select name="currency" defaultValue={s.currency}>
                {CURRENCIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </Select>
            </Field>
            <Field label="Inventory consumption">
              <Select name="mode" defaultValue={s.mode}>
                <option value="production">Production-based consumption</option>
                <option value="direct">Direct consumption on sale</option>
              </Select>
            </Field>
          </div>
          <div className="mode-explanation">
            <p>
              <b>Production-based:</b> batches consume materials; sales deduct finished stock.
            </p>
            <p>
              <b>Direct consumption:</b> sales consume recipe ingredients. Existing finished stock
              is left untouched; standalone production is disabled.
            </p>
          </div>
          <p className="form-hint">
            Mode changes apply to new transactions only. Returns always follow the original posting.
          </p>
          <label className="check-row">
            <input name="compact" type="checkbox" defaultChecked={s.compact} />
            Compact table rows
          </label>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save preferences'}
          </Button>
        </form>
      </section>
      <section className="panel">
        <PanelHead title="Device & offline storage" />
        <div className="settings-body">
          <div className="setting-line">
            <span>
              <b>Application shell</b>
              <small>
                {offlineReady
                  ? 'Cached on this device for offline use.'
                  : 'Open the production build once online to cache the application.'}
              </small>
            </span>
            <Badge tone={offlineReady ? 'green' : 'neutral'} dot>
              {offlineReady ? 'Offline ready' : 'Not cached'}
            </Badge>
          </div>
          <div className="setting-line">
            <span>
              <b>Storage persistence</b>
              <small>Request protection from automatic browser eviction.</small>
            </span>
            {protectedStorage ? (
              <Badge>Protected</Badge>
            ) : (
              <Button
                size="small"
                onClick={async () => {
                  try {
                    const ok = await navigator.storage?.persist?.();
                    setProtected(!!ok);
                    toast(
                      ok
                        ? 'Persistent storage granted.'
                        : 'Browser did not grant persistence. Keep external backups.',
                    );
                  } catch (e) {
                    toast(e.message);
                  }
                }}
              >
                Request persistence
              </Button>
            )}
          </div>
          <div className="setting-line">
            <span>
              <b>Install Servixa</b>
              <small>
                {installPrompt
                  ? 'Install this device-local workspace as an app.'
                  : 'Use your browser’s Install app or Add to Home Screen option where supported.'}
              </small>
            </span>
            {installPrompt && (
              <Button size="small" onClick={install}>
                Install app
              </Button>
            )}
          </div>
          {update && (
            <div className="setting-line">
              <span>New application version cached.</span>
              <Button onClick={applyUpdate}>Apply update</Button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
export function Settings() {
  const { data, open, routeTab, navigate } = useApp(),
    [tab, setTab] = useState(
      ['Backup & restore', 'License', 'Units'].includes(routeTab) ? routeTab : 'General',
    );
  return (
    <>
      <PageHead
        title="Settings"
        description="Configure this business workspace and manage local data."
      />
      <div className="page-tabs">
        <Tabs
          values={['General', 'Units', 'Backup & restore', 'License']}
          active={tab}
          onChange={setTab}
        />
      </div>
      {tab === 'General' ? (
        <GeneralSettings />
      ) : tab === 'Backup & restore' ? (
        <BackupPane />
      ) : tab === 'License' ? (
        <LicensePane />
      ) : (
        <section className="panel">
          <PanelHead title="Units of measurement">
            <Button icon="plus" size="small" onClick={() => open('unit')}>
              Add unit
            </Button>
          </PanelHead>
          <Table
            rows={data.units}
            columns={[
              { key: 'name', label: 'Unit name', sortable: true },
              { key: 'symbol', label: 'Symbol' },
              {
                key: 'dimension',
                label: 'Measurement',
                render: (u) => (u.dimension.startsWith('custom:') ? 'Custom' : u.dimension),
              },
              {
                key: 'factor',
                label: 'Base conversion',
                render: (u) => `${u.factor} × smallest base unit`,
              },
            ]}
            footer={false}
          />
          <div className="settings-body">
            <button className="text-link" onClick={() => navigate('categories')}>
              Manage item categories <Icon name="right" size={14} />
            </button>
          </div>
        </section>
      )}
    </>
  );
}
export function UnitForm() {
  const { data, close, submit } = useApp(),
    [base, setBase] = useState('');
  return (
    <Modal title="Add unit of measurement" onClose={close}>
      <Form
        onClose={close}
        submit="Add unit"
        onSave={(p) => submit('unit', { ...p, baseId: base }, 'Unit added.')}
      >
        <div className="form-grid">
          <Field label="Unit name">
            <input name="name" required maxLength="60" placeholder="e.g. Dozen" />
          </Field>
          <Field label="Symbol">
            <input name="symbol" required maxLength="12" placeholder="e.g. doz" />
          </Field>
          <Field label="Convert to" wide>
            <Select value={base} onChange={(e) => setBase(e.target.value)}>
              <option value="">Independent unit (no conversions)</option>
              {data.units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.symbol})
                </option>
              ))}
            </Select>
          </Field>
          {base && (
            <Field
              label="One new unit equals"
              wide
              hint="Quantity in the selected conversion unit."
            >
              <input
                name="factor"
                type="number"
                step="any"
                min="0.000001"
                required
                placeholder="12"
              />
            </Field>
          )}
        </div>
      </Form>
    </Modal>
  );
}
export function Profile() {
  const { data, account, open, signout } = useApp(),
    cfg = data.settings[0];
  return (
    <>
      <PageHead title="Profile" description="Business identity and local administrator account." />
      {!account ? (
        <section className="panel">
          <Empty
            icon="profile"
            title="Create your local workspace"
            detail="Set up the owner account before recording business activity."
          >
            <Button icon="plus" variant="primary" onClick={() => open('signup', {}, false)}>
              Create workspace
            </Button>
          </Empty>
        </section>
      ) : (
        <div className="settings-stack">
          <section className="panel">
            <PanelHead title="Business profile">
              <Button icon="edit" size="small" onClick={() => open('profileForm')}>
                Edit profile
              </Button>
            </PanelHead>
            <div className="settings-body">
              <div className="profile-card">
                <span className="avatar large">
                  {cfg.owner
                    .split(' ')
                    .map((t) => t[0])
                    .slice(0, 2)
                    .join('')
                    .toUpperCase()}
                </span>
                <div>
                  <h2>{cfg.owner}</h2>
                  <p>{cfg.name}</p>
                </div>
                <Badge>Owner</Badge>
              </div>
              <dl className="facts">
                <dt>Business name</dt>
                <dd>{cfg.name}</dd>
                <dt>Owner name</dt>
                <dd>{cfg.owner}</dd>
                <dt>Admin username</dt>
                <dd>{account.username}</dd>
                <dt>Account created</dt>
                <dd>{fmtDate(account.createdAt)}</dd>
              </dl>
            </div>
          </section>
          <section className="panel">
            <PanelHead title="Local authentication" />
            <div className="settings-body">
              <p>
                Sign-in is local to this browser. It does not encrypt your database or provide
                centralized account protection.
              </p>
              <div className="inline-actions">
                <Button icon="key" onClick={() => open('credentials')}>
                  Update credentials
                </Button>
                <Button icon="logout" onClick={signout}>
                  Sign out
                </Button>
              </div>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
export function ProfileForm({ credentials = false }) {
  const { data, db, close, submit, refresh, toast, account, announce } = useApp(),
    [show, setShow] = useState(false),
    cfg = data.settings[0];
  return (
    <Modal title={credentials ? 'Update credentials' : 'Edit business profile'} onClose={close}>
      <Form
        onClose={close}
        onSave={
          credentials
            ? async (p) => {
                await changeCredentials(db, p, sessionStorage.getItem('servixa-session'));
                announce();
                await refresh();
                toast('Local credentials updated.');
                close();
              }
            : (p) => submit('settings', p, 'Profile saved.')
        }
      >
        {credentials ? (
          <>
            <Field label="Admin username">
              <input name="username" required defaultValue={account.username} />
            </Field>
            <Field label="Current password">
              <input
                required
                name="current"
                type={show ? 'text' : 'password'}
                autoComplete="current-password"
              />
            </Field>
            <Field
              label="New password (optional)"
              hint="Leave blank to keep your existing password."
            >
              <input
                name="password"
                type={show ? 'text' : 'password'}
                minLength="8"
                maxLength="256"
                autoComplete="new-password"
              />
            </Field>
            <label className="check-row">
              <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />
              Show passwords
            </label>
          </>
        ) : (
          <>
            <Field label="Owner name">
              <input required name="owner" defaultValue={cfg.owner} />
            </Field>
            <Field label="Business name">
              <input required name="name" defaultValue={cfg.name} />
            </Field>
          </>
        )}
      </Form>
    </Modal>
  );
}
export function About() {
  const { navigate, offlineReady } = useApp();
  return (
    <>
      <PageHead title="About Servixa" />
      <section className="panel about-panel">
        <div className="about-brand">
          <Mark size={50} />
          <div>
            <h2>Servixa Raw Materials ERP</h2>
            <p>Version {VERSION}</p>
          </div>
        </div>
        <dl className="facts">
          <dt>Application</dt>
          <dd>Local-first raw materials management</dd>
          <dt>Database</dt>
          <dd>Browser-native IndexedDB</dd>
          <dt>Connection</dt>
          <dd>No business-data services or cloud sync</dd>
          <dt>Offline shell</dt>
          <dd>{offlineReady ? 'Cached and ready' : 'Not yet cached'}</dd>
          <dt>License verification</dt>
          <dd>Local public-key signature verification</dd>
        </dl>
        <InlineNote icon="drive">
          Records belong to this browser, device and site origin. Different installations do not
          synchronize. Make regular .servixa backups before clearing browser data or moving devices.
        </InlineNote>
        <div className="inline-actions">
          <Button icon="download" onClick={() => navigate('settings', 'Backup & restore')}>
            Backup & restore
          </Button>
          <Button icon="key" onClick={() => navigate('settings', 'License')}>
            License details
          </Button>
        </div>
      </section>
    </>
  );
}

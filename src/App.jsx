import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  AppContext,
  NAV,
  PAGES,
  Brand,
  Mark,
  Icon,
  Button,
  IconButton,
  Modal,
  SearchBox,
  Empty,
  Badge,
} from './ui/common.jsx';
import { openDatabase, snapshot, readRecord, commit } from './db/index.js';
import { authenticated, logout } from './services/auth.js';
import { command } from './core/commands.js';
import { TYPES, id, need } from './core/model.js';
import Dashboard from './ui/Dashboard.jsx';
import {
  Catalog,
  Categories,
  Contacts,
  CategoryForm,
  ItemForm,
  ItemDetail,
  PartnerForm,
  PartnerDetail,
} from './ui/Catalog.jsx';
import {
  Recipes,
  RecipeForm,
  RecipeDetail,
  ProductionForm,
  TradeForm,
  FulfillForm,
  PaymentForm,
  StockForm,
  DocumentDetail,
  TransactionPage,
} from './ui/Operations.jsx';
import { Reports, Inventory, Notifications } from './ui/InventoryReports.jsx';
import { Settings, Profile, About, Auth, ProfileForm, UnitForm } from './ui/System.jsx';
function route() {
  const [p, t] = location.hash.slice(1).split('/');
  return { page: Object.hasOwn(PAGES, p) ? p : 'dashboard', tab: t ? decodeURIComponent(t) : '' };
}
function Search({ data, close, navigate, open }) {
  const [q, setQ] = useState('');
  const sections = [
    ...Object.entries(PAGES).map(([k, n]) => ({
      key: k,
      title: n,
      kind: 'Module',
      icon: k,
      go: () => navigate(k),
    })),
    ...data.items.map((i) => ({
      key: i.id,
      title: i.name,
      kind: i.sku,
      icon: i.kind,
      go: () => open('itemDetail', { id: i.id }, false),
    })),
    ...data.partners.map((p) => ({
      key: p.id,
      title: p.name,
      kind: p.kind,
      icon: p.kind === 'supplier' ? 'suppliers' : 'customers',
      go: () => open('partnerDetail', { id: p.id }, false),
    })),
    ...data.documents.map((d) => ({
      key: d.id,
      title: d.ref,
      kind: TYPES[d.type],
      icon: 'file',
      go: () => open('document', { id: d.id }, false),
    })),
  ]
    .filter((x) => `${x.title} ${x.kind}`.toLowerCase().includes(q.toLowerCase()))
    .slice(0, 30);
  return (
    <Modal title="Search workspace" onClose={close}>
      <div className="global-search">
        <SearchBox
          value={q}
          onChange={setQ}
          placeholder="Search modules, items, contacts or references…"
        />
        <div className="search-results">
          {sections.map((x) => (
            <button
              key={x.key}
              onClick={() => {
                close();
                x.go();
              }}
            >
              <Icon name={x.icon} size={17} />
              <b>{x.title}</b>
              <span>{x.kind}</span>
              <Icon name="enter" size={13} />
            </button>
          ))}
          {!sections.length && <Empty compact icon="search" title="No matching records" />}
        </div>
      </div>
    </Modal>
  );
}
function Dialog({ m, ...props }) {
  if (!m) return null;
  const P = {
    item: ItemForm,
    itemDetail: ItemDetail,
    category: CategoryForm,
    partner: PartnerForm,
    partnerDetail: PartnerDetail,
    recipe: RecipeForm,
    recipeDetail: RecipeDetail,
    production: ProductionForm,
    order: TradeForm,
    sale: TradeForm,
    fulfill: FulfillForm,
    payment: PaymentForm,
    wastage: StockForm,
    adjustment: StockForm,
    document: DocumentDetail,
    signup: Auth,
    profileForm: ProfileForm,
    credentials: ProfileForm,
    unit: UnitForm,
    search: Search,
  }[m.type];
  return P ? (
    <P
      {...m.params}
      {...props}
      sale={m.type === 'sale'}
      waste={m.type === 'wastage'}
      create={m.type === 'signup'}
      credentials={m.type === 'credentials'}
    />
  ) : null;
}
export default function App() {
  const [db, setDb] = useState(null),
    [view, setView] = useState(null),
    [loadErr, setLoadErr] = useState(''),
    [r, setRoute] = useState(route),
    [m, setM] = useState(null),
    [drawer, setDrawer] = useState(false),
    [mobile, setMobile] = useState(() => matchMedia('(max-width:800px)').matches),
    [collapsed, setCollapsed] = useState(false),
    [profileMenu, setProfileMenu] = useState(false),
    [message, setMessage] = useState(''),
    [period, setPeriodState] = useState('30'),
    [offlineReady, setOfflineReady] = useState(false),
    [installPrompt, setInstallPrompt] = useState(null),
    [update, setUpdate] = useState(null),
    [online, setOnline] = useState(navigator.onLine);
  const channel = useRef(null),
    timer = useRef(null),
    current = useRef(null),
    version = useRef(0),
    main = useRef(null),
    busy = useRef(false);
  current.current = view;
  const toast = useCallback((v) => {
    clearTimeout(timer.current);
    setMessage(v);
    timer.current = setTimeout(() => setMessage(''), 4200);
  }, []);
  const refresh = useCallback(
    async (database = db) => {
      if (!database) return;
      const ver = ++version.current;
      const a = await readRecord(database, 'accounts', 'admin'),
        ok = !a || (await authenticated(a, sessionStorage.getItem('servixa-session')));
      if (
        ok &&
        current.current?.data &&
        !current.current.locked &&
        current.current.revision === (await readRecord(database, 'meta', 'revision'))?.value
      )
        return;
      const s = ok ? await snapshot(database) : { data: null, revision: 0 };
      if (ver === version.current) {
        const v = {
          ...s,
          account: a ? { username: a.username, createdAt: a.createdAt } : null,
          locked: !ok,
        };
        current.current = v;
        setView(v);
        if (!ok) setM(null);
      }
    },
    [db],
  );
  const announce = () => channel.current?.postMessage('changed');
  useEffect(() => {
    let active = true;
    openDatabase()
      .then(async (d) => {
        if (!active) {
          d.close();
          return;
        }
        setDb(d);
        await refresh(d);
      })
      .catch((e) => setLoadErr(e.message));
    return () => {
      active = false;
      clearTimeout(timer.current);
    };
  }, []);
  useEffect(() => {
    if (!db) return;
    const ch =
      typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('servixa-workspace') : null;
    channel.current = ch;
    const sync = () => refresh(db).catch((e) => toast(e.message));
    if (ch) ch.onmessage = sync;
    const visible = () => {
      if (document.visibilityState === 'visible') sync();
    };
    document.addEventListener('visibilitychange', visible);
    return () => {
      ch?.close();
      document.removeEventListener('visibilitychange', visible);
    };
  }, [db, refresh]);
  useEffect(() => {
    const nav = () => {
      setRoute(route());
      setM(null);
      setDrawer(false);
      setProfileMenu(false);
      window.scrollTo(0, 0);
    };
    addEventListener('hashchange', nav);
    const key = (e) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === 'k' &&
        current.current &&
        !current.current.locked
      ) {
        e.preventDefault();
        setM({ type: 'search', params: {}, key: id() });
      }
      if (e.key === 'Escape') {
        setDrawer(false);
        setProfileMenu(false);
      }
    };
    addEventListener('keydown', key);
    const net = () => setOnline(navigator.onLine);
    addEventListener('online', net);
    addEventListener('offline', net);
    const capture = (e) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    addEventListener('beforeinstallprompt', capture);
    if (window.__installEvent) setInstallPrompt(window.__installEvent);
    if ('serviceWorker' in navigator && import.meta.env.PROD) {
      navigator.serviceWorker
        .register('./sw.js')
        .then(async (reg) => {
          const ready = await navigator.serviceWorker.ready;
          setOfflineReady(!!ready.active);
          if (reg.waiting) setUpdate(reg.waiting);
          reg.addEventListener('updatefound', () => {
            const installing = reg.installing;
            installing?.addEventListener('statechange', () => {
              if (installing.state === 'installed' && navigator.serviceWorker.controller)
                setUpdate(installing);
            });
          });
        })
        .catch(() => setOfflineReady(false));
    }
    return () => {
      removeEventListener('hashchange', nav);
      removeEventListener('keydown', key);
      removeEventListener('online', net);
      removeEventListener('offline', net);
      removeEventListener('beforeinstallprompt', capture);
    };
  }, []);
  useEffect(() => {
    const media = matchMedia('(max-width:800px)');
    const change = () => {
      setMobile(media.matches);
      if (!media.matches) setDrawer(false);
    };
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);
  React.useLayoutEffect(() => {
    if (!drawer || !mobile) return;
    const aside = document.querySelector('.sidebar'),
      workspace = document.querySelector('.workspace'),
      previous = document.activeElement,
      overflow = document.body.style.overflow;
    if (!aside) return;
    if (workspace) workspace.inert = true;
    document.body.style.overflow = 'hidden';
    const focusable = [...aside.querySelectorAll('a[href],button')].filter(
      (n) => n.offsetParent !== null,
    );
    focusable[0]?.focus();
    const trap = (e) => {
      if (e.key === 'Tab' && e.shiftKey && document.activeElement === focusable[0]) {
        e.preventDefault();
        focusable.at(-1)?.focus();
      }
      if (e.key === 'Tab' && !e.shiftKey && document.activeElement === focusable.at(-1)) {
        e.preventDefault();
        focusable[0]?.focus();
      }
    };
    aside.addEventListener('keydown', trap);
    return () => {
      if (workspace) workspace.inert = false;
      document.body.style.overflow = overflow;
      aside.removeEventListener('keydown', trap);
      previous?.focus?.();
    };
  }, [drawer, mobile]);
  const navigate = (p, tab = '') => {
    setDrawer(false);
    setProfileMenu(false);
    setM(null);
    const hash = p + (tab ? '/' + encodeURIComponent(tab) : '');
    if (location.hash.slice(1) === hash) setRoute({ page: p, tab });
    else location.hash = hash;
    window.scrollTo(0, 0);
  };
  const close = () => setM(null);
  const open = (type, params = {}, auth = true) => {
    setProfileMenu(false);
    setDrawer(false);
    if (auth && !current.current?.account) type = 'signup';
    setM({ type, params, key: id() });
  };
  const mutate = async (type, p, requestId = id()) => {
    const base = current.current;
    need(base?.account && !base.locked, 'Create or sign in to your local account first.');
    need(!busy.current, 'Another transaction is being saved. Please wait.');
    busy.current = true;
    try {
      const planned = command(base.data, type, p, requestId);
      const revision = await commit(db, base.revision, planned.changes);
      version.current++;
      const v = { ...base, data: planned.next, revision };
      current.current = v;
      setView(v);
      announce();
      return planned.result;
    } catch (e) {
      await refresh(db);
      throw e;
    } finally {
      busy.current = false;
    }
  };
  const submit = async (type, p, msg) => {
    const row = await mutate(type, p, m?.key || id());
    toast(msg);
    if (['order', 'sale'].includes(type)) open('document', { id: row.id }, false);
    else close();
    return row;
  };
  const afterLogin = async (token, create) => {
    sessionStorage.setItem('servixa-session', token);
    await refresh(db);
    announce();
    navigate('dashboard');
    toast(create ? 'Local business workspace created.' : 'Signed in to your local workspace.');
  };
  const signout = async () => {
    try {
      await logout(db);
      sessionStorage.removeItem('servixa-session');
      announce();
      close();
      setProfileMenu(false);
      await refresh(db);
    } catch (e) {
      toast(e.message);
    }
  };
  const setPeriod = async (v) => {
    if (current.current?.account) {
      try {
        await mutate('settings', { period: v });
      } catch (e) {
        toast(e.message);
      }
    } else setPeriodState(v);
  };
  const install = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const c = await installPrompt.userChoice;
    toast(c.outcome === 'accepted' ? 'Installation requested.' : 'Installation cancelled.');
    setInstallPrompt(null);
    window.__installEvent = null;
  };
  const applyUpdate = () => {
    if (update) {
      navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), {
        once: true,
      });
      update.postMessage('ACTIVATE_UPDATE');
    }
  };
  if (loadErr)
    return (
      <div className="boot">
        <Icon name="alert" />
        <h2>Local storage is unavailable</h2>
        <p>{loadErr}</p>
        <Button onClick={() => location.reload()}>Retry</Button>
      </div>
    );
  if (!view)
    return (
      <div className="boot">
        <Mark size={42} />
        <h2>Opening Servixa</h2>
        <p>Reading your local workspace…</p>
      </div>
    );
  const { data, account, locked } = view;
  const ctx = {
    db,
    data,
    account,
    revision: view.revision,
    open,
    close,
    mutate,
    submit,
    refresh,
    announce,
    navigate,
    toast,
    period: account ? data?.settings[0].period || '30' : period,
    setPeriod,
    routeTab: r.tab,
    afterLogin,
    signout,
    offlineReady,
    installPrompt,
    install,
    update,
    applyUpdate,
  };
  if (locked)
    return (
      <AppContext.Provider value={ctx}>
        <Auth locked />
      </AppContext.Provider>
    );
  const cfg = data.settings[0],
    unread = data.notifications.filter((n) => !n.read).length,
    initials = account
      ? cfg.owner
          .split(' ')
          .map((x) => x[0])
          .slice(0, 2)
          .join('')
          .toUpperCase()
      : 'SX';
  const render = () => {
    if (r.page === 'dashboard') return <Dashboard />;
    if (['raw', 'finished'].includes(r.page)) return <Catalog kind={r.page} />;
    if (r.page === 'categories') return <Categories />;
    if (r.page === 'recipes') return <Recipes />;
    if (['suppliers', 'customers'].includes(r.page))
      return <Contacts kind={r.page === 'suppliers' ? 'supplier' : 'customer'} />;
    if (['purchases', 'sales', 'production', 'wastage'].includes(r.page))
      return <TransactionPage type={r.page} />;
    return {
      inventory: <Inventory />,
      reports: <Reports />,
      notifications: <Notifications />,
      settings: <Settings />,
      profile: <Profile />,
      about: <About />,
    }[r.page];
  };
  return (
    <AppContext.Provider value={ctx}>
      <div
        className={`app ${cfg.compact ? 'dense' : ''} ${collapsed && !mobile ? 'rail-collapsed' : ''}`}
      >
        <a
          className="skip-link"
          href="#main-content"
          onClick={(e) => {
            e.preventDefault();
            main.current.focus();
          }}
        >
          Skip to content
        </a>
        {drawer && (
          <button
            className="drawer-back"
            aria-label="Close navigation"
            onClick={() => setDrawer(false)}
          />
        )}
        <aside
          inert={mobile && !drawer ? '' : undefined}
          role={mobile && drawer ? 'dialog' : undefined}
          aria-modal={mobile && drawer ? 'true' : undefined}
          aria-label="Workspace navigation"
          className={`sidebar ${drawer ? 'open' : ''}`}
        >
          <div className="brand-area">
            <Brand />
            <button
              className="mobile-close"
              aria-label="Close navigation"
              onClick={() => setDrawer(false)}
            >
              <Icon name="close" />
            </button>
          </div>
          <nav aria-label="Main navigation">
            {NAV.map(([name, items]) => (
              <div className="nav-group" key={name}>
                <div className="nav-label">{name}</div>
                {items.map(([k, n]) => (
                  <a
                    key={k}
                    title={n}
                    aria-label={n}
                    href={`#${k}`}
                    className={r.page === k ? 'active' : ''}
                    aria-current={r.page === k ? 'page' : undefined}
                    onClick={(e) => {
                      e.preventDefault();
                      navigate(k);
                    }}
                  >
                    <Icon name={k} size={17} />
                    <span>{n}</span>
                    {k === 'notifications' && unread > 0 ? (
                      <b className="nav-count">{unread > 99 ? '99+' : unread}</b>
                    ) : r.page === k ? (
                      <i className="nav-dot" />
                    ) : null}
                  </a>
                ))}
              </div>
            ))}
          </nav>
          <button
            className="sidebar-foot"
            title={account ? 'Open business profile' : 'Create a local business account'}
            onClick={() => (account ? navigate('profile') : open('signup', {}, false))}
          >
            <span className="device-tile">
              <Icon name="monitor" size={18} />
            </span>
            <span>
              <b>{account ? cfg.name : 'Local workspace'}</b>
              <small>
                Servixa ERP <i /> v1.1.0
              </small>
            </span>
            <Icon name={account ? 'lock' : 'select'} size={13} />
          </button>
        </aside>
        <div className="workspace">
          <header className="topbar">
            <div className="crumb">
              <button
                className="mobile-menu"
                aria-label="Open navigation"
                onClick={() => setDrawer(true)}
              >
                <Icon name="menu" />
              </button>
              <button
                className="rail-toggle"
                aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                onClick={() => setCollapsed(!collapsed)}
              >
                <Icon name="panel" className="desktop-panel" size={17} />
              </button>
              <span className="crumb-rule" />
              <span>Workspace</span>
              <Icon name="next" size={12} />
              <b>{r.page === 'dashboard' ? 'Overview' : PAGES[r.page]}</b>
            </div>
            <div className="top-actions">
              <button
                className="global-search-btn"
                aria-label="Search workspace"
                onClick={() => open('search', {}, false)}
              >
                <Icon name="search" size={16} />
                <span>Search</span>
                <kbd>⌘ K</kbd>
              </button>
              <span className="local-indicator">
                <i />
                {online ? 'On device' : 'Offline'}
              </span>
              <span className="top-divider" />
              <button
                className="bell-btn"
                aria-label={`Notifications${unread ? ', ' + unread + ' unread' : ''}`}
                onClick={() => navigate('notifications')}
              >
                <Icon name="notifications" size={18} />
                {unread > 0 && <i />}
              </button>
              <div className="menu-host">
                <button
                  className="profile-btn"
                  aria-label="Open account menu"
                  aria-expanded={profileMenu}
                  onClick={() => setProfileMenu(!profileMenu)}
                >
                  <span className="avatar">{initials}</span>
                  <Icon name="down" size={12} />
                </button>
                {profileMenu && (
                  <>
                    <button
                      className="menu-dismiss"
                      aria-label="Close account menu"
                      onClick={() => setProfileMenu(false)}
                    />
                    <div className="pop-menu account-menu">
                      <div className="menu-intro">
                        <b>{account ? cfg.owner : 'Local workspace'}</b>
                        <small>{account ? cfg.name : 'No owner account yet'}</small>
                      </div>
                      {account ? (
                        <>
                          <button onClick={() => navigate('profile')}>
                            <Icon name="profile" size={16} />
                            Business profile
                          </button>
                          <button onClick={signout}>
                            <Icon name="logout" size={16} />
                            Sign out
                          </button>
                        </>
                      ) : (
                        <button onClick={() => open('signup', {}, false)}>
                          <Icon name="plus" size={16} />
                          Create workspace
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          </header>
          <main ref={main} id="main-content" tabIndex={-1} key={r.page + ':' + r.tab}>
            {render()}
          </main>
        </div>
      </div>
      <Dialog key={m?.key} m={m} data={data} close={close} navigate={navigate} open={open} />
      {message && (
        <div className="toast" role="status">
          <Icon name="okay" size={17} />
          {message}
          <button aria-label="Dismiss message" onClick={() => setMessage('')}>
            <Icon name="close" size={14} />
          </button>
        </div>
      )}
    </AppContext.Provider>
  );
}

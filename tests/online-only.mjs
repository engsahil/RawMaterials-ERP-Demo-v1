/**
 * Real Chromium verification of the online-only architecture, using the real heartbeat timings
 * (5 s interval, 10 s maximum age). A gateway in front of the static host simulates a paused Vercel
 * deployment (HTTP 503 for every path), a dead heartbeat, a denied heartbeat and recovery.
 *   npm run build && npm run test:online          (set CHROMIUM_PATH to use a specific Chromium)
 * The "legacy" scenario needs the previous release in LEGACY_SITE (a directory with its index.html and
 * sw.js, e.g. `git archive 7a04451 site | tar -x -C /tmp/legacy` → LEGACY_SITE=/tmp/legacy/site).
 * Control-plane scenario needs a build made with VITE_HEARTBEAT_URL=http://127.0.0.1:4991/api/heartbeat
 * in CONTROL_BUILD. Scenarios whose inputs are missing are reported as SKIPPED, never as passed.
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import { chromium } from 'playwright';
import { mkdtemp, rm, cp, access, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serveStatic } from '../scripts/static.mjs';
import heartbeat from '../api/heartbeat.js';

const tmp = await mkdtemp(join(tmpdir(), 'servixa-online-'));
const dist = join(tmp, 'dist');
await cp('dist', dist, { recursive: true });
const exists = (f) =>
  access(f).then(
    () => true,
    () => false,
  );
const results = [],
  contexts = [],
  servers = [];

function gateway(target) {
  const g = { mode: 'ok', hits: [], target };
  g.server = http.createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname,
      hb = path === '/api/heartbeat';
    g.hits.push(path);
    if (g.mode === 'paused' || (hb && g.mode === 'hbDown')) {
      res.writeHead(503, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
      return res.end('DEPLOYMENT_PAUSED');
    }
    if (hb && g.mode === 'hbDeny') {
      res.writeHead(403, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      return res.end('{"ok":false}');
    }
    const up = http.request(
      g.target.origin + req.url,
      { method: req.method, headers: req.headers },
      (r) => {
        res.writeHead(r.statusCode, r.headers);
        r.pipe(res);
      },
    );
    up.on('error', () => res.writeHead(502).end());
    req.pipe(up);
  });
  g.listen = (port = 0) =>
    new Promise((ok) =>
      g.server.listen(
        port,
        '127.0.0.1',
        () => ((g.origin = 'http://127.0.0.1:' + g.server.address().port), ok(g)),
      ),
    );
  servers.push(g.server);
  return g;
}
const launch = (name) =>
  chromium
    .launchPersistentContext(join(tmp, name), {
      ...(process.env.CHROMIUM_PATH
        ? { executablePath: process.env.CHROMIUM_PATH }
        : { channel: 'chromium' }),
      headless: true,
      args: ['--no-sandbox'],
      viewport: { width: 1280, height: 900 },
    })
    .then((c) => (contexts.push(c), c.setDefaultTimeout(15000), c));
const locked = (p, timeout = 15000) =>
  p.locator('.boot[data-access="locked"]').waitFor({ timeout });
const open = (p) => p.locator('main h1').waitFor({ timeout: 15000 });
/** IndexedDB helpers. Page code must not use eval (production CSP), so operations are explicit. */
const idb = (p, op, store, row) =>
  p.evaluate(
    async ([op, store, row]) => {
      const d = await new Promise((ok, no) => {
        const r = indexedDB.open('servixa-local');
        r.onsuccess = () => ok(r.result);
        r.onerror = () => no(r.error);
      });
      try {
        return await new Promise((ok, no) => {
          const t = d.transaction(store, op === 'put' ? 'readwrite' : 'readonly'),
            r = op === 'put' ? t.objectStore(store).put(row) : t.objectStore(store).getAll();
          t.oncomplete = () => ok(r.result);
          t.onerror = () => no(t.error);
        });
      } finally {
        d.close();
      }
    },
    [op, store, row],
  );
const getAll = (p, store) => idb(p, 'getAll', store);
/** Seconds between `flip()` and the lock screen appearing, measured on the page's own clock. */
const lockLatency = async (p, flip) => {
  await p.evaluate(() => {
    window.__lockAt = null;
    window.__lockWatch ||= new MutationObserver(() => {
      if (window.__lockAt == null && document.querySelector('.boot[data-access="locked"]'))
        window.__lockAt = performance.now();
    });
    window.__lockWatch.observe(document.body, { subtree: true, childList: true, attributes: true });
  });
  const t0 = await p.evaluate(() => performance.now());
  flip();
  await locked(p);
  return ((await p.evaluate(() => window.__lockAt)) - t0) / 1000;
};
const timed = async (fn) => {
  const t = performance.now();
  await fn();
  return (performance.now() - t) / 1000;
};
async function scenario(name, fn, skip) {
  if (skip) {
    results.push({ name, status: 'SKIPPED', note: skip });
    return console.log('SKIP', name, '-', skip);
  }
  const t = performance.now();
  try {
    const note = await fn();
    results.push({ name, status: 'PASS', ms: Math.round(performance.now() - t), note });
    console.log('PASS', name, note ? '— ' + note : '');
  } catch (e) {
    results.push({ name, status: 'FAIL', note: e.message });
    console.error('FAIL', name, '\n', e.stack);
    process.exitCode = 1;
  }
}
async function signup(p) {
  await p.getByRole('button', { name: 'Add material', exact: true }).first().click();
  const d = p.getByRole('dialog');
  await d.locator('[name="owner"]').fill('QA Owner');
  await d.locator('[name="business"]').fill('QA Textile Workshop');
  await d.locator('[name="username"]').fill('local.admin');
  await d.locator('[name="password"]').fill('Local-test-pass-2026');
  await d.locator('button[type="submit"]').click();
  await p.getByRole('heading', { name: 'Dashboard', exact: true }).waitFor();
}
const addCategory = async (p, name) => {
  await p.locator('nav a[href="#categories"]').click();
  await p.getByRole('button', { name: 'Add category', exact: true }).first().click();
  await p.getByRole('dialog').locator('[name="name"]').fill(name);
  return p.locator('[role="dialog"] button[type="submit"]'); // CSS: still reachable while aria-hidden
};

try {
  const backend = await serveStatic({ directory: dist, port: 0 });
  servers.push(backend.server);
  const gw = await gateway(backend).listen();
  const ctx = await launch('main');
  const p = ctx.pages()[0];
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));

  // ───────── Test 1 ─────────
  await scenario(
    '1 Normal online access: app opens, owner signs up, writes persist, heartbeat is lightweight',
    async () => {
      await p.goto(gw.origin);
      await open(p);
      assert.equal(await p.locator('.boot[data-access]').count(), 0);
      await signup(p);
      const submit = await addCategory(p, 'Textiles');
      await submit.click();
      await p.getByRole('cell', { name: 'Textiles', exact: true }).waitFor();
      assert.equal(
        (await getAll(p, 'categories')).some((c) => c.name === 'Textiles'),
        true,
      );
      const meta = await p.evaluate(async () => {
        const r = await fetch('/api/heartbeat?n=probe-12345678', { cache: 'no-store' });
        return { status: r.status, cc: r.headers.get('cache-control'), body: await r.text() };
      });
      assert.equal(meta.status, 200);
      assert.match(meta.cc, /no-store/);
      assert.ok(meta.body.length < 80, meta.body);
      assert.deepEqual(errors, []);
      return `heartbeat body ${meta.body.length} bytes`;
    },
  );

  // ───────── Test 11 (request budget) ─────────
  await scenario(
    '11a Heartbeat budget: one request per ~5 s per tab, never overlapping',
    async () => {
      gw.hits.length = 0;
      await p.waitForTimeout(31000);
      const n = gw.hits.filter((h) => h === '/api/heartbeat').length;
      assert.ok(n >= 5 && n <= 7, 'heartbeats in 31 s: ' + n);
      return `${n} heartbeats in 31 s`;
    },
  );

  // ───────── Tests 2/3: backend unavailable and disconnection ─────────
  await scenario(
    '3 Backend unavailable (heartbeat 503): open tab locks within the 10 s window, controls disabled, no data change',
    async () => {
      const before = JSON.stringify(await getAll(p, 'categories'));
      const submit = await addCategory(p, 'Held in an open form');
      const s = await lockLatency(p, () => (gw.mode = 'hbDown'));
      assert.ok(s <= 10.1, 'locked after ' + s);
      assert.equal(await p.locator('main').isVisible(), false);
      assert.equal(
        await p
          .locator('body')
          .innerText()
          .then((t) => t.includes('QA Textile Workshop') || t.includes('Textiles')),
        false,
      );
      assert.match(
        await p.locator('.boot').innerText(),
        /active internet connection and server authorization are required/i,
      );
      // a scripted click on the hidden submit button must not write anything
      await submit.evaluate((b) => b.click());
      await p.waitForTimeout(500);
      assert.equal(JSON.stringify(await getAll(p, 'categories')), before);
      return `locked ${s.toFixed(1)} s after the heartbeat started failing`;
    },
  );
  await scenario(
    '10 Recovery: heartbeat returns → same tab resumes automatically with its in-memory form intact',
    async () => {
      gw.mode = 'ok';
      const s = await timed(() =>
        p.locator('.boot[data-access]').waitFor({ state: 'detached', timeout: 12000 }),
      );
      assert.equal(
        await p.getByRole('dialog').locator('[name="name"]').inputValue(),
        'Held in an open form',
      );
      await p.getByRole('button', { name: 'Close dialog' }).click();
      return `resumed ${s.toFixed(1)} s after the endpoint recovered`;
    },
  );
  await scenario(
    '2 Internet disconnection: lock is immediate on the offline event; reload cannot restore; reconnect resumes',
    async () => {
      await ctx.setOffline(true);
      const s = await timed(() => locked(p, 3000));
      assert.equal(await p.locator('main').isVisible(), false);
      await assert.rejects(p.reload({ timeout: 5000 }));
      await ctx.setOffline(false);
      await p.reload();
      await open(p);
      return `locked ${s.toFixed(1)} s after disconnect`;
    },
  );
  await scenario(
    'Server denial (403 from the heartbeat) locks immediately, not after 10 s',
    async () => {
      gw.mode = 'hbDeny';
      const s = await timed(() => locked(p, 9000));
      assert.ok(s < 6.5, 'denial lock took ' + s);
      gw.mode = 'ok';
      await p.locator('.boot[data-access]').waitFor({ state: 'detached', timeout: 12000 });
      return `locked ${s.toFixed(1)} s after denial`;
    },
  );

  // ───────── Tests 4/5/6/8: paused deployment ─────────
  await scenario(
    '4 Production deployment paused (503 everywhere): previously opened tab locks within 10 s',
    async () => {
      const s = await lockLatency(p, () => (gw.mode = 'paused'));
      assert.ok(s <= 10.1, 'locked after ' + s);
      return `locked ${s.toFixed(1)} s after pause`;
    },
  );
  await scenario(
    '5 Refresh while paused: nothing is restored from cache; new tab neither',
    async () => {
      await p.reload();
      assert.match(await p.locator('body').innerText(), /DEPLOYMENT_PAUSED/);
      assert.equal(await p.locator('main').count(), 0);
      const q = await ctx.newPage();
      await q.goto(gw.origin);
      assert.match(await q.locator('body').innerText(), /DEPLOYMENT_PAUSED/);
      assert.equal(await q.locator('#root > *').count(), 0);
      await q.close();
    },
  );
  await scenario(
    '8 localStorage/sessionStorage/IndexedDB (accounts, data, session token) cannot authorize or reveal data',
    async () => {
      gw.mode = 'ok';
      await p.goto(gw.origin);
      await open(p);
      await p.evaluate(() => {
        localStorage.setItem('authorized', 'true');
        localStorage.setItem(
          'servixa-access',
          JSON.stringify({ ok: true, until: Date.now() + 1e9 }),
        );
        sessionStorage.setItem('servixa-access', 'granted');
      });
      assert.ok((await getAll(p, 'accounts')).length === 1);
      assert.ok(await p.evaluate(() => !!sessionStorage.getItem('servixa-session')));
      gw.mode = 'hbDown'; // static files still served (e.g. stale CDN) but the control endpoint is dead
      await p.reload();
      await locked(p);
      assert.equal(await p.locator('main').isVisible(), false);
      const text = await p.locator('body').innerText();
      assert.ok(!/QA Textile|Textiles|Dashboard/.test(text), text);
      assert.ok((await getAll(p, 'accounts')).length === 1); // stored data is preserved, merely unreachable
      return 'records preserved, none rendered';
    },
  );
  await scenario(
    '6 Previously cached JavaScript/CSS execute but cannot bypass authorization',
    async () => {
      // gw.mode is still hbDown from the previous scenario; assets come from the browser HTTP cache.
      gw.hits.length = 0;
      await p.reload();
      await locked(p);
      const assetFetches = gw.hits.filter((h) => h.startsWith('/assets/')).length;
      assert.equal(assetFetches, 0, 'assets were revalidated over the network');
      assert.equal(await p.locator('main').isVisible(), false);
      return 'bundle served from HTTP cache (0 asset requests) yet application stayed locked';
    },
  );
  await scenario(
    '9 Multiple tabs enforce authorization independently and resume independently',
    async () => {
      gw.mode = 'ok';
      await p.locator('.boot[data-access]').waitFor({ state: 'detached', timeout: 12000 });
      const q = await ctx.newPage();
      await q.goto(gw.origin);
      await q.locator('.lock-screen, main h1').first().waitFor(); // a new tab has no sign-in token
      const [a, b] = await Promise.all([
        lockLatency(p, () => (gw.mode = 'hbDown')),
        lockLatency(q, () => {}),
      ]);
      assert.ok(a <= 11.1 && b <= 11.1, `locked after ${a} / ${b}`);
      gw.mode = 'ok';
      await Promise.all(
        [p, q].map((x) =>
          x.locator('.boot[data-access]').waitFor({ state: 'detached', timeout: 12000 }),
        ),
      );
      await q.close();
      return `tabs locked after ${a.toFixed(1)} s and ${b.toFixed(1)} s`;
    },
  );

  // ───────── Test 7: legacy service worker and PWA ─────────
  const legacy = process.env.LEGACY_SITE;
  await scenario(
    '7 Legacy offline installation (previous release) is migrated: worker and shell caches removed, data kept, offline no longer runs the app',
    async () => {
      const old = await serveStatic({ directory: legacy, port: 0 });
      servers.push(old.server);
      const g2 = await gateway(old).listen();
      const c2 = await launch('legacy');
      const lp = c2.pages()[0];
      await lp.goto(g2.origin);
      await open(lp);
      await lp.evaluate(() => navigator.serviceWorker.ready.then(() => true));
      assert.ok(
        (await lp.evaluate(() => caches.keys())).some((k) => k.startsWith('servixa-shell-')),
      );
      await idb(lp, 'put', 'categories', { id: 'qa-marker', name: 'Marker' });
      await c2.setOffline(true); // the old release really does run with no network
      await lp.reload();
      await open(lp);
      await c2.setOffline(false);
      g2.target = backend; // the new release is deployed at the same URL
      await lp.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r.update()));
      await lp.waitForFunction(
        async () =>
          (await navigator.serviceWorker.getRegistrations()).length === 0 &&
          !(await caches.keys()).some((k) => k.startsWith('servixa-shell-')),
        null,
        { timeout: 15000 },
      );
      await lp.waitForLoadState('load');
      await open(lp);
      assert.equal(
        (await getAll(lp, 'categories')).some((c) => c.id === 'qa-marker'),
        true,
      );
      await c2.setOffline(true);
      await assert.rejects(lp.reload({ timeout: 5000 }));
      await c2.setOffline(false);
      return 'old tab migrated to the gated build; offline reload now fails';
    },
    !legacy || !(await exists(join(legacy, 'sw.js')))
      ? 'set LEGACY_SITE to the previous release'
      : '',
  );
  await scenario(
    '7b New build: no service-worker registration, no caches, sw.js is the self-removing worker',
    async () => {
      gw.mode = 'ok';
      await p.goto(gw.origin);
      await open(p);
      await p.waitForTimeout(500);
      assert.equal(
        await p.evaluate(() => navigator.serviceWorker.getRegistrations().then((r) => r.length)),
        0,
      );
      assert.deepEqual(await p.evaluate(() => caches.keys()), []);
      const sw = await readFile(join(dist, 'sw.js'), 'utf8');
      assert.ok(!/addEventListener\('fetch'/.test(sw) && !/cache\.addAll|caches\.open/.test(sw));
      const res = await p.evaluate(() =>
        fetch('/sw.js').then((r) => r.headers.get('cache-control')),
      );
      assert.match(res, /no-store/);
    },
  );

  // ───────── Independent control plane ─────────
  const ctl = process.env.CONTROL_BUILD;
  await scenario(
    'Independent control plane: pausing the heartbeat origin locks an app whose own host is healthy',
    async () => {
      const app = await serveStatic({ directory: ctl, port: 0 });
      servers.push(app.server);
      process.env.HEARTBEAT_ALLOWED_ORIGINS = app.origin;
      let down = false;
      const control = http.createServer((req, res) =>
        down ? res.writeHead(503).end('paused') : heartbeat(req, res),
      );
      servers.push(control);
      await new Promise((ok) => control.listen(4991, '127.0.0.1', ok));
      const c3 = await launch('control');
      const cp = c3.pages()[0];
      await cp.goto(app.origin);
      await open(cp);
      const s = await lockLatency(cp, () => (down = true));
      assert.ok(s <= 10.1);
      down = false;
      await cp.locator('.boot[data-access]').waitFor({ state: 'detached', timeout: 12000 });
      return `locked ${s.toFixed(1)} s after the control plane went down although the app host stayed up`;
    },
    !ctl || !(await exists(join(ctl, 'index.html'))) ? 'set CONTROL_BUILD (see header)' : '',
  );
  assert.deepEqual(errors, []);
} finally {
  console.log(
    '\n' +
      results
        .map((r) => `${r.status.padEnd(7)} ${r.name}${r.note ? ' — ' + r.note : ''}`)
        .join('\n'),
  );
  for (const c of contexts) await c.close().catch(() => {});
  for (const s of servers) (s.closeAllConnections?.(), s.close());
  await rm(tmp, { recursive: true, force: true });
  if (results.some((r) => r.status === 'FAIL')) process.exitCode = 1;
  setTimeout(() => process.exit(), 200);
}

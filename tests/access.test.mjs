import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createAccessController } from '../src/services/access.js';
import heartbeat from '../api/heartbeat.js';
import { openDatabase, commit, setWriteGuard } from '../src/db/index.js';
import { id } from '../src/core/model.js';

/** Deterministic clock, timers, network and browser events. */
function rig(opts = {}) {
  let t = 1000,
    seq = 0;
  const timers = new Map(),
    listeners = {},
    docListeners = {},
    calls = [],
    net = { mode: 'ok', delay: 0, status: 200, tamper: null };
  const env = {
    navigator: { onLine: true },
    document: {
      visibilityState: 'visible',
      addEventListener: (n, f) => (docListeners[n] = f),
      removeEventListener: (n) => delete docListeners[n],
    },
    addEventListener: (n, f) => (listeners[n] = f),
    removeEventListener: (n) => delete listeners[n],
  };
  const fetch = (url, init) => {
    const n = new URL(url, 'http://x').searchParams.get('n'),
      call = { url, init, n, resolve: null };
    calls.push(call);
    return new Promise((resolve, reject) => {
      call.resolve = (over = {}) => {
        const status = over.status ?? net.status,
          body = 'body' in over ? over.body : { ok: true, n: net.tamper ?? n };
        resolve({ ok: status >= 200 && status < 300, status, json: async () => body });
      };
      call.reject = reject;
      init.signal.addEventListener('abort', () =>
        reject(Object.assign(Error('aborted'), { name: 'AbortError' })),
      );
    });
  };
  const c = createAccessController({
    env,
    fetch,
    now: () => t,
    wall: () => t,
    nonce: () => 'nonce-' + ++seq + '-abcdefgh',
    isOnline: () => env.navigator.onLine,
    setTimeout: (f, ms) => {
      const k = Symbol();
      timers.set(k, { f, at: t + ms });
      return k;
    },
    clearTimeout: (k) => timers.delete(k),
    ...opts,
  });
  const advance = async (ms) => {
    const end = t + ms;
    for (;;) {
      const due = [...timers.entries()]
        .filter(([, v]) => v.at <= end)
        .sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      t = Math.max(t, due[1].at);
      timers.delete(due[0]);
      due[1].f();
      await tick();
    }
    t = end;
  };
  const tick = () => new Promise((r) => setImmediate(r));
  return { c, env, listeners, docListeners, calls, net, advance, tick, now: () => t, timers };
}
const answer = async (r, i = r.calls.length - 1, over) => {
  r.calls[i].resolve(over);
  await r.tick();
};

test('starts pending, authorizes only after a fresh echoed nonce, and never trusts storage', async () => {
  const r = rig();
  assert.equal(r.c.getState(), 'pending');
  assert.equal(r.c.isAuthorized(), false);
  assert.throws(() => r.c.assertAuthorized(), /authorization is required/);
  r.c.start();
  assert.equal(r.calls.length, 1);
  assert.match(r.calls[0].url, /^\/api\/heartbeat\?n=nonce-1/);
  assert.equal(r.calls[0].init.cache, 'no-store');
  assert.equal(r.c.getState(), 'pending');
  await answer(r);
  assert.equal(r.c.getState(), 'authorized');
  assert.doesNotThrow(() => r.c.assertAuthorized());
  r.c.stop();
});

test('heartbeats every 5 s without overlapping requests and keeps access while healthy', async () => {
  const r = rig();
  r.c.start();
  await answer(r);
  for (let i = 0; i < 6; i++) {
    await r.advance(5000);
    assert.equal(r.calls.length, i + 2);
    await answer(r);
    assert.equal(r.c.getState(), 'authorized');
  }
  // while a request hangs, focus/visibility events do not start a second one
  await r.advance(5000);
  const n = r.calls.length;
  r.listeners.focus();
  r.docListeners.visibilitychange();
  assert.equal(r.calls.length, n);
  r.c.stop();
});

test('locks 10 s after the last successful validation when the backend stops answering', async () => {
  const r = rig();
  r.c.start();
  await answer(r); // validated at t0
  await r.advance(5000);
  assert.equal(r.calls.length, 2); // beat 2 hangs → aborted by the 4 s timeout
  await r.advance(4000);
  assert.equal(r.c.getState(), 'authorized'); // 9 s: still inside the window
  await r.advance(1000);
  assert.equal(r.c.getState(), 'locked');
  assert.equal(r.c.getReason(), 'expired');
  assert.throws(() => r.c.assertAuthorized(), /authorization is required/);
  r.c.stop();
});

test('isAuthorized() expires from the clock alone, even if no timer ever fires', async () => {
  let clock = 0;
  const c = createAccessController({
    env: { navigator: { onLine: true } },
    fetch: async (u) => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, n: new URL(u, 'http://x').searchParams.get('n') }),
    }),
    now: () => clock,
    wall: () => clock,
    setTimeout: () => 0, // timers fully throttled: never fire
    clearTimeout() {},
  });
  c.start();
  await new Promise((r) => setImmediate(r));
  assert.equal(c.isAuthorized(), true);
  clock = 9999;
  assert.equal(c.isAuthorized(), true);
  clock = 10000;
  assert.equal(c.isAuthorized(), false);
  assert.throws(() => c.assertAuthorized(), /authorization is required/);
  assert.equal(c.getState(), 'locked');
  c.stop();
});

test('wall-clock jumps (sleep/resume) cannot extend a grant', async () => {
  let mono = 0,
    wall = 1_000_000;
  const c = createAccessController({
    env: { navigator: { onLine: true } },
    fetch: async (u) => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, n: new URL(u, 'http://x').searchParams.get('n') }),
    }),
    now: () => mono,
    wall: () => wall,
    setTimeout: () => 0,
    clearTimeout() {},
  });
  c.start();
  await new Promise((r) => setImmediate(r));
  assert.equal(c.isAuthorized(), true);
  wall += 3_600_000; // laptop slept for an hour; the monotonic clock barely moved
  mono += 1000;
  assert.equal(c.isAuthorized(), false);
  c.stop();
});

test('server denial, 5xx, wrong nonce, malformed or cached bodies never authorize', async () => {
  for (const [over, reason] of [
    [{ status: 403, body: { ok: false } }, 'denied'],
    [{ status: 401, body: {} }, 'denied'],
    [{ status: 503, body: {} }, 'unreachable'],
    [{ status: 200, body: { ok: true, n: 'someone-elses-nonce' } }, 'invalid'],
    [{ status: 200, body: { ok: false, n: 'x' } }, 'invalid'],
    [{ status: 200, body: null }, 'invalid'],
  ]) {
    const r = rig();
    r.c.start();
    await answer(r, 0, over);
    assert.equal(r.c.getState(), 'locked', JSON.stringify(over));
    assert.equal(r.c.getReason(), reason);
    assert.equal(r.c.isAuthorized(), false);
    r.c.stop();
  }
});

test('an explicit denial locks immediately, even inside the 10 s window; recovery is automatic', async () => {
  const r = rig();
  r.c.start();
  await answer(r);
  await r.advance(5000);
  await answer(r, undefined, { status: 403, body: { ok: false } });
  assert.equal(r.c.getState(), 'locked');
  assert.equal(r.c.getReason(), 'denied');
  await r.advance(2000); // locked tabs keep probing and resume by themselves
  const last = r.calls.length - 1;
  await answer(r, last);
  assert.equal(r.c.getState(), 'authorized');
  assert.doesNotThrow(() => r.c.assertAuthorized());
  r.c.stop();
});

test('offline event locks at once, a response finishing afterwards is discarded, online resumes', async () => {
  const r = rig();
  r.c.start();
  await answer(r);
  await r.advance(5000); // request 2 in flight
  r.env.navigator.onLine = false;
  r.listeners.offline();
  assert.equal(r.c.getState(), 'locked');
  assert.equal(r.c.getReason(), 'offline');
  await r.calls.at(-1).resolve(); // late answer from before the disconnect
  await r.tick();
  assert.equal(r.c.getState(), 'locked');
  assert.equal(r.c.isAuthorized(), false);
  const n = r.calls.length;
  await r.advance(5000); // still offline → no network attempts at all
  assert.equal(r.calls.length, n);
  r.env.navigator.onLine = true;
  r.listeners.online();
  await answer(r);
  assert.equal(r.c.getState(), 'authorized');
  r.c.stop();
});

test('a tab that becomes visible/focused after a long freeze locks immediately and revalidates', async () => {
  const r = rig();
  r.c.start();
  await answer(r);
  r.timers.clear();
  r.net.status = 200;
  // jump 60 s without any timer running (background-tab throttling)
  const target = r.now() + 60000;
  while (r.now() < target) await r.advance(Math.min(1, target - r.now()));
  r.docListeners.visibilitychange();
  assert.equal(r.c.getState(), 'locked');
  const call = r.calls.at(-1);
  assert.equal(call.n, 'nonce-' + r.calls.length + '-abcdefgh');
  await answer(r);
  assert.equal(r.c.getState(), 'authorized');
  r.c.stop();
});

test('bfcache restore (pageshow persisted) discards pre-freeze attempts and validates again', async () => {
  const r = rig();
  r.c.start();
  const first = r.calls.length;
  r.listeners.pageshow({ persisted: true });
  assert.equal(r.calls.length, first + 1);
  await r.calls[first - 1].resolve(); // old attempt answering late
  await r.tick();
  assert.equal(r.c.getState(), 'pending');
  await answer(r);
  assert.equal(r.c.getState(), 'authorized');
  r.c.stop();
});

test('interval, maximum age and timeout are configurable and bounded', () => {
  const r = rig({ interval: 100, maxAge: 1, timeout: 1e9 });
  assert.deepEqual(r.c.config, {
    url: '/api/heartbeat',
    interval: 1000,
    maxAge: 2000,
    timeout: 1000,
  });
  const d = rig();
  assert.deepEqual(d.c.config, {
    url: '/api/heartbeat',
    interval: 5000,
    maxAge: 10000,
    timeout: 4000,
  });
  const s = rig({
    interval: '3000',
    maxAge: '9000',
    url: 'https://control.example/api/heartbeat?x=1',
  });
  assert.equal(s.c.config.interval, 3000);
  assert.equal(s.c.config.maxAge, 9000);
  s.c.start();
  assert.match(s.calls[0].url, /^https:\/\/control\.example\/api\/heartbeat\?x=1&n=/);
  s.c.stop();
});

test('after stop() nothing can authorize', async () => {
  const r = rig();
  r.c.start();
  r.c.stop();
  await r.calls[0].resolve();
  await r.tick();
  assert.equal(r.c.isAuthorized(), false);
});

function call(method, url, env = {}) {
  const saved = { ...process.env };
  Object.assign(process.env, env);
  let out;
  const res = {
    writeHead: (status, headers) => (out = { status, headers }),
    end: (body) => (out.body = body && JSON.parse(body)),
  };
  heartbeat({ method, url, headers: env.__origin ? { origin: env.__origin } : {} }, res);
  for (const k of Object.keys(env))
    k in saved ? (process.env[k] = saved[k]) : delete process.env[k];
  return out;
}
test('heartbeat endpoint: echoes the nonce, is never cacheable, rejects bad input and honours the kill switch', () => {
  const ok = call('GET', '/api/heartbeat?n=abcdefgh1234');
  assert.equal(ok.status, 200);
  assert.deepEqual([ok.body.ok, ok.body.n], [true, 'abcdefgh1234']);
  assert.match(ok.headers['Cache-Control'], /no-store/);
  assert.equal(ok.headers.Expires, '0');
  assert.equal(ok.headers['Vercel-CDN-Cache-Control'], 'no-store');
  assert.equal(call('GET', '/api/heartbeat').status, 400);
  assert.equal(call('GET', '/api/heartbeat?n=<script>').status, 400);
  assert.equal(call('POST', '/api/heartbeat?n=abcdefgh1234').status, 405);
  const off = call('GET', '/api/heartbeat?n=abcdefgh1234', { SERVIXA_ACCESS_DISABLED: 'true' });
  assert.equal(off.status, 403);
  assert.equal(off.body.ok, false);
  assert.match(off.headers['Cache-Control'], /no-store/);
});
test('heartbeat CORS is opt-in per origin (independent control-plane deployment)', () => {
  const none = call('GET', '/api/heartbeat?n=abcdefgh1234', { __origin: 'https://app.example' });
  assert.equal(none.headers['Access-Control-Allow-Origin'], undefined);
  const yes = call('GET', '/api/heartbeat?n=abcdefgh1234', {
    __origin: 'https://app.example',
    HEARTBEAT_ALLOWED_ORIGINS: 'https://other.example, https://app.example',
  });
  assert.equal(yes.headers['Access-Control-Allow-Origin'], 'https://app.example');
});

test('database writes are refused while unauthorized and succeed when authorized; reads and data are untouched', async () => {
  const d = await openDatabase('guard-' + id());
  let authorized = false;
  setWriteGuard(() => {
    if (!authorized) throw Error('Online authorization is required. Reconnect to continue.');
  });
  try {
    const row = { id: 'settings', note: 'x' };
    await assert.rejects(commit(d, 0, [{ store: 'settings', row }]), /authorization is required/);
    authorized = true;
    assert.equal(await commit(d, 0, [{ store: 'settings', row }]), 1);
    authorized = false;
    await assert.rejects(
      commit(d, 1, [{ store: 'settings', key: 'settings' }]),
      /authorization is required/,
    );
    authorized = true;
    const stored = await new Promise((ok) => {
      const r = d.transaction('settings').objectStore('settings').get('settings');
      r.onsuccess = () => ok(r.result);
    });
    assert.equal(stored.note, 'x'); // nothing was lost by the refused write
  } finally {
    setWriteGuard(null);
  }
});

test('an expiry timer that fires a millisecond early still locks at the 10 s mark', async () => {
  let clock = 0;
  const timers = [];
  const c = createAccessController({
    env: { navigator: { onLine: true } },
    fetch: async (u) => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, n: new URL(u, 'http://x').searchParams.get('n') }),
    }),
    now: () => clock,
    wall: () => clock,
    setTimeout: (f, ms) => timers.push({ f, at: clock + ms }) && timers.length - 1,
    clearTimeout: (i) => timers[i] && (timers[i].dead = true),
  });
  c.start();
  await new Promise((r) => setImmediate(r));
  const expiry = timers.filter((t) => !t.dead).find((t) => t.at === 10000);
  assert.ok(expiry, 'expiry timer armed for exactly maxAge');
  clock = 9999; // fires early
  expiry.dead = true;
  expiry.f();
  assert.equal(c.getState(), 'authorized');
  const rearmed = timers.filter((t) => !t.dead && t.at === 10000)[0];
  assert.ok(rearmed, 'timer re-armed for the remaining millisecond');
  clock = 10000;
  rearmed.f();
  assert.equal(c.getState(), 'locked');
  c.stop();
});

test('default nonce is 128 random bits, unique per request, and accepted by the endpoint', async () => {
  const seen = [];
  const c = createAccessController({
    env: { navigator: { onLine: true } },
    fetch: async (u) => {
      seen.push(new URL(u, 'http://x').searchParams.get('n'));
      return { ok: false, status: 503, json: async () => ({}) };
    },
    setTimeout: () => 0,
    clearTimeout() {},
  });
  c.start();
  await new Promise((r) => setImmediate(r));
  c.check();
  await new Promise((r) => setImmediate(r));
  assert.equal(seen.length, 2);
  assert.match(seen[0], /^[0-9a-f]{32}$/);
  assert.notEqual(seen[0], seen[1]);
  assert.equal(call('GET', `/api/heartbeat?n=${seen[0]}`).status, 200);
  c.stop();
});

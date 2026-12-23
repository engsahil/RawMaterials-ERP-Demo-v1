/**
 * Online-only access controller.
 *
 * The application is operational only while a *fresh* answer from the heartbeat endpoint exists.
 * Nothing read from browser storage can grant access: the only input is a live network response
 * that echoes a one-time random nonce (so cached, replayed or intercepted answers are rejected).
 *
 *   pending     → first validation has not completed yet
 *   authorized  → a validation started less than `maxAge` ms ago succeeded
 *   locked      → no successful validation within `maxAge`, the browser is offline, or the server denied access
 *
 * `isAuthorized()` recomputes the age on every call, so it never depends on a timer having fired
 * (background tabs throttle timers). Time is measured with both the monotonic and the wall clock;
 * the larger elapsed value wins, so neither suspend/resume nor a clock change can extend a grant.
 * Everything is injectable so the logic is unit-testable without a browser.
 */
export const DEFAULTS = Object.freeze({
  url: '/api/heartbeat',
  interval: 5000,
  maxAge: 10000,
  timeout: 4000,
});
const clamp = (v, lo, hi, d) =>
  Number.isFinite(Number(v)) && v !== '' && v != null ? Math.min(hi, Math.max(lo, Number(v))) : d;
export function createAccessController(options = {}) {
  const url = options.url || DEFAULTS.url;
  const maxAge = clamp(options.maxAge, 2000, 120000, DEFAULTS.maxAge);
  // At least two validation attempts always fit inside the maximum age.
  const half = Math.floor(maxAge / 2);
  const interval = clamp(options.interval, 1000, half, Math.min(DEFAULTS.interval, half));
  const timeout = clamp(options.timeout, 500, half, Math.min(DEFAULTS.timeout, half));
  const env = options.env || globalThis;
  const doFetch = options.fetch || ((...a) => env.fetch(...a));
  const mono = options.now || (() => performance.now());
  const wall = options.wall || (() => Date.now());
  const later = options.setTimeout || ((f, ms) => setTimeout(f, ms));
  const cancel = options.clearTimeout || ((t) => clearTimeout(t));
  // getRandomValues works on plain-HTTP origins too (randomUUID needs a secure context)
  const nonce =
    options.nonce ||
    (() =>
      Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
        b.toString(16).padStart(2, '0'),
      ).join(''));
  const isOnline = options.isOnline || (() => env.navigator?.onLine !== false);

  let state = 'pending',
    reason = '',
    okMono = 0,
    okWall = 0,
    granted = false,
    inflight = null,
    epoch = 0,
    started = false,
    nextTimer = null,
    expiryTimer = null;
  const listeners = new Set();
  const age = () => Math.max(mono() - okMono, wall() - okWall);
  const fresh = () => granted && age() < maxAge;
  const set = (next, why = '') => {
    if (state === next && reason === why) return;
    state = next;
    reason = why;
    listeners.forEach((l) => l());
  };
  const lock = (why) => {
    granted = false;
    cancel(expiryTimer);
    set('locked', why);
  };
  const expire = () => {
    if (state === 'authorized' && !fresh()) lock('expired');
  };
  // Timers may fire fractionally early; re-arm until the age really is over, then lock.
  const armExpiry = () => {
    cancel(expiryTimer);
    expiryTimer = later(
      () => {
        if (state === 'authorized' && fresh()) armExpiry();
        else expire();
      },
      Math.max(1, maxAge - age()),
    );
  };
  const schedule = (ms) => {
    cancel(nextTimer);
    if (started) nextTimer = later(check, ms);
  };
  async function validate(id, signal) {
    const res = await doFetch(`${url}${url.includes('?') ? '&' : '?'}n=${id}`, {
      cache: 'no-store',
      signal,
    });
    if (res.status === 401 || res.status === 403) return 'denied';
    if (!res.ok) return 'unreachable';
    const body = await res.json();
    return body && body.ok === true && body.n === id ? 'ok' : 'invalid';
  }
  async function check() {
    cancel(nextTimer);
    if (!started || inflight) return; // never overlap requests
    expire();
    if (!isOnline()) {
      lock('offline');
      schedule(interval);
      return;
    }
    const myEpoch = epoch,
      sentMono = mono(),
      sentWall = wall(),
      id = nonce(),
      abort = new AbortController(),
      attempt = { abort },
      timer = later(() => abort.abort(), timeout);
    inflight = attempt;
    let outcome = 'unreachable';
    try {
      outcome = await validate(id, abort.signal);
    } catch {
      outcome = 'unreachable';
    } finally {
      cancel(timer);
      if (inflight === attempt) inflight = null;
    }
    // A response that finished after the controller was stopped, or after an offline/pageshow
    // event invalidated this attempt, can never extend or restore a grant.
    if (!started || myEpoch !== epoch) return;
    if (outcome === 'ok') {
      // The grant is dated from when the request was *sent*, the most conservative moment.
      okMono = sentMono;
      okWall = sentWall;
      granted = true;
      armExpiry();
      set('authorized');
    } else if (outcome === 'denied') lock('denied');
    else if (state !== 'authorized') lock(outcome === 'invalid' ? 'invalid' : 'unreachable');
    // a transient failure while authorized keeps the session open only until `maxAge` runs out
    schedule(outcome === 'ok' ? interval : Math.min(interval, 2000));
  }
  /** `force` discards any in-flight attempt (offline/online/bfcache restore); otherwise reuse it. */
  const revalidate = (force) => {
    expire();
    if (force === true) {
      epoch++;
      inflight?.abort.abort();
      inflight = null;
    }
    return check();
  };
  const onVisible = () => env.document?.visibilityState !== 'hidden' && revalidate();
  const onFocus = () => revalidate();
  const onOnline = () => revalidate(true);
  const onOffline = () => {
    epoch++;
    inflight?.abort.abort();
    inflight = null;
    lock('offline');
  };
  const onPageShow = (e) => e.persisted && revalidate(true);
  return {
    start() {
      if (started) return;
      started = true;
      env.document?.addEventListener('visibilitychange', onVisible);
      env.addEventListener?.('focus', onFocus);
      env.addEventListener?.('online', onOnline);
      env.addEventListener?.('offline', onOffline);
      env.addEventListener?.('pageshow', onPageShow);
      check();
    },
    stop() {
      started = false;
      epoch++;
      cancel(nextTimer);
      cancel(expiryTimer);
      env.document?.removeEventListener('visibilitychange', onVisible);
      env.removeEventListener?.('focus', onFocus);
      env.removeEventListener?.('online', onOnline);
      env.removeEventListener?.('offline', onOffline);
      env.removeEventListener?.('pageshow', onPageShow);
      granted = false;
      inflight?.abort.abort();
      inflight = null;
      set('pending');
    },
    check: () => revalidate(),
    isAuthorized: () => fresh(),
    assertAuthorized() {
      if (!fresh()) {
        if (state === 'authorized') lock('expired');
        throw Error('Online authorization is required. Reconnect to continue.');
      }
    },
    subscribe(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getState: () => state,
    getReason: () => reason,
    config: { url, interval, maxAge, timeout },
  };
}

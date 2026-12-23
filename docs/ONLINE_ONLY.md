# Online-only operation

The application no longer runs without the server. It is shown, and its database accepts writes, only while a
**fresh server validation** exists. This document records what was audited, how enforcement works, how to deploy
it, and — importantly — what it cannot do.

## 1. Read this first: what this architecture can and cannot enforce

Servixa is a *local-first* application. All business data lives in the browser's IndexedDB and all business logic
(commands, calculations, reports, invoices) executes in the browser. **There is no business API and no server-side
database.** Consequences:

* "Server-side authorization of protected operations" cannot be implemented without moving the data and logic to a
  server, which is a redesign and was explicitly out of scope. The server's only role is to answer the heartbeat.
* The gate is therefore **client-side enforcement driven by a server answer**. It reliably stops honest use of stale
  tabs, cached bundles, offline reloads, stale service workers and browser-stored flags. It cannot stop a determined
  person who owns the browser from editing the JavaScript, calling IndexedDB directly or blocking the lock screen with
  DevTools: the code and the data are on their machine. It is a deterrent/kill-switch for a demo, not DRM.
* If real enforcement is ever required, the business logic and data must move behind an authenticated server API.

## 2. How it works

```
browser tab ──GET /api/heartbeat?n=<random nonce>  (cache:'no-store')──▶ server
            ◀── 200 {"ok":true,"n":"<same nonce>","t":…}  Cache-Control: no-store
```

* `src/services/access.js` – dependency-free controller (≈200 lines, no React). States: `pending → authorized ⇄ locked`.
* A validation counts only if the response is HTTP 200, JSON, `ok === true` **and echoes this request's nonce**.
  A cached, replayed, proxied, captive-portal or error page can never satisfy it. 401/403 lock immediately.
* Heartbeat every **5 s** (`VITE_HEARTBEAT_INTERVAL_MS`), request timeout **4 s**, grant valid for at most **10 s**
  (`VITE_HEARTBEAT_MAX_AGE_MS`). Bounds are enforced: the interval and timeout never exceed half the maximum age, so at
  least two attempts fit inside the window. The next request is scheduled only after the previous one ended, so requests never
  overlap. After a failure it retries every ≤2 s; while locked it keeps probing so the app resumes by itself.
* The grant is dated from when the request was **sent** and its age is recomputed on every check using the larger of the
  monotonic and wall clocks. `isAuthorized()` therefore does not depend on a timer having fired (background tabs throttle
  timers) and cannot be extended by sleep/resume or clock changes.
* Re-validation is forced on `visibilitychange`, `focus`, `online`, and bfcache `pageshow`. `offline` locks immediately.
  `offline`, `online` and bfcache restore also **discard any in-flight attempt**, so a response that was already on its way
  cannot authorize afterwards (stale-response protection).
* **UI:** `src/ui/AccessGate.jsx` keeps the app mounted but `display:none` + `inert` + `aria-hidden` unless authorized, and shows the
  access-unavailable screen. Nothing is unmounted, so unsaved form input, in-memory state and every stored record survive a blip, and
  the app resumes automatically. While *pending* (first load) the app boots hidden in parallel, so the gate adds no render delay.
* **Writes:** `src/db/index.js` `commit()` – the single chokepoint for every business, credential, backup-restore and safety-copy
  write – calls a guard registered in `main.jsx` that throws unless a validation younger than the maximum age exists. A queued or
  delayed write issued after expiry is refused when it runs, not when it was requested. The app has no request queue/background sync.
* **CSP:** `connect-src 'none'` became `connect-src 'self'` (plus the control-plane origin, if configured). No other host is reachable.
* Tab sessions are independent: each tab runs its own controller; nothing is shared through storage.

## 3. Audit results (A–N)

| Area | Finding | Action |
|---|---|---|
| A Service workers | `src/pwa/worker.js` was a cache-first app shell: all navigations were answered from Cache Storage, with no network, and updates needed a user click. A paused deployment could never be noticed. | App no longer registers any worker. `sw.js` stays published as a **kill-switch worker** (`skipWaiting`, delete `servixa-shell-*` caches, unregister, reload windows, no fetch handler) so existing installations migrate on their next online visit. The app also unregisters leftovers at boot (`purgeOfflineShell`). |
| B PWA | Manifest + SW gave offline install. | Manifest/Install kept (UI unchanged); without a worker an installed copy needs the network like a tab and passes the same gate. "Offline ready"/"Apply update" UI removed. `no-store` on manifest. |
| C Cache Storage | Only the old worker used it. | No code uses it now; legacy `servixa-shell-*` caches are deleted. |
| D HTTP cache | `index.html` `no-cache`; hashed assets immutable. | `no-store` on HTML, `sw.js`, manifest, `/api/*` (`vercel.json`, `scripts/static.mjs`, heartbeat headers incl. `CDN-Cache-Control`). Hashed `/assets/*` stay `immutable` (safe: a cached bundle cannot run without a fresh validation). `no-store` on the document also keeps it out of bfcache. |
| E localStorage | **Not used** anywhere. | None needed. Tested that planted flags have no effect. |
| F IndexedDB | The primary store (`servixa-local` v2). | Schema, data and migration untouched. Reads remain possible for backup tooling but the UI is hidden and `commit()` refuses writes when unauthorized. Nothing is deleted. |
| G sessionStorage | One opaque sign-in token (`servixa-session`), verified locally against a stored digest. | Unchanged (preserves auth workflow). It authenticates the *user*; it cannot authorize the *application*, which requires the heartbeat. |
| H Cookies/sessions | None. Auth is local PBKDF2. | No change. No server-side session exists to validate (see §1). |
| I Client state | React in-memory snapshot could keep working in an open tab. | Gate hides/inerts the tree; writes are refused by the guard. State architecture unchanged. |
| J Local-first DB | IndexedDB only; no SQLite/PGlite/Dexie. | See F. |
| K Sync/queues | No Background Sync, no request queues, no retries. | Nothing to disable. Guard is checked at execution time. |
| L Static assets/CDN | Old bundles stay executable in open tabs and in the HTTP cache. | Runtime gate, not cache clearing. Verified: cached bundle loads (0 asset requests) yet stays locked. |
| M Server authz | There is no protected API. | Only the heartbeat exists (kill switch `SERVIXA_ACCESS_DISABLED`). See §1. |
| N Heartbeat | Did not exist. | §2. |

## 4. Deployment (Vercel)

Files that matter: `api/heartbeat.js` (Vercel Function), `vercel.json` (headers), `sw.js` (kill-switch), `src/…/access*.js`.

1. Merge, let Vercel build as it does today. No new dependencies; the function is plain Node and needs no secrets.
   Confirm `/api/heartbeat?n=abcdefgh` returns `{"ok":true,…}` with `Cache-Control: no-store` and that `/sw.js` is served.
2. **Never delete `sw.js`.** Old installations only clean themselves up when they can re-fetch it.
3. **Pausing**: Vercel documents that a paused project serves `503 DEPLOYMENT_PAUSED` for the production deployment, which also
   covers functions. The heartbeat then fails and every open tab locks ≤10 s after its last successful validation.
4. Optional immediate/granular kill switch: set `SERVIXA_ACCESS_DISABLED=true` (heartbeat answers 403). Vercel applies environment
   variable changes to *new* deployments, so this needs a redeploy; pausing is the instant lever.

### Independent control plane (recommended if pausing must be authoritative)

A heartbeat on the same deployment is sufficient to detect a pause of that deployment (§4.3, verified by simulation only — not against a
real paused Vercel project). It cannot help if some other copy of the static files keeps being served (another deployment URL, a mirror, a
stale CDN/proxy) while *its* functions are unreachable, and one project cannot lock another. For a single authoritative switch:

1. Deploy the same `api/heartbeat.js` (+ `vercel.json` if on Vercel) as a **separate tiny project/host** (any host that can run a Node
   handler: another Vercel project, a Cloudflare Worker port, etc.). It has no secrets and negligible load (one ~50-byte response per tab per 5 s).
2. On the control host set `HEARTBEAT_ALLOWED_ORIGINS=https://your-app-origin` (CORS allow-list; comma separated).
3. Build the app with `VITE_HEARTBEAT_URL=https://control.example/api/heartbeat` (this also adds that origin to the CSP).
4. Pause/disable the *control* project to lock **every** copy of the app, regardless of where it is hosted.

**Cost:** this introduces a second hosting project. Hobby/free tiers may suffice for this volume, but plan terms, limits and pricing change and
were not verified here; check your provider before enabling. Nothing was created or purchased by this change.

Build-time settings (all optional): `VITE_HEARTBEAT_URL` (default `/api/heartbeat`), `VITE_HEARTBEAT_INTERVAL_MS` (5000),
`VITE_HEARTBEAT_MAX_AGE_MS` (10000), `VITE_HEARTBEAT_TIMEOUT_MS` (4000).

## 5. Known limitations

* **Clients that still run the previous release while the deployment is paused cannot be reached.** That build has no heartbeat and was
  designed to run offline; nothing deployed now can change code already cached on their machine. They are migrated (worker removed, window
  reloaded into the gated build) the first time they are online *and* the deployment serves again — which is also when they would
  otherwise have kept using stale code. A user who never reconnects keeps their old copy.
* Client-side enforcement is bypassable by the device owner (§1).
* Background tabs: browsers throttle timers (≥1 s, up to 1/min after long hiding). The *write guard* and `isAuthorized()` use the clock and
  stay exact, but the lock **screen** of a hidden tab may appear up to ~1 s late (observed in testing) and is re-checked immediately when the tab is shown.
* A grant can overshoot the outage by the request round-trip; worst-case a tab can be operational for up to 10 s after the server goes away.
* Locking does not delete or encrypt local data; it hides it. Anyone with DevTools access can still read IndexedDB.
* The heartbeat adds one tiny request per tab every 5 s and a hard dependency on the heartbeat host's availability: if it is down, the app is
  down. That is the requested behaviour.
* Unsaved text typed into a form survives a lock/unlock, but not a page reload.
* Dev/preview servers (`vite`, `vite preview`) and `npm start` serve the same handler, so local work is unaffected; static hosts without
  `/api/heartbeat` (e.g. `python -m http.server`) leave the app locked by design.

## 6. Tests

`npm test` (unit): controller logic with fake clock/timers/network, heartbeat handler, write guard against IndexedDB.
`npm run test:online` (real Chromium, real 5 s/10 s timings, paused-deployment simulation, legacy-worker migration using the previous release,
independent control-plane origin). `npm run test:browser` (the pre-existing 30+ functional scenarios, adapted: offline posting replaced by
lock/resume). Set `CHROMIUM_PATH` to use a specific Chromium. See the pull request for executed results.

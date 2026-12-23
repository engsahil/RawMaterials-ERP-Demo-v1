# Servixa Raw Materials ERP

**Version 1.1.0** · Local-first, single-business inventory, purchasing, production and sales.

This is a working browser application, not a remote service. Stock, recipes, orders, invoices and local credentials are kept in IndexedDB on the device running the application. **There is no backend, business API, cloud database, telemetry, remote authentication or synchronization.** The application is **online-only**: it runs only while a server-side heartbeat confirms access (see [`docs/ONLINE_ONLY.md`](docs/ONLINE_ONLY.md)); that heartbeat is the only network request it makes and it carries no business data. The production Content Security Policy blocks every other connection, and no service worker or offline cache is used.

## Run the delivered application

1. Extract the ZIP into a normal folder. Open a terminal in `Servixa-Raw-Materials-ERP-v1.1.0/`.
2. With Node.js 20.20+ or 22+, run **`npm start`**. No dependency installation or build is required to run the included `site/` release.
3. Open **http://127.0.0.1:4173/**. Select **Create workspace** on the empty dashboard (or any write action). Enter owner name, business name, local username and a password of at least eight characters. Signup goes straight to the dashboard. There is no sample business and no default password.
4. Use the **same browser, profile, host and port** every time. `localhost` and `127.0.0.1` are different origins; changing the port also selects a different database.

The optional launcher is a **read-only static file host** plus the stateless `/api/heartbeat` endpoint. It serves packaged HTML, JavaScript, CSS, icons, the font and manifest. It does not receive business records, run business logic, handle login or open a database. To use another host it must also provide `/api/heartbeat` (the repository's `api/heartbeat.js` is a ready Vercel Function) or the application stays locked; `python3 -m http.server` and `file://` therefore no longer work.

The unowned dashboard shows actual empty balances and is read-only. Once a local administrator exists, a locked installation never renders its business records until sign-in. One business owner account is supported per browser profile and origin.

## A first working transaction

- **Suppliers** → add a supplier. **Raw Materials** → enter a unique SKU, stock unit, reference purchase price and minimum. Opening stock is optional and posts an opening balance, not a silent quantity change.
- **Purchases** → create a multi-line order. Open its reference → **Receive goods**. Enter only what arrived. Partial receipts remain open; overreceipts and repeated submission IDs are rejected. Payment and supplier liability begin at receipt, not at order creation.
- **Finished Products** → add a sellable item and selling price. **Recipes / BOM** → link it to materials and set a batch yield. A recipe in grams can consume an item stocked in kilograms. Incompatible dimensions are rejected. Editing a recipe creates a new immutable revision.
- **Production** → select product, recipe and output quantity. Review requirements and cost, then confirm. Materials are issued and finished inventory received in one IndexedDB transaction.
- **Customers** → create a customer for credit sales. **Sales** → add products, quantities, discount and payment. A walk-in sale must be paid in full. The posted invoice can be viewed or printed. **Return sale** reverses the original quantities and costs, including rounding. Record later payments from the invoice; a retained credit can be refunded later.
- **Inventory** traces every adjustment, receipt, issue and return to its source. **Wastage** deducts stock at carrying cost with a required reason. **Reports** provides 11 real reports with date filters and CSV export. Dashboard sales and purchases are net of returns; current inventory and current stock alerts are not historical period totals.

### Two consumption modes

| Mode | Production | Sale | Return |
|---|---|---|---|
| Production-based (default) | Consume ingredients and capitalize output | Issue finished stock only | Restore original finished stock cost |
| Direct consumption | Standalone batch posting disabled | Consume the selected recipe's ingredients; do not touch finished stock | Recover original component quantities and costs |

Change this in **Settings → General**. Existing transactions are never rewritten. Previously produced finished stock remains on hand in direct mode. For a direct-mode return, only post a recovery if the original components are physically reusable. Do not treat an intact returned assembly as disassembled material. Record irrecoverable loss using wastage or the appropriate documented adjustment.

### Quantity and money rules

Quantities use integer millionths of the chosen base unit (six decimal places). Money uses integer minor units with two decimals. Intermediate multiplication and proportional rounding use BigInt. Stock issues use moving weighted-average carrying cost; a final issue consumes the rounding remainder. Catalog purchase/reference prices are not historical stock values. Positive receipts increase carrying value; batches conserve it. Only the last matching fractional return takes the final cent. Nonrepresentable recipe scaling is rejected rather than silently rounded. Unit conversions require compatible dimensions. A new custom unit can be independent, or defined as a multiple of a compatible unit.

Unit changes are blocked after references exist. Currency changes are blocked once a price-bearing item or transaction exists; no exchange conversion is implied. Corrections post new documents. Referenced items can be archived only at zero stock. Unused items can be deleted. Name normalization uses NFKC, trimming, collapsed whitespace and case folding; editing an existing category does not conflict with itself.

## Backup, restore and transfer

**Settings → Backup & restore → Export complete backup** downloads one `.servixa` JSON file. It includes all nine business sections: settings/business profile (including currency, consumption mode, saved dashboard period, compact-row preference and installed local license), units, categories, materials/products, suppliers/customers, versioned recipes, source documents, ledger entries and event notifications. Orders, receipts, batches, invoices, partial payments, discounts, refunds, returns, wastage and adjustments are typed documents. Item opening quantities and values have source documents and movements. IDs, original dates, snapshots and links are preserved. Credentials, session tokens and the previous safety backup are deliberately excluded.

**The backup is not encrypted.** SHA-256 detects accidental corruption; it is not a secret signature or proof of authorship. Protect exported files. Do not import untrusted backups.

1. On a new browser/device, open the app and create its local owner account. Your password and username remain specific to that installation.
2. Choose **Restore / replace** or **Merge records**, then select the file. A worker checks schema/app versions, checksum, counts, duplicate identifiers, units, SKUs, relationships, invoice arithmetic, ordered receipts, return limits, chronological stock costs and ledger reconciliation. Nothing is written during preview.
3. Review the business name, export date and section counts. **Replace** requires typing `RESTORE`. It first initiates a safety-file download and retains the complete previous workspace in the local `safety` store as part of the same atomic database commit. If the download is blocked, the retained copy is available after a successful replace. A failed commit leaves both business data and the previous safety copy unchanged.
4. **Merge** retains local settings/identity and credentials. It imports new records, counts identical records once, combines read-state monotonically, and remaps compatible category, unit and contact aliases. Stock quantities are reconciled from the union of movements, never added as independent balances. Same SKU/different item IDs, duplicate document references, ambiguous aliases, incompatible currency, divergent stock histories and conflicting edits **block the whole merge**. No automatic guess is made between competing edits. Resolve such discrepancies in the source workspace or choose an authoritative replacement. Merge is not synchronization.
5. Wait for the commit confirmation. If another tab changed the database, validate the file again. Reported capacity is checked before restore where available; native storage failures abort the transaction. Import file limit: 50 MiB. Requests over the limit fail before parsing.

To recover the previous business, download **Previous workspace → Download safety backup** and restore that file. The latest pre-replacement safety copy is retained, not an unlimited backup history. Keep external copies, ideally after each business day. **Clearing site data, deleting a profile, browser eviction or uninstalling the browser can delete records. No cloud backup exists.**

## Online-only operation

The application locks itself whenever the server cannot confirm access: no internet, a paused or failed deployment, or an explicit denial. Locking hides the workspace and refuses every database write; **no record is deleted or changed**, and the application resumes by itself once a fresh validation succeeds. Use a normal browser window over **HTTPS or loopback HTTP**. The Install-app affordance remains (the app opens in its own window) but an installed copy needs the server exactly like a browser tab. Heartbeat interval, maximum age and the optional independent control-plane URL are build-time settings; deployment steps, the threat model and the limits of client-side enforcement are in [`docs/ONLINE_ONLY.md`](docs/ONLINE_ONLY.md).

Releases before this change installed an offline service worker. `sw.js` is still published, now as a self-removing worker: the first online visit of an old installation deletes its shell caches, unregisters it and reloads the window. Business records in IndexedDB are not touched. **Do not delete `sw.js` from the deployment.**

## Source, build and development

```sh
npm ci                         # pinned development dependencies
npm run dev                    # Vite static development preview, port 5173
npm test                       # domain, authentication, database and backup regression tests
npm run build                  # optimized static distribution in dist/
npx playwright install chromium
npm run test:browser           # real Chromium scenarios, isolated temporary profiles
npm run test:online            # real Chromium online-only/lock scenarios (see docs/ONLINE_ONLY.md)
npm run preview                # inspect the production dist/ build
```

On Linux CI, install browser system libraries with `npx playwright install --with-deps chromium`. Node 20.20+ or 22+ is recommended. The `site/` folder is a ready-to-serve build of the source in this archive. After changes, deploy `dist/` or replace `site/` with its contents. Vite's development host and its hot reload are development-only. Dependency installation may require internet access; the delivered application loads no third-party runtime assets.

## Architecture and project structure

```text
src/
  App.jsx                   shell, local session, routing and commit coordination
  main.jsx                  entry, online-access gate and error boundary
  styles.css                Green Minimal tokens, responsive and print styles
  pwa/worker.js             self-removing replacement for the retired offline service worker
  core/
    model.js                validation, units, quantities, exact proportional arithmetic
    commands.js             staged business commands, stock and financial documents
    audit.js                independent historical cost and transaction replay
    reports.js              reporting, dashboard aggregates and CSV output
  db/index.js               IndexedDB setup, non-destructive migration, snapshot and atomic writes
  services/
    auth.js                 PBKDF2 local owner and opaque session grant
    backup.js               format, SHA-256, validation and conflict-aware merge
    backup.worker.js        off-main-thread import parsing and validation
    restore.js              revision guard, safety copy and replacement/merge commit
    license.js              offline signed-license verification
    access.js               heartbeat controller: fresh server validation or locked
    access-runtime.js       browser singleton, build-time settings, legacy-worker cleanup
    public-key.json         public verification key only
  ui/                       reusable controls and all 17 application modules
api/heartbeat.js            stateless online-authorization endpoint (Vercel Function / local host)
vercel.json                 no-store headers for HTML, sw.js, manifest and /api
public/                     local identity, PNG icons and PWA manifest
scripts/                    static launcher and publisher-only license utilities
vite.config.js              build configuration, CSP and retired-worker emission
tests/                      independent calculations, storage, integration and browser scenarios
site/                       prebuilt static app and self-removing sw.js, ready to run
.github/workflows/check.yml  reproducible build and QA workflow
docs/                       architecture, design tokens, release QA and third-party notices
```

The database `servixa-local` uses schema version 2. Business data is read as a consistent snapshot. Indexed in-memory lookups serve views without one database query per cell. IndexedDB indexes cover SKU, document reference, type/date, source ID, recipe product and ledger item/source. Commands never mutate the input snapshot: they stage a write set, then a short readwrite transaction checks the workspace revision and commits all relevant stores together. Balance caches and immutable movements share the same commit. Concurrent stale writes are rejected; BroadcastChannel and visibility refresh update other tabs. A stable submission ID rejects duplicate postings. No network operation is placed inside a stock transaction. Large lists paginate, logs are not sent anywhere, and workers terminate on completion or navigation. See `docs/ARCHITECTURE.md` and `docs/DESIGN.md`.

## Local authentication and licensing

Passwords use PBKDF2-SHA-256, 210,000 iterations and a fresh 128-bit salt. Only a verifier is stored. An opaque per-login session token is kept in tab session storage; the database stores its SHA-256 digest. A new login replaces the existing grant. Username or password changes require the current password. Logout revokes the grant. There is no online reset service. Recover business records from backup into a fresh installation if credentials are lost.

**Local sign-in is an access convenience, not database encryption.** A person with control of the device, browser developer tools or application files can inspect or change local data. Use OS account protection, disk encryption and secure physical access for sensitive deployments.

Licenses are small `{body, signature}` files, where `body` is base64url-encoded UTF-8 JSON and the signature is ECDSA P-256 / SHA-256 (IEEE-P1363) over the exact ASCII body. The payload binds application name, license ID, workspace ID and expiry date. Settings shows inactive, invalid, verified/valid and activated states. Verification is repeated from the signed body; a saved activation flag alone is not sufficient. A license from another business cannot activate here. Inactive status does not lock the owner out of business records.

**Publisher workflow:** the supplied public key has signed QA vectors, but no corresponding private key is delivered. Before issuing commercial licenses choose your own publisher key on a secure workstation:

```sh
# Run from the project folder. The destination must be a NEW file OUTSIDE this project.
npm run license:keygen -- /secure/offline/servixa-issuer.pem
# Rebuild and distribute the updated public verification key, never the PEM.
npm run build
# Copy the exact workspace ID from Settings → License.
npm run license:sign -- /secure/offline/servixa-issuer.pem YOUR-WORKSPACE-ID 2028-12-31
```

Give the business the generated `business.servixa-license`. **Import signed license → Activate locally**. Keep the issuer private key off distributed devices, out of version control and out of ZIP archives. Rotating a publisher key invalidates licenses signed by the old key; regenerate the QA signatures for your own key if maintaining the corresponding verification tests. Local verification has no server-enforced revocation, trusted time source, or tamper-proof enforcement. Changing the local clock or app can undermine policy.

## Test evidence and operational scope

See **`docs/QA.md`** and `docs/qa/` for the executed release checks, measured versions and limits. Tests create their own isolated records, never a demo dataset in a real workspace. Native browser tests include installation, online-only locking and recovery, bulk worker import, financial workflows, safety backup, keyboard behavior and accessibility checks. Fault injection exercises error paths that are unsafe or impractical to force on an operator's real device.

This is a single-device, single-business operational ERP. It does not claim multi-user server security, multi-site sync, tax-filing compliance, payroll or complete double-entry accounting. Profit reporting is **gross profit from recorded net sales and COGS**, not net business profit. It excludes overhead, labor and taxes. Reports label period activity and as-of balances separately. Verify local accounting requirements, printer layout and recovery procedures on the actual deployment devices before relying on the app for live trading.

## Source archive

`npm run package` rebuilds, refreshes the packaged `site/`, and creates a source ZIP and SHA-256 sidecar in the parent directory (Python 3 required for this optional packaging step only). The archive includes `SOURCE-MANIFEST.sha256` for per-file verification. It excludes installed dependencies, caches, private keys, business backups, signing output and temporary browser profiles.

# Release verification · Servixa Raw Materials ERP 1.1.0

Executed on 2026-12-05 in an isolated Linux workspace, Node.js 20.20.2, npm 10.8.2, Vite 6.4.1 and Chromium 140.0.7339.186 (Playwright 1.55.1). These are executed checks, not a proposed test plan.

> **Superseded in part.** The *PWA*, *Offline operation* and *Update* rows below record the original 1.1.0 release, which ran offline from a service worker. That capability has been removed; the online-only checks that replace them are in `docs/ONLINE_ONLY.md` (`npm run test:online`).

| Suite | Executed result |
|---|---|
| `npm test` | **35 passed**, 0 failed, 0 skipped |
| `npm run test:browser` on the production distribution | **31 scenarios passed** |
| Browser runtime exceptions / external application requests observed | **0 / 0** |
| Production build | Completed; minified JavaScript, worker, local font, CSS, icons, manifest and service worker emitted |
| Large-data IndexedDB round trip | 1,253 items; 1,250 additional opening balances; exact data-section comparison passed |
| Real-browser bulk import | Worker validated and restored 1,253 items; 12-row pages and SKU filtering verified |
| PWA | Chromium installability checks clear; actual install, OS app-state query and uninstall succeeded |
| Offline operation | Disconnected reload, catalog creation, batch production, sale/return, order/receipt, export and merge succeeded |
| Update | A new worker waited for explicit approval; activating it preserved business records |
| Layout | Checks at 390, 640, 768, 1024, 1366 and 1440 px, mobile drawer, dialog fit and 125% zoom |
| Accessibility | axe-core WCAG 2 A/AA and 2.1 AA scans returned no violations in the five tested dashboard/catalog/report/settings/form views |
| Printing | Chromium PDF generation; 15-line invoice retained all lines in print media |
| Local licensing | Inactive, valid, activated, expired, malformed, wrong-business and tampered signatures; independent signing CLI verification |

`qa/domain-tests.tap`, `qa/browser-scenarios.json` and `qa/production-build.txt` contain the detailed results. The test runner creates temporary browser profiles; nothing is preloaded into a new business installation.

## Independent calculation checkpoint

Starting stock: 10 kg yarn at $4.00 and 10 fasteners at $0.50. Receive 5 kg at $6.00 and 10 fasteners at $1.25 in two receipts. The order itself has no stock impact. Total carrying value becomes $87.50.

A four-unit batch uses 2 kg of yarn and 8 fasteners. Independently expected carrying costs: $9.33 + $7.00 = **$16.33**. The batch must conserve total inventory value. Sell three units at $12.00, discount $3.00, and collect $10.00: net invoice **$33.00**, cost **$12.25**, receivable **$23.00**. Return one unit: credit $11.00 and restore $4.08 of inventory. Collect the remaining $12.00. Write off 0.5 kg yarn at a carrying cost of $2.33.

The independent final assertions are **$77.00 inventory**, **$22.00 net sales**, **$8.17 net COGS** and **$13.83 gross profit**. All were checked against actual command output and the dashboard/report services. Additional tests cover multi-product discounts, partial rounding remainders, supplier credits and deferred refunds.

## Failure and recovery checks

- Repeated submission IDs, duplicate normalized SKUs/categories, invalid dates, negative/zero quantities, mismatched dimensions, missing relationships, invalid prices, shortages and invalid payments are rejected.
- A failed batch/multi-line sale leaves the original stock snapshot unchanged. IndexedDB unique-index violations roll back other stores in the same transaction.
- A stale revision cannot overwrite another tab's committed state. Simultaneous owner creation admits exactly one owner.
- Backup tests cover empty/owned installations, replacement, safety-copy contents, preserved credentials, merge idempotency, compatible alias remapping, differing currencies, duplicate references, conflicting IDs/SKUs and competing stock histories.
- Both checksum corruption and internally inconsistent data with a recomputed checksum are rejected. Quantities, line relationships and cost histories are replayed independently.
- The browser capacity test uses Chromium's quota override to report insufficient space, then verifies preflight rejection and unchanged business data. A **separate injected QuotaExceededError during the actual IndexedDB replacement transaction** verifies rollback after clears and partial writes. This is not a claim that a physical disk was filled.
- The replacement safety-download callback can fail before commit without changing any records. Schema migration retains prior records and revision metadata.

## Reproduce

```sh
npm ci
npm test
npm run build
npx playwright install chromium
npm run test:browser
```

`SERVIXA_QA_OUTPUT=/path/to/result.json npm run test:browser` also writes machine-readable timings. The browser suite serves only a temporary copy of the static build, so its update test cannot change the release assets. Publisher tests place their temporary private keys outside the app folder and delete them afterward.

## Verification scope

Automated checks do not establish that software is bug-free, legally compliant in every jurisdiction or tamper-proof. Native Safari/iOS installation, physical printers, real power loss and every browser/OS combination were not independently exercised. The capacity and interruption tests are controlled failure simulations. Test an exported backup on a second installation and perform an acceptance run using the actual organization's units, pricing and returns policy before rollout.

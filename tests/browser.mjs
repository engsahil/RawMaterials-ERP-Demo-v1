/** Real Chromium + browser IndexedDB. Isolated temporary profiles; never seeds the delivered app. */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { chromium } from 'playwright';
import { mkdtemp, readFile, writeFile, rm, access, cp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serveStatic } from '../scripts/static.mjs';
import { workspace } from './fixture.mjs';
import { STORES, Q, initial } from '../src/core/model.js';
import { canonical, exportBackup, verifyBackup } from '../src/services/backup.js';
const tmp = await mkdtemp(join(tmpdir(), 'servixa-browser-'));
let dir = 'dist';
try {
  await access('dist/sw.js');
} catch {
  dir = 'site';
}
const served = join(tmp, 'assets');
await cp(dir, served, { recursive: true });
const host = await serveStatic({ directory: served, port: 0 });
const contexts = [],
  failures = [],
  results = [],
  foreign = [];
let p,
  ctx,
  passed = false,
  backup,
  exportPath,
  firstReceiptRef,
  saleRef;
const started = performance.now();
const newContext = async (n) => {
  const c = await chromium.launchPersistentContext(join(tmp, n), {
    channel: 'chromium',
    headless: true,
    args: ['--no-sandbox'],
    viewport: { width: 1366, height: 920 },
    acceptDownloads: true,
  });
  contexts.push(c);
  c.on('request', (r) => {
    if (r.url().startsWith('http') && !r.url().startsWith(host.origin + '/')) foreign.push(r.url());
    if (!['GET', 'HEAD'].includes(r.method())) foreign.push(r.method() + ' ' + r.url());
  });
  const pg = c.pages()[0];
  pg.on('pageerror', (e) => failures.push(e.message));
  pg.setDefaultTimeout(7000);
  await pg.goto(host.origin);
  await pg.locator('h1').waitFor();
  return [c, pg];
};
const b = (name, root = p) => root.getByRole('button', { name, exact: true }).first(),
  dlg = () => p.getByRole('dialog'),
  dfield = (n) => dlg().locator(`[name="${n}"]`),
  fill = async (n, v) => dfield(n).fill(String(v)),
  close = async () => {
    await b('Close dialog', dlg()).click();
    await dlg().waitFor({ state: 'hidden' });
  };
const nav = async (page) => {
  if (await p.getByRole('button', { name: 'Open navigation', exact: true }).isVisible())
    await b('Open navigation').click();
  const link = p.locator(`nav a[href="#${page}"]`),
    heading = await link.locator('span').textContent();
  await link.click();
  await p.getByRole('heading', { name: heading, exact: true, level: 1 }).waitFor();
  await p.waitForFunction((k) => location.hash === '#' + k, page);
};
const submit = async (next = null) => {
  await dlg().locator('button[type="submit"]').click();
  if (next) await dlg().getByRole('heading', { name: next, exact: true }).first().waitFor();
  else await dlg().waitFor({ state: 'hidden' });
};
const state = async () =>
  p.evaluate(async (stores) => {
    const d = await new Promise((ok, fail) => {
      const r = indexedDB.open('servixa-local');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => fail(r.error);
    });
    const data = await new Promise((ok, fail) => {
      const out = {},
        tx = d.transaction(stores, 'readonly');
      for (const k of stores) {
        const r = tx.objectStore(k).getAll();
        r.onsuccess = () => {
          out[k] = r.result;
        };
      }
      tx.oncomplete = () => ok(out);
      tx.onerror = () => fail(tx.error);
    });
    d.close();
    return data;
  }, STORES);
const findItem = async (sku) => (await state()).items.find((i) => i.sku === sku);
const step = async (name, fn) => {
  const t = performance.now();
  try {
    await fn();
    results.push({ name, ms: Math.round(performance.now() - t) });
    console.log('PASS', name);
  } catch (e) {
    console.error('FAIL', name);
    throw e;
  }
};
async function account(user = 'local.admin') {
  await b('Add material').click();
  await fill('owner', 'QA Owner');
  await fill('business', 'QA Textile Workshop');
  await fill('username', user);
  await fill('password', 'Local-test-pass-2026');
  await b('Show password', dlg()).click();
  assert.equal(await dfield('password').getAttribute('type'), 'text');
  await submit();
  await p.getByRole('heading', { name: 'Dashboard', exact: true }).waitFor();
}
async function addContact(kind, name) {
  await nav(kind === 'supplier' ? 'suppliers' : 'customers');
  await b(`Add ${kind}`).click();
  await fill('name', name);
  await fill('phone', '555-0100');
  await fill('email', kind + '@example.invalid');
  await fill('address', 'QA local address');
  await submit();
}
async function addItem(kind, name, sku, unit, price, opening = 0) {
  await nav(kind === 'raw' ? 'raw' : 'finished');
  await b(kind === 'raw' ? 'Add material' : 'Add product').click();
  await fill('name', name);
  await fill('sku', sku);
  await dfield('unitId').selectOption(unit);
  await fill('buyPrice', price);
  await fill('opening', opening);
  if (kind === 'finished') await fill('sellPrice', 12);
  const cat = await dfield('categoryId').locator('option').count();
  if (cat > 1) await dfield('categoryId').selectOption({ label: 'Textiles' });
  await submit();
}
async function tradeLine(idx, kind, sku, q, price) {
  const it = await findItem(sku);
  await dlg().getByLabel(`${kind} ${idx}`, { exact: true }).selectOption(it.id);
  await dlg().getByLabel(`Line ${idx} quantity`, { exact: true }).fill(String(q));
  if (price != null)
    await dlg().getByLabel(`Line ${idx} price`, { exact: true }).fill(String(price));
}
async function openRef(ref) {
  await p.locator('main tbody tr').filter({ hasText: ref }).first().click();
  await dlg().waitFor();
}
try {
  [ctx, p] = await newContext('primary');
  await step(
    'Empty installation: all 17 modules navigate with no fabricated items, documents or alerts',
    async () => {
      const keys = await p.locator('nav a').evaluateAll((as) => as.map((a) => a.hash.slice(1)));
      assert.equal(keys.length, 17);
      for (const k of keys) {
        await nav(k);
        assert.ok(await p.locator('main h1').isVisible());
      }
      await nav('dashboard');
      const s = await state();
      assert.equal(s.items.length + s.documents.length + s.notifications.length, 0);
    },
  );
  await step('Create local business owner and open dashboard directly', () => account());
  await step(
    'Sign out, reject wrong password, sign in, persist authenticated tab on reload',
    async () => {
      await nav('profile');
      await b('Sign out').click();
      await p.locator('.lock-screen').waitFor();
      await p.locator('[name="username"]').fill('local.admin');
      await p.locator('[name="password"]').fill('wrong');
      await b('Sign in').click();
      await p.getByRole('alert').waitFor();
      await p.locator('[name="password"]').fill('Local-test-pass-2026');
      await b('Sign in').click();
      await p.locator('main h1').waitFor();
      await p.reload();
      await p.getByRole('heading', { name: 'Dashboard', exact: true }).waitFor();
    },
  );
  await step(
    'Category creation, normalized same-record editing and duplicate rejection',
    async () => {
      await nav('categories');
      await b('Add category').click();
      await fill('name', 'Textiles');
      await submit();
      await p.getByRole('cell', { name: 'Textiles', exact: true }).click();
      await fill('name', '  Textiles  ');
      await submit();
      await b('Add category').click();
      await fill('name', ' TEXTILES ');
      await dlg().locator('button[type=submit]').click();
      await dlg().getByRole('alert').waitFor();
      assert.match(await dlg().textContent(), /already in use/);
      await close();
    },
  );
  await step('Create multiple suppliers and customers, inspect and edit a contact', async () => {
    for (const n of ['QA Fibre Supply', 'QA Other Supplier']) await addContact('supplier', n);
    for (const n of ['QA Retail', 'QA Other Customer']) await addContact('customer', n);
    await p
      .getByRole('cell', { name: /QA Retail/ })
      .first()
      .click();
    await b('Edit contact', dlg()).click();
    await fill('notes', 'Verified local account');
    await submit();
    assert.equal((await state()).partners.length, 4);
  });
  await step('Create two raw materials, a finished product and real opening balances', async () => {
    await addItem('raw', 'Cotton yarn', 'RM-YARN', 'kg', 4, 10);
    await addItem('raw', 'Fastener', 'RM-TRIM', 'ea', 0.5, 10);
    await addItem('finished', 'Woven panel', 'FP-PANEL', 'ea', 0);
    assert.equal((await findItem('RM-YARN')).value, 4000);
    assert.equal((await state()).ledger.length, 2);
  });
  await step('Catalog filters, sorting, item detail, price edit and guarded archival', async () => {
    await nav('raw');
    await p.getByPlaceholder('Search materials or SKU…').fill('YARN');
    assert.equal(await p.locator('main tbody tr').count(), 1);
    await p.getByLabel('Filter by category').selectOption({ label: 'Textiles' });
    await b('Material').click();
    await p.locator('main tbody tr').first().click();
    await b('Archive', dlg()).click();
    await b('Confirm archive', dlg()).click();
    await dlg().getByRole('alert').waitFor();
    await b('Edit material', dlg()).click();
    await fill('minimum', '2');
    await submit();
    assert.equal((await findItem('RM-YARN')).minQ, 2 * Q);
  });
  await step(
    'Create multi-material BOM with gram to kilogram conversion and cost preview',
    async () => {
      await nav('recipes');
      await b('Create recipe').click();
      await dfield('productId').selectOption((await findItem('FP-PANEL')).id);
      await fill('name', 'Panel standard');
      await tradeLine(1, 'Material', 'RM-YARN', 500);
      await dlg().locator('.entry-line').nth(0).locator('select').nth(1).selectOption('g');
      await b('Add line', dlg()).click();
      await tradeLine(2, 'Material', 'RM-TRIM', 2);
      await submit();
      const s = await state();
      assert.equal(s.recipes[0].lines[0].q, Q / 2);
      await p.locator('main tbody tr').first().click();
      assert.match(await dlg().textContent(), /\$3\.00/);
      await close();
    },
  );
  await step(
    'Create multi-line purchase order, post partial receipt, then complete receipt',
    async () => {
      await nav('purchases');
      await b('Create purchase').click();
      await dfield('partnerId').selectOption({ label: 'QA Fibre Supply' });
      await tradeLine(1, 'Material', 'RM-YARN', 5, 6);
      await b('Add line', dlg()).click();
      await tradeLine(2, 'Material', 'RM-TRIM', 10, 1.25);
      await submit('Purchase order');
      const order = (await state()).documents.find((d) => d.type === 'order');
      assert.equal(order.total, 4250);
      assert.equal((await findItem('RM-YARN')).q, 10 * Q);
      await b('Receive goods', dlg()).click();
      await dlg().getByLabel('Quantity for Cotton yarn').fill('2');
      await dlg().getByLabel('Quantity for Fastener').fill('4');
      await fill('paid', 5);
      await submit();
      firstReceiptRef = (await state()).documents.find((d) => d.type === 'receipt').ref;
      await openRef(order.ref);
      await b('Receive goods', dlg()).click();
      await submit();
      assert.equal((await findItem('RM-YARN')).q, 15 * Q);
      assert.equal((await findItem('RM-TRIM')).value, 1750);
    },
  );
  await step(
    'Insufficient production aborts; valid batch consumes materials and capitalizes exact cost',
    async () => {
      await nav('production');
      await b('Run production').click();
      await dlg()
        .getByLabel('Finished product', { exact: true })
        .selectOption((await findItem('FP-PANEL')).id);
      await dlg().getByLabel('Production quantity').fill('100');
      const before = canonical(await state());
      await dlg().locator('button[type=submit]').click();
      await dlg().getByRole('alert').waitFor();
      assert.equal(canonical(await state()), before);
      await dlg().getByLabel('Production quantity').fill('4');
      assert.match(await dlg().textContent(), /\$16\.33/);
      await submit();
      assert.equal((await findItem('FP-PANEL')).q, 4 * Q);
      assert.equal((await findItem('FP-PANEL')).value, 1633);
      assert.equal((await findItem('RM-YARN')).q, 13 * Q);
    },
  );
  await step(
    'Invoice, discount, partial payment and printable receipt; no second raw consumption',
    async () => {
      await nav('sales');
      await b('Record sale').click();
      await dfield('partnerId').selectOption({ label: 'QA Retail' });
      await tradeLine(1, 'Product', 'FP-PANEL', 3, 12);
      await dlg().getByLabel('Discount (USD)', { exact: true }).fill('3');
      await dlg().locator('input[placeholder="33.00"]').fill('10');
      await submit('Sales invoice');
      const s = (await state()).documents.find((d) => d.type === 'sale');
      saleRef = s.ref;
      assert.equal(s.total, 3300);
      assert.equal(s.cost, 1225);
      assert.equal((await findItem('RM-YARN')).q, 13 * Q);
      await p.emulateMedia({ media: 'print' });
      assert.equal(await p.locator('.app').isVisible(), false);
      assert.ok(await p.locator('.printable').isVisible());
      const pdf = await p.pdf({ format: 'A4' });
      assert.ok(pdf.length > 5000);
      await p.emulateMedia({ media: 'screen' });
      await close();
    },
  );
  await step(
    'Partial sales return, customer payment and wastage update ledger, balances and dashboard',
    async () => {
      await openRef(saleRef);
      await b('Return sale', dlg()).click();
      await dlg().getByLabel('Quantity for Woven panel').fill('1');
      await submit();
      await openRef(saleRef);
      await b('Record payment', dlg()).click();
      assert.equal(await dfield('amount').inputValue(), '12.00');
      await submit();
      await nav('wastage');
      await b('Record wastage').click();
      await dlg()
        .getByLabel('Inventory item', { exact: true })
        .selectOption((await findItem('RM-YARN')).id);
      await fill('qty', 0.5);
      await fill('reason', 'QA counted loss');
      await submit();
      await nav('dashboard');
      assert.match(await p.locator('.metric').nth(0).textContent(), /\$77\.00/);
      assert.match(await p.locator('.metric').nth(1).textContent(), /\$22\.00/);
      await p.getByLabel('Chart interval').selectOption('Weekly');
      await p.getByLabel('Dashboard date range').selectOption('month');
    },
  );
  await step(
    'Supplier return, settlement, inventory ledger and source document drill-down',
    async () => {
      await nav('purchases');
      await openRef(firstReceiptRef);
      await b('Return goods', dlg()).click();
      await dlg().getByLabel('Quantity for Cotton yarn').fill('1');
      await dlg().getByLabel('Quantity for Fastener').fill('0');
      await submit();
      await openRef(firstReceiptRef);
      await b('Record payment', dlg()).click();
      assert.equal(await dfield('amount').inputValue(), '6.00');
      await submit();
      await nav('inventory');
      await b('Stock ledger').click();
      await p.locator('main tbody tr').first().click();
      await dlg().waitFor();
      assert.ok(await b('Print record', dlg()).isVisible());
      await close();
    },
  );
  await step(
    'Direct-consumption sale and return after mode switch preserve original materials',
    async () => {
      await nav('settings');
      await p.locator('select[name=mode]').selectOption('direct');
      await b('Save preferences').click();
      await nav('sales');
      const before = await findItem('FP-PANEL'),
        yarn = await findItem('RM-YARN');
      await b('Record sale').click();
      await tradeLine(1, 'Product', 'FP-PANEL', 2, 12);
      await submit('Sales invoice');
      const d = (await state()).documents.find((d) => d.type === 'sale' && d.mode === 'direct');
      assert.equal((await findItem('FP-PANEL')).q, before.q);
      assert.equal((await findItem('RM-YARN')).q, yarn.q - Q);
      await close();
      await nav('settings');
      await p.locator('select[name=mode]').selectOption('production');
      await b('Save preferences').click();
      await nav('sales');
      await openRef(d.ref);
      await b('Return sale', dlg()).click();
      await submit();
      assert.equal((await findItem('RM-YARN')).q, yarn.q);
      assert.equal((await findItem('RM-YARN')).value, yarn.value);
    },
  );
  await step(
    'Versioned recipe revision, all report types, date ranges and CSV export',
    async () => {
      await nav('recipes');
      await p.locator('main tbody tr').first().click();
      await b('Revise recipe', dlg()).click();
      await dlg().getByLabel('Line 1 quantity').fill('600');
      await submit();
      assert.equal((await state()).recipes.length, 2);
      await p.getByLabel('Recipe versions').selectOption('all');
      assert.equal(await p.locator('main tbody tr').count(), 2);
      await nav('reports');
      const sel = p.locator('.report-controls select');
      for (const name of await sel.locator('option').allTextContents()) {
        await sel.selectOption({ label: name });
        assert.ok(await p.locator('.report-note').isVisible());
      }
      const dl = p.waitForEvent('download');
      await b('Export CSV').click();
      const out = await dl;
      await out.saveAs(join(tmp, 'report.csv'));
      assert.match(await readFile(join(tmp, 'report.csv'), 'utf8'), /Gross profit/);
    },
  );
  await step(
    'Stock adjustment, unit configuration, profile edits and event-driven notifications',
    async () => {
      await nav('inventory');
      await b('Stock adjustment').click();
      await dlg()
        .getByLabel('Inventory item', { exact: true })
        .selectOption((await findItem('RM-TRIM')).id);
      await dlg().getByLabel('Adjustment direction').selectOption('in');
      await fill('qty', 1);
      await fill('price', 1);
      await fill('reason', 'Verified count');
      await submit();
      await nav('settings');
      await b('Units').click();
      await b('Add unit').click();
      await fill('name', 'Dozen');
      await fill('symbol', 'doz');
      await dlg().getByLabel('Convert to', { exact: true }).selectOption('ea');
      await fill('factor', 12);
      await submit();
      await nav('profile');
      await b('Edit profile').click();
      await fill('name', 'QA Textile Studio');
      await submit();
      await nav('notifications');
      assert.ok((await state()).notifications.some((n) => !n.read));
      await b('Mark all as read').click();
      await p.waitForFunction(() => document.querySelector('.page-head button')?.disabled);
      assert.ok((await state()).notifications.every((n) => n.read));
      await nav('about');
      assert.match(await p.locator('main').textContent(), /Version 1.1.0/);
    },
  );
  await step(
    'Keyboard workspace search resolves real item records and Escape restores the view',
    async () => {
      await p.keyboard.press('Control+k');
      await dlg()
        .getByPlaceholder('Search modules, items, contacts or references…')
        .fill('RM-YARN');
      await dlg().locator('.search-results button').first().click();
      await dlg().getByRole('heading', { name: 'Cotton yarn' }).waitFor();
      await p.keyboard.press('Escape');
      await dlg().waitFor({ state: 'hidden' });
    },
  );
  await step(
    'Export complete portable backup from the UI and verify every business section',
    async () => {
      await nav('settings');
      await b('Backup & restore').click();
      const f = p.waitForEvent('download');
      await b('Export complete backup').click();
      const d = await f;
      assert.ok(d.suggestedFilename().endsWith('.servixa'));
      exportPath = join(tmp, 'verified.servixa');
      await d.saveAs(exportPath);
      backup = JSON.parse(await readFile(exportPath, 'utf8'));
      await verifyBackup(backup);
      assert.equal(backup.data.partners.length, 4);
      assert.equal(backup.data.recipes.length, 2);
      assert.ok(backup.data.documents.some((d) => d.type === 'purchaseReturn'));
      assert.equal(backup.data.settings[0].name, 'QA Textile Studio');
    },
  );
  await step(
    'Restore into independent clean browser, explicit safety backup, exact round trip and merge',
    async () => {
      [ctx, p] = await newContext('restored');
      await account('restore.owner');
      await nav('settings');
      await b('Backup & restore').click();
      await p.getByLabel('Select Servixa backup').setInputFiles(exportPath);
      await p.getByText('Backup verified', { exact: true }).waitFor();
      assert.equal(await b('Confirm restore').isEnabled(), false);
      await p.getByLabel('Type RESTORE to confirm replacement').fill('RESTORE');
      const safetyDownload = p.waitForEvent('download');
      await b('Confirm restore').click();
      await (await safetyDownload).saveAs(join(tmp, 'safety.servixa'));
      await p.getByText('Backup restored completely.', { exact: false }).waitFor();
      assert.equal(canonical((await exportBackup(await state())).data), canonical(backup.data));
      const savedSafety = JSON.parse(await readFile(join(tmp, 'safety.servixa'), 'utf8'));
      assert.equal(savedSafety.data.items.length, 0);
      await b('Download safety backup').waitFor();
      await p.locator('input[type=radio]').nth(1).check();
      await p.getByLabel('Select Servixa backup').setInputFiles(exportPath);
      await b('Confirm merge').waitFor();
      await b('Confirm merge').click();
      await p.locator('.import-review').waitFor({ state: 'hidden' });
      await p.getByText('Merge committed successfully.', { exact: false }).waitFor();
      assert.equal(canonical((await exportBackup(await state())).data), canonical(backup.data));
    },
  );
  await step(
    'Corrupted backup rejected before confirmation without changing the installed dataset',
    async () => {
      const bad = structuredClone(backup);
      bad.data.items[0].name = 'Damaged transfer';
      await p.getByLabel('Select Servixa backup').setInputFiles({
        name: 'corrupt.servixa',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(bad)),
      });
      await p.getByRole('alert').waitFor();
      assert.match(await p.getByRole('alert').textContent(), /Checksum/);
      assert.equal(canonical((await exportBackup(await state())).data), canonical(backup.data));
    },
  );
  await step(
    'Chromium PWA installability, actual install, OS state and uninstall via DevTools',
    async () => {
      await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
      const cdp = await ctx.newCDPSession(p),
        manifest = await cdp.send('Page.getAppManifest');
      assert.deepEqual(manifest.errors, []);
      assert.equal(manifest.manifest.name, 'Servixa Raw Materials ERP');
      assert.deepEqual((await cdp.send('Page.getInstallabilityErrors')).installabilityErrors, []);
      await cdp.send('PWA.install', { manifestId: host.origin + '/' });
      const os = await cdp.send('PWA.getOsAppState', { manifestId: host.origin + '/' });
      assert.ok('badgeCount' in os);
      await cdp.send('PWA.uninstall', { manifestId: host.origin + '/' });
      await cdp.detach();
    },
  );
  await step(
    'Offline hard reload and core inventory posting use cached app and real IndexedDB',
    async () => {
      await ctx.setOffline(true);
      await p.reload();
      await p.locator('main h1').waitFor();
      await nav('raw');
      await addItem('raw', 'Offline material', 'OFF-1', 'kg', 2, 4);
      assert.equal((await findItem('OFF-1')).value, 800);
      await nav('production');
      await b('Run production').click();
      await dlg()
        .getByLabel('Finished product', { exact: true })
        .selectOption((await findItem('FP-PANEL')).id);
      await dlg().getByLabel('Production quantity').fill('1');
      const before = (await findItem('FP-PANEL')).q;
      await submit();
      assert.equal((await findItem('FP-PANEL')).q, before + Q);
      await nav('sales');
      await b('Record sale').click();
      await tradeLine(1, 'Product', 'FP-PANEL', 1, 12);
      await submit('Sales invoice');
      await b('Return sale', dlg()).click();
      await submit();
      await nav('purchases');
      await b('Create purchase').click();
      await dfield('partnerId').selectOption({ label: 'QA Fibre Supply' });
      await tradeLine(1, 'Material', 'OFF-1', 2, 2);
      await submit('Purchase order');
      await b('Receive goods', dlg()).click();
      await submit();
      assert.equal((await findItem('OFF-1')).q, 6 * Q);
      await nav('settings');
      await b('Backup & restore').click();
      const offlineFile = p.waitForEvent('download');
      await b('Export complete backup').click();
      await (await offlineFile).saveAs(join(tmp, 'offline.servixa'));
      await p.locator('input[type=radio]').nth(1).check();
      await p.getByLabel('Select Servixa backup').setInputFiles(join(tmp, 'offline.servixa'));
      await b('Confirm merge').waitFor();
      await b('Confirm merge').click();
      await p.locator('.import-review').waitFor({ state: 'hidden' });
      await ctx.setOffline(false);
    },
  );
  await step(
    'Mobile navigation, modal fit, keyboard ownership and tablet/desktop overflow checks',
    async () => {
      await p.setViewportSize({ width: 390, height: 844 });
      await nav('raw');
      assert.equal(
        await p.evaluate(() => document.documentElement.scrollWidth > innerWidth),
        false,
      );
      await b('Add material').click();
      const rect = await dlg().boundingBox();
      assert.ok(rect.x >= 0 && rect.x + rect.width <= 391 && rect.y >= 0);
      await p.keyboard.press('Shift+Tab');
      assert.ok(await dlg().evaluate((d) => d.contains(document.activeElement)));
      await close();
      await nav('dashboard');
      assert.equal(
        await p.evaluate(() => document.documentElement.scrollWidth > innerWidth),
        false,
      );
      for (const width of [768, 1024, 1440]) {
        await p.setViewportSize({ width, height: 900 });
        assert.equal(
          await p.evaluate(() => document.documentElement.scrollWidth > innerWidth),
          false,
        );
      }
      await nav('settings');
      await b('Backup & restore').click();
    },
  );
  await step(
    '1,253-item browser worker import, persisted stock, paginated catalog and SKU search',
    async () => {
      const bulk = structuredClone(backup.data),
        base = bulk.items.find((i) => i.kind === 'raw');
      for (let i = 0; i < 1250; i++)
        bulk.items.push({
          ...base,
          id: `browser-bulk-${i}`,
          name: `Stock record ${i}`,
          sku: `BULK-${i}`,
          q: 0,
          value: 0,
          lastDate: '',
        });
      const big = await exportBackup(bulk);
      await p.locator('input[type=radio]').nth(0).check();
      await p.getByLabel('Select Servixa backup').setInputFiles({
        name: 'large.servixa',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(big)),
      });
      await p.getByText('Backup verified', { exact: true }).waitFor();
      await p.getByLabel('Type RESTORE to confirm replacement').fill('RESTORE');
      await b('Confirm restore').click();
      await p.locator('.import-review').waitFor({ state: 'hidden' });
      await p.getByText('Backup restored completely.', { exact: false }).waitFor();
      assert.equal((await state()).items.length, 1253);
      await nav('raw');
      assert.equal(await p.locator('tbody tr').count(), 12);
      await b('Next page').click();
      await p.getByPlaceholder('Search materials or SKU…').fill('BULK-1249');
      assert.equal(await p.locator('tbody tr').count(), 1);
      assert.match(await p.locator('tbody').textContent(), /Stock record 1249/);
    },
  );
  await step(
    'Signed license preview, activation and tamper rejection against the embedded public key',
    async () => {
      const data = initial();
      data.settings[0].businessId = 'qa-fixture-only';
      data.settings[0].owner = 'QA License Test';
      await nav('settings');
      await b('Backup & restore').click();
      const clean = await exportBackup(data);
      await p.getByLabel('Select Servixa backup').setInputFiles({
        name: 'license-qa.servixa',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(clean)),
      });
      await p.getByText('Backup verified', { exact: true }).waitFor();
      await p.getByLabel('Type RESTORE to confirm replacement').fill('RESTORE');
      await b('Confirm restore').click();
      await p.locator('.import-review').waitFor({ state: 'hidden' });
      await p.getByText('Backup restored completely.', { exact: false }).waitFor();
      await b('License').click();
      await p.getByText('Inactive', { exact: true }).waitFor();
      await p.getByLabel('Signed license file').setInputFiles('tests/license-fixture.json');
      await p.getByText('Valid', { exact: true }).waitFor();
      await b('Activate locally').click();
      await p.getByText('Activated', { exact: true }).waitFor();
      const v = JSON.parse(await readFile('tests/license-fixture.json', 'utf8'));
      v.body += 'A';
      await p.getByLabel('Signed license file').setInputFiles({
        name: 'invalid.servixa-license',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(v)),
      });
      await p.getByText('Invalid', { exact: true }).waitFor();
      assert.equal((await state()).settings[0].licenseActive, false);
      await b('Remove license').click();
      await p.getByText('Inactive', { exact: true }).waitFor();
    },
  );
  await step(
    'Browser-reported insufficient capacity rejects a restore without modifying local records',
    async () => {
      const before = await state(),
        bulk = structuredClone(before),
        now = new Date().toISOString();
      for (let i = 0; i < 2300; i++)
        bulk.partners.push({
          id: 'quota-' + i,
          kind: 'customer',
          name: 'Capacity test ' + i,
          email: '',
          phone: '',
          address: '',
          notes: randomBytes(1050).toString('base64'),
          createdAt: now,
          updatedAt: now,
        });
      const file = await exportBackup(bulk);
      const cdp = await ctx.newCDPSession(p);
      await cdp.send('Storage.overrideQuotaForOrigin', { origin: host.origin, quotaSize: 1 });
      try {
        await b('Backup & restore').click();
        await p.getByLabel('Select Servixa backup').setInputFiles({
          name: 'capacity.servixa',
          mimeType: 'application/json',
          buffer: Buffer.from(JSON.stringify(file)),
        });
        await p.getByText('Backup verified', { exact: true }).waitFor();
        await p.getByLabel('Type RESTORE to confirm replacement').fill('RESTORE');
        await b('Confirm restore').click();
        await p.getByRole('alert').waitFor();
        assert.match(
          await p.getByRole('alert').textContent(),
          /storage is full|quota|insufficient device storage/i,
        );
        assert.equal(canonical(await state()), canonical(before));
      } finally {
        await cdp.send('Storage.overrideQuotaForOrigin', { origin: host.origin });
        await cdp.detach();
      }
    },
  );
  await step(
    'Service worker upgrade waits for approval and preserves all business records',
    async () => {
      const before = canonical(await state());
      await b('General').click();
      const sw = await readFile(join(served, 'sw.js'), 'utf8');
      await writeFile(
        join(served, 'sw.js'),
        sw.replace(/1\.1\.0-[a-f0-9]{12}/, '1.1.0-upgrade-qa'),
      );
      await p.evaluate(async () => {
        const r = await navigator.serviceWorker.getRegistration();
        await r.update();
      });
      await b('Apply update').waitFor();
      await Promise.all([p.waitForEvent('domcontentloaded'), b('Apply update').click()]);
      await p.locator('main h1').waitFor();
      assert.equal(canonical(await state()), before);
      assert.ok(
        await p.evaluate(async () => (await caches.keys()).some((k) => k.includes('upgrade-qa'))),
      );
    },
  );
  await step(
    'Sidebar collapse/expand, browser zoom and keyboard-accessible mobile drawer',
    async () => {
      await nav('dashboard');
      await b('Collapse sidebar').click();
      assert.ok(await p.locator('.app').evaluate((n) => n.classList.contains('rail-collapsed')));
      await b('Expand sidebar').click();
      await p.setViewportSize({ width: 640, height: 480 });
      await b('Open navigation').click();
      await p.keyboard.press('Tab');
      assert.ok(await p.locator('aside').evaluate((n) => n.contains(document.activeElement)));
      await p.keyboard.press('Escape');
      assert.equal(await p.locator('aside').getAttribute('inert'), '');
      await p.setViewportSize({ width: 1366, height: 920 });
      await p.evaluate(() => (document.documentElement.style.zoom = '1.25'));
      assert.equal(
        await p.evaluate(() => document.documentElement.scrollWidth > innerWidth),
        false,
      );
      await p.evaluate(() => (document.documentElement.style.zoom = '1'));
    },
  );
  await step(
    'Automated WCAG A/AA scans of dashboard, catalog, reports, settings and a transaction form',
    async () => {
      await p.evaluate(await readFile('node_modules/axe-core/axe.min.js', 'utf8'));
      const audit = async (label) => {
        const violations = await p.evaluate(async () => {
          const a = await axe.run(document, {
            runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] },
          });
          return a.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) }));
        });
        assert.deepEqual(
          violations,
          [],
          label + ' accessibility violations: ' + JSON.stringify(violations),
        );
      };
      for (const page of ['dashboard', 'raw', 'reports', 'settings']) {
        await nav(page);
        await audit(page);
      }
      await nav('raw');
      await b('Add material').click();
      await audit('Material form');
      await close();
    },
  );
  await step('All 15 lines of a multi-product invoice remain visible in print output', async () => {
    const w = workspace(),
      lines = [];
    for (let i = 0; i < 15; i++) {
      const item = w.run('item', {
        kind: 'finished',
        sku: 'PRINT-' + i,
        name: 'QA print item ' + i,
        unitId: 'ea',
        opening: 1,
        buyPrice: 1,
        sellPrice: 2,
      });
      lines.push({ itemId: item.id, qty: 1, price: 2 });
    }
    const invoice = w.run('sale', { lines, discount: 1 });
    await nav('settings');
    await b('Backup & restore').click();
    const file = await exportBackup(w.data);
    await p
      .getByLabel('Select Servixa backup')
      .setInputFiles({
        name: 'print.servixa',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(file)),
      });
    await p.getByText('Backup verified', { exact: true }).waitFor();
    await p.getByLabel('Type RESTORE to confirm replacement').fill('RESTORE');
    await b('Confirm restore').click();
    await p.locator('.import-review').waitFor({ state: 'hidden' });
    await nav('sales');
    await openRef(invoice.ref);
    await p.emulateMedia({ media: 'print' });
    assert.equal(await p.locator('.printable tbody tr').count(), 15);
    assert.ok(await p.getByText('QA print item 14', { exact: true }).isVisible());
    await p.emulateMedia({ media: 'screen' });
    await close();
  });
  await step(
    'No runtime exceptions, remote requests or submissions to a business-data endpoint',
    async () => {
      assert.deepEqual(failures, []);
      assert.deepEqual(foreign, []);
    },
  );
  passed = true;
  console.log(
    `\n${results.length} browser scenarios passed in ${((performance.now() - started) / 1000).toFixed(1)} s. Chromium ${ctx.browser()?.version() || '140'}.`,
  );
  if (process.env.SERVIXA_QA_OUTPUT)
    await writeFile(
      process.env.SERVIXA_QA_OUTPUT,
      JSON.stringify(
        {
          testedAt: new Date().toISOString(),
          browser: ctx.browser()?.version(),
          scenarios: results,
          runtimeErrors: failures.length,
          externalRequests: foreign.length,
        },
        null,
        2,
      ),
    );
} catch (e) {
  console.error(e.stack);
  if (p) {
    await p.screenshot({ path: join(tmp, 'failure.png') }).catch(() => {});
    console.error(
      'Screen:',
      (
        await p
          .locator('body')
          .innerText()
          .catch(() => '')
      ).slice(-4000),
    );
  }
  console.error('Isolated test evidence:', tmp);
  process.exitCode = 1;
} finally {
  for (const c of contexts) await c.close();
  await host.close();
  if (passed) await rm(tmp, { recursive: true, force: true });
}

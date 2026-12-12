import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { openDatabase, commit, allWrites, snapshot, readRecord } from '../src/db/index.js';
import { initial, STORES, get, id } from '../src/core/model.js';
import { signup, login, logout, authenticated, changeCredentials } from '../src/services/auth.js';
import {
  exportBackup,
  verifyBackup,
  prepareImport,
  mergeData,
  validateData,
  canonical,
} from '../src/services/backup.js';
import { restorePrepared } from '../src/services/restore.js';
import { licenseStatus } from '../src/services/license.js';
import { fixture, flow, workspace } from './fixture.mjs';
const db = () => openDatabase('qa-' + id()),
  orderless = (s) =>
    Object.fromEntries(STORES.map((k) => [k, [...s[k]].sort((a, b) => a.id.localeCompare(b.id))]));
const same = (a, b) => assert.deepEqual(orderless(a), orderless(b));
test('local signup, duplicate prevention, salted password verifier, sign-in, credential change and revoke', async () => {
  const d = await db(),
    p = {
      owner: 'QA Owner',
      business: 'QA Business',
      username: '  Local.Admin  ',
      password: 'test-only-local-pass',
    };
  const token = await signup(d, p);
  let a = await readRecord(d, 'accounts', 'admin');
  assert.equal(a.username, 'local.admin');
  assert.equal(a.salt.length, 24);
  assert.notEqual(a.verifier, p.password);
  assert.equal(await authenticated(a, token), true);
  assert.equal(await authenticated(a, 'wrong'), false);
  await assert.rejects(signup(d, p), /already has an owner/);
  await assert.rejects(login(d, { username: p.username, password: 'wrong' }), /incorrect/);
  const loginToken = await login(d, p);
  a = await readRecord(d, 'accounts', 'admin');
  assert.equal(await authenticated(a, token), false);
  await assert.rejects(
    changeCredentials(d, { current: 'wrong', password: 'new-password' }, loginToken),
    /incorrect/,
  );
  await changeCredentials(
    d,
    { current: p.password, username: 'changed.admin', password: 'new-local-password' },
    loginToken,
  );
  await assert.rejects(login(d, p), /incorrect/);
  const next = await login(d, { username: 'CHANGED.ADMIN', password: 'new-local-password' });
  assert.ok(await authenticated(await readRecord(d, 'accounts', 'admin'), next));
  await logout(d);
  assert.ok(!(await authenticated(await readRecord(d, 'accounts', 'admin'), next)));
  const snap = await snapshot(d);
  assert.equal(snap.data.settings[0].name, 'QA Business');
  const json = JSON.stringify(await exportBackup(snap.data));
  for (const secret of [p.password, a.verifier, a.salt, token]) assert.ok(!json.includes(secret));
  d.close();
});
test('simultaneous account creation produces exactly one account and no overwritten workspace', async () => {
  const d = await db();
  const results = await Promise.allSettled(
    ['First', 'Second'].map((owner) =>
      signup(d, {
        owner,
        business: owner + ' business',
        username: 'admin',
        password: 'local-test-pass',
      }),
    ),
  );
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal((await snapshot(d)).revision, 1);
  d.close();
});
test('invalid local account cannot partially initialize owner settings', async () => {
  const d = await db(),
    old = await snapshot(d);
  for (const p of [
    { owner: '', business: 'X', username: 'admin', password: 'long-password' },
    { owner: 'Owner', business: 'X', username: 'ab', password: 'long-password' },
    { owner: 'Owner', business: 'X', username: 'admin', password: 'short' },
  ])
    await assert.rejects(signup(d, p));
  same(old.data, (await snapshot(d)).data);
  assert.equal(await readRecord(d, 'accounts', 'admin'), undefined);
  d.close();
});
test('revision compare-and-swap refuses concurrent stale stock updates', async () => {
  const d = await db(),
    s = await snapshot(d);
  const results = await Promise.allSettled(
    ['A', 'B'].map((n) =>
      commit(d, s.revision, [{ store: 'categories', row: { id: n, name: n } }]),
    ),
  );
  assert.equal(results.filter((x) => x.status === 'rejected').length, 1);
  assert.equal((await snapshot(d)).data.categories.length, 1);
  d.close();
});
test('native unique index failure rolls back all preceding object-store writes', async () => {
  const d = await db(),
    s = await snapshot(d);
  await assert.rejects(
    commit(d, 0, [
      { store: 'categories', row: { id: 'temp', name: 'Temporary' } },
      { store: 'items', row: { id: 'a', sku: 'DUP' } },
      { store: 'items', row: { id: 'b', sku: 'DUP' } },
    ]),
  );
  assert.equal((await snapshot(d)).revision, 0);
  same(s.data, (await snapshot(d)).data);
  d.close();
});
test('replace into empty installation, then existing business; exact export/import round trip with safety copy', async () => {
  const { w, run, customer, recipe, cotton, product, sale, first } = flow();
  run('saleReturn', { sourceId: sale.id, lines: [{ itemId: product.id, qty: 1 }] });
  run('purchaseReturn', { sourceId: first.id, lines: [{ itemId: cotton.id, qty: 0.5 }] });
  run('wastage', { itemId: cotton.id, qty: 0.25, reason: 'QA loss' });
  run('partner', { name: 'Second customer', kind: 'customer' });
  run('partner', { name: 'Second supplier', kind: 'supplier' });
  run('recipe', {
    previousId: recipe.id,
    productId: product.id,
    name: recipe.name,
    yield: 1,
    lines: [{ itemId: cotton.id, qty: 0.75, unitId: 'kg' }],
  });
  run('settings', { period: 'year', compact: true });
  const b = await exportBackup(w.data);
  await verifyBackup(b);
  const d = await db(),
    s = await snapshot(d),
    plan = await prepareImport(JSON.parse(JSON.stringify(b)), s.data, 'replace');
  let safety;
  await restorePrepared(d, s.revision, plan.data, 'replace', (x) => {
    safety = x;
  });
  same(safety.data, s.data);
  const restored = await snapshot(d);
  assert.equal(canonical((await exportBackup(restored.data)).data), canonical(b.data));
  assert.equal(
    canonical((await readRecord(d, 'safety', 'latest')).backup.data),
    canonical(safety.data),
  );
  const other = fixture();
  const second = await exportBackup(other.w.data);
  const p = await prepareImport(second, restored.data, 'replace');
  await restorePrepared(d, restored.revision, p.data, 'replace');
  same((await snapshot(d)).data, other.w.data);
  same((await readRecord(d, 'safety', 'latest')).backup.data, w.data);
  d.close();
});
test('existing credentials survive replacing all business stores', async () => {
  const d = await db(),
    token = await signup(d, {
      owner: 'New',
      business: 'New',
      username: 'new-owner',
      password: 'local-password',
    }),
    before = await readRecord(d, 'accounts', 'admin'),
    s = await snapshot(d);
  await restorePrepared(d, s.revision, fixture().w.data, 'replace');
  assert.deepEqual(await readRecord(d, 'accounts', 'admin'), before);
  assert.ok(await authenticated(before, token));
  d.close();
});
test('merge deduplicates identical immutable transactions and updates compatible later balances', async () => {
  const f = flow(),
    old = structuredClone(f.w.data);
  f.run('wastage', { itemId: f.cotton.id, qty: 1, reason: 'New loss' });
  const p = mergeData(old, f.w.data);
  assert.ok(p.summary.identical > 0 && p.summary.inserted > 0);
  same(p.data, f.w.data);
  const twice = mergeData(p.data, f.w.data);
  assert.equal(twice.summary.inserted, 0);
  same(twice.data, f.w.data);
});
test('compatible merge maps category, unit and partner aliases without breaking history', async () => {
  const a = workspace(),
    b = workspace();
  const ca = a.run('category', { name: 'Textiles' }),
    cb = b.run('category', { name: '  TEXTILES ' });
  const sa = a.run('partner', { kind: 'supplier', name: 'Supplier A' }),
    sb = b.run('partner', { kind: 'supplier', name: 'Supplier A' });
  const ua = a.run('unit', { name: 'Dozen', symbol: 'doz', baseId: 'ea', factor: 12 }),
    ub = b.run('unit', { name: 'Dozen', symbol: 'doz', baseId: 'ea', factor: 12 });
  const i = b.run('item', {
    kind: 'raw',
    name: 'Buttons',
    sku: 'RM-BTN',
    unitId: ub.id,
    supplierId: sb.id,
    categoryId: cb.id,
    opening: 10,
    buyPrice: 3,
  });
  const result = mergeData(a.data, b.data);
  assert.equal(result.summary.mapped, 3);
  const mapped = get(result.data, 'items', i.id);
  assert.equal(mapped.unitId, ua.id);
  assert.equal(mapped.supplierId, sa.id);
  assert.equal(mapped.categoryId, ca.id);
  assert.equal(result.data.documents[0].lines[0].unitId, ua.id);
  validateData(result.data);
});
test('merge rejects colliding SKU, conflicting ID, duplicate transaction reference, divergent stock and currencies', () => {
  const f = flow(),
    a = f.w.data,
    copy = structuredClone(a);
  copy.items[0].name = 'Other meaning';
  assert.throws(() => mergeData(a, copy), /Conflicting items/);
  const b = workspace();
  b.run('item', { kind: 'raw', name: 'Collision', sku: f.cotton.sku, unitId: 'kg' });
  assert.throws(() => mergeData(a, b.data), /Duplicate SKU/);
  const other = workspace();
  other.run('item', {
    kind: 'raw',
    name: 'Independent',
    sku: 'QA-UNIQUE',
    unitId: 'kg',
    opening: 1,
    buyPrice: 1,
  });
  other.data.documents[0].ref = a.documents[0].ref;
  assert.throws(() => mergeData(a, other.data), /Duplicate transaction/);
  const fork = workspace();
  fork.data = structuredClone(a);
  fork.run('adjustment', { itemId: f.cotton.id, direction: 'out', qty: 1, reason: 'Fork A' });
  f.run('adjustment', { itemId: f.cotton.id, direction: 'out', qty: 2, reason: 'Fork B' });
  assert.throws(() => mergeData(f.w.data, fork.data), /Divergent/);
  b.data.settings[0].currency = 'EUR';
  assert.throws(() => mergeData(a, b.data), /different currencies/);
});
test('checksum, version compatibility, missing sections and duplicate IDs are independently checked', async () => {
  const s = flow().w.data,
    b = await exportBackup(s);
  let v = structuredClone(b);
  v.data.items[0].name = 'Changed';
  await assert.rejects(verifyBackup(v), /Checksum/);
  v = structuredClone(b);
  v.schemaVersion = 999;
  await assert.rejects(verifyBackup(v), /Unsupported/);
  v = structuredClone(b);
  v.appVersion = '2.0.0';
  await assert.rejects(verifyBackup(v), /Unsupported/);
  v = structuredClone(b);
  v.integrity.counts.items++;
  await assert.rejects(verifyBackup(v), /counts/);
  const bad = structuredClone(s);
  bad.items.push(bad.items[0]);
  await assert.rejects(verifyBackup(await exportBackup(bad)), /Duplicate ID/);
  delete bad.recipes;
  assert.throws(() => validateData(bad), /sections/);
});
test('a rechecksummed but inconsistent backup cannot bypass source, quantity, cost or payment reconciliation', async () => {
  const s = flow().w.data;
  for (const corrupt of [
    (s) => s.items[0].q++,
    (s) => (s.items[0].categoryId = 'missing'),
    (s) => s.ledger.pop(),
    (s) => s.recipes[0].lines[0].q++,
    (s) => (s.documents.find((d) => d.type === 'sale').paid = 999999),
    (s) => s.documents.find((d) => d.type === 'sale').lines[0].cost++,
    (s) => s.documents.find((d) => d.type === 'receipt').lines[0].offsetQ++,
    (s) => s.documents.find((d) => d.type === 'production').consumption[0].q++,
    (s) => (s.partners[0].notes = {}),
    (s) => (s.documents.find((d) => d.type === 'sale').sequence = 0),
  ]) {
    const bad = structuredClone(s);
    corrupt(bad);
    await assert.rejects(verifyBackup(await exportBackup(bad)));
  }
  const d = await db(),
    old = await snapshot(d);
  const bad = structuredClone(s);
  bad.items[0].q++;
  await assert.rejects(prepareImport(await exportBackup(bad), old.data, 'replace'));
  same((await snapshot(d)).data, old.data);
  d.close();
});
test('stale import preview and cancelled safety download do not replace any record', async () => {
  const d = await db(),
    s = await snapshot(d);
  await commit(d, 0, [{ store: 'settings', row: { ...s.data.settings[0], name: 'Keep me' } }]);
  await assert.rejects(restorePrepared(d, 0, flow().w.data, 'replace'), /changed/);
  await assert.rejects(
    restorePrepared(d, 1, flow().w.data, 'replace', () => {
      throw Error('Download cancelled');
    }),
    /cancelled/,
  );
  assert.equal((await snapshot(d)).data.settings[0].name, 'Keep me');
  d.close();
});
test('injected QuotaExceededError during replacement rolls back clears, partial inserts and safety backup', async () => {
  const d = await db(),
    old = flow().w.data;
  await commit(d, 0, allWrites(old), { replace: true });
  const before = await snapshot(d),
    original = IDBObjectStore.prototype.put;
  let count = 0;
  IDBObjectStore.prototype.put = function (...args) {
    if (++count === 12) throw new DOMException('Capacity reached', 'QuotaExceededError');
    return original.apply(this, args);
  };
  try {
    await assert.rejects(
      restorePrepared(d, before.revision, fixture().w.data, 'replace'),
      /storage is full/,
    );
  } finally {
    IDBObjectStore.prototype.put = original;
  }
  same((await snapshot(d)).data, before.data);
  assert.equal((await snapshot(d)).revision, before.revision);
  assert.equal(await readRecord(d, 'safety', 'latest'), undefined);
  d.close();
});
test('1,253 catalog items with 1,250 additional opening balances round-trip through IndexedDB', async () => {
  const large = flow(),
    { w } = large;
  const now = new Date().toISOString(),
    date = now.slice(0, 10);
  for (let i = 0; i < 1250; i++) {
    const itemId = `bulk-${i}`,
      docId = `open-${i}`,
      m = {
        id: docId + ':0',
        docId,
        itemId,
        forItem: itemId,
        q: 1000000,
        value: 250,
        reason: 'Opening stock',
        date,
        postedAt: now,
      };
    const material = {
      ...large.cotton,
      id: itemId,
      name: `QA material ${i}`,
      sku: 'QA-' + i,
      unitId: 'ea',
      q: 1000000,
      value: 250,
      buyPrice: 250,
      createdAt: now,
      updatedAt: now,
      lastDate: date,
    };
    w.data.items.push(material);
    w.data.ledger.push(m);
    w.data.documents.push({
      ...w.data.documents[0],
      id: docId,
      ref: `OB-BULK-${i}`,
      sequence: 100 + i,
      postedAt: now,
      date,
      lines: [
        {
          itemId,
          name: material.name,
          sku: material.sku,
          unitId: 'ea',
          q: 1000000,
          price: 250,
          net: 250,
          cost: 0,
        },
      ],
      movements: [m],
      total: 250,
    });
  }
  const start = performance.now(),
    b = await exportBackup(w.data),
    d = await db(),
    s = await snapshot(d),
    plan = await prepareImport(b, s.data, 'replace');
  await restorePrepared(d, s.revision, plan.data, 'replace');
  const back = await snapshot(d);
  same(back.data, w.data);
  assert.equal(back.data.items.length, 1253);
  await verifyBackup(await exportBackup(back.data));
  console.log(
    `Bulk round trip: ${back.data.items.length} items / ${back.data.ledger.length} movements, ${Math.round(performance.now() - start)} ms, ${JSON.stringify(b).length} JSON bytes`,
  );
  d.close();
});
test('version one database migration adds indexes without replacing business records', async () => {
  const name = 'migration-' + id(),
    seed = initial();
  seed.settings[0].name = 'Preserved workspace';
  await new Promise((ok, fail) => {
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => {
      for (const k of [...STORES, 'meta', 'accounts'])
        r.result.createObjectStore(k, { keyPath: 'id' });
      for (const k of STORES) for (const row of seed[k]) r.transaction.objectStore(k).add(row);
      r.transaction.objectStore('meta').put({ id: 'revision', value: 17 });
    };
    r.onsuccess = () => {
      r.result.close();
      ok();
    };
    r.onerror = () => fail(r.error);
  });
  const d = await openDatabase(name),
    s = await snapshot(d);
  assert.equal(d.version, 2);
  assert.equal(s.revision, 17);
  assert.equal(s.data.settings[0].name, 'Preserved workspace');
  assert.ok(d.objectStoreNames.contains('safety'));
  assert.ok(d.transaction('items').objectStore('items').indexNames.contains('sku'));
  d.close();
});
test('signed license states: inactive, valid, activated, invalid signature, malformed and wrong business', async () => {
  const l = JSON.parse(await readFile(new URL('./license-fixture.json', import.meta.url), 'utf8'));
  assert.equal((await licenseStatus(null, 'qa-fixture-only')).state, 'Inactive');
  assert.equal((await licenseStatus(l, 'qa-fixture-only')).state, 'Valid');
  assert.equal((await licenseStatus(l, 'qa-fixture-only', true)).state, 'Activated');
  assert.equal((await licenseStatus(l, 'different-workspace', true)).state, 'Invalid');
  assert.equal(
    (await licenseStatus({ ...l, body: l.body + 'a' }, 'qa-fixture-only', true)).state,
    'Invalid',
  );
  assert.equal(
    (await licenseStatus({ body: '%', signature: 'invalid' }, 'qa-fixture-only')).state,
    'Invalid',
  );
});
test('expired but legitimately signed license is not activatable', async () => {
  const l = JSON.parse(await readFile(new URL('./license-expired.json', import.meta.url), 'utf8')),
    st = await licenseStatus(l, 'qa-fixture-only', true);
  assert.equal(st.state, 'Invalid');
  assert.match(st.detail, /expired/);
});

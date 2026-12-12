import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, flow, workspace } from './fixture.mjs';
import {
  Q,
  get,
  qty,
  money,
  ratio,
  converted,
  today,
  balance,
  docStatus,
  recipePlan,
  currentRecipes,
  portion,
  usedQ,
} from '../src/core/model.js';
import { command } from '../src/core/commands.js';
import { metrics, report, REPORTS, financialSeries, csv } from '../src/core/reports.js';
import { validateData } from '../src/services/backup.js';
const stock = (w, i) => get(w.data, 'items', i.id),
  all = '0001-01-01';
test('opening stock creates immutable source documents; normalized category edit excludes itself', () => {
  const { w, run, category, cotton } = fixture();
  assert.equal(stock(w, cotton).value, 4000);
  assert.equal(w.data.ledger.length, 2);
  run('category', { id: category.id, name: '  Textiles  ' });
  assert.throws(() => run('category', { name: 'ＴＥＸＴＩＬＥＳ' }), /already in use/);
  run('category', { name: '  First   Category ' });
  assert.throws(() => run('category', { name: 'first  category' }));
  assert.throws(() => run('deleteCategory', { id: category.id }), /Reassign/);
  assert.throws(
    () => run('item', { kind: 'raw', name: 'X', sku: '  rm-yarn ', unitId: 'kg' }),
    /SKU/,
  );
  validateData(w.data);
});
test('purchase order moves no inventory; two partial receipts independently reconcile', () => {
  const { w, run, cotton, trim, supplier } = fixture();
  const start = w.data.ledger.length;
  const o = run('order', {
    partnerId: supplier.id,
    lines: [
      { itemId: cotton.id, qty: 5, price: 6 },
      { itemId: trim.id, qty: 10, price: 1.25 },
    ],
  });
  assert.equal(o.total, 4250);
  assert.equal(w.data.ledger.length, start);
  assert.equal(docStatus(w.data, o), 'Open');
  const r = run('receipt', {
    sourceId: o.id,
    paid: 5,
    lines: [
      { itemId: cotton.id, qty: 2 },
      { itemId: trim.id, qty: 4 },
    ],
  });
  assert.equal(r.total, 1700);
  assert.equal(balance(w.data, r), 1200);
  assert.equal(docStatus(w.data, o), 'Part received');
  assert.equal(stock(w, cotton).q, 12 * Q);
  assert.throws(
    () => run('receipt', { sourceId: o.id, lines: [{ itemId: cotton.id, qty: 4 }] }),
    /exceeds/,
  );
  run('receipt', {
    sourceId: o.id,
    lines: [
      { itemId: cotton.id, qty: 3 },
      { itemId: trim.id, qty: 6 },
    ],
  });
  assert.equal(docStatus(w.data, o), 'Received');
  assert.equal(stock(w, cotton).value, 7000);
  assert.equal(stock(w, trim).value, 1750);
  validateData(w.data);
});
test('weighted average production, invoice discount, return, payment and wastage match independent totals', () => {
  const { w, run, batch, sale, cotton, trim, product } = flow();
  assert.equal(batch.cost, 1633);
  assert.equal(stock(w, cotton).q, 13 * Q);
  assert.equal(stock(w, cotton).value, 6067);
  assert.equal(stock(w, trim).q, 12 * Q);
  assert.equal(stock(w, product).q, Q);
  assert.equal(stock(w, product).value, 408);
  assert.equal(sale.cost, 1225);
  assert.equal(sale.total, 3300);
  assert.equal(balance(w.data, sale), 2300);
  const ret = run('saleReturn', { sourceId: sale.id, lines: [{ itemId: product.id, qty: 1 }] });
  assert.equal(ret.total, 1100);
  assert.equal(ret.cost, 408);
  assert.equal(ret.paid, 0);
  assert.equal(balance(w.data, sale), 1200);
  run('customerPayment', { sourceId: sale.id, amount: 12 });
  assert.equal(balance(w.data, sale), 0);
  const loss = run('wastage', { itemId: cotton.id, qty: 0.5, reason: 'Counted textile loss' });
  assert.equal(loss.total, 233);
  const m = metrics(w.data, all, today());
  assert.equal(m.value, 7700);
  assert.equal(m.sales, 2200);
  assert.equal(m.cost, 817);
  assert.equal(m.gross, 1383);
  assert.equal(m.purchases, 4250);
  assert.equal(m.batches, 1);
  assert.equal(m.raw, 2);
  assert.equal(m.finished, 1);
  assert.equal(
    w.data.ledger.reduce((a, l) => a + l.value, 0),
    m.value,
  );
  validateData(w.data);
});
test('sales returns reverse original quantities and costs down to last cent', () => {
  const { w, run, sale, product } = flow();
  const r1 = run('saleReturn', { sourceId: sale.id, lines: [{ itemId: product.id, qty: 1 }] });
  const r2 = run('saleReturn', { sourceId: sale.id, lines: [{ itemId: product.id, qty: 2 }] });
  assert.equal(r1.cost + r2.cost, 1225);
  assert.equal(r1.total + r2.total, 3300);
  assert.equal(r1.paid + r2.paid, 1000);
  assert.equal(balance(w.data, sale), 0);
  assert.equal(stock(w, product).value, 1633);
  assert.equal(stock(w, product).q, 4 * Q);
  assert.throws(
    () => run('saleReturn', { sourceId: sale.id, lines: [{ itemId: product.id, qty: 1 }] }),
    /exceeds/,
  );
  validateData(w.data);
});
test('direct sale deducts ingredients only; returning after recipe and mode change restores originals', () => {
  const { w, run, cotton, trim, product, recipe, customer } = fixture();
  run('settings', { mode: 'direct' });
  const s = run('sale', {
    partnerId: customer.id,
    lines: [{ itemId: product.id, qty: 2, price: 12, recipeId: recipe.id }],
  });
  assert.equal(s.cost, 600);
  assert.equal(stock(w, cotton).q, 9 * Q);
  assert.equal(stock(w, trim).q, 6 * Q);
  assert.equal(stock(w, product).q, 0);
  assert.throws(() => run('production', { recipeId: recipe.id, qty: 1 }), /unavailable/);
  const newer = run('recipe', {
    previousId: recipe.id,
    name: recipe.name,
    productId: product.id,
    yield: 1,
    lines: [{ itemId: cotton.id, unitId: 'kg', qty: 1 }],
  });
  assert.equal(newer.revision, 2);
  assert.deepEqual(
    currentRecipes(w.data).map((r) => r.id),
    [newer.id],
  );
  run('settings', { mode: 'production' });
  const r = run('saleReturn', { sourceId: s.id, lines: [{ itemId: product.id, qty: 2 }] });
  assert.equal(r.mode, 'direct');
  assert.equal(r.paid, 2400);
  assert.equal(stock(w, cotton).q, 10 * Q);
  assert.equal(stock(w, trim).value, 500);
  assert.equal(get(w.data, 'documents', s.id).lines[0].recipeId, recipe.id);
  validateData(w.data);
});
test('multi-line stock shortages, invalid prices and overpayments leave original snapshot unchanged', () => {
  const { w, run, cotton, product, recipe } = fixture();
  let before = JSON.stringify(w.data);
  assert.throws(() => run('production', { recipeId: recipe.id, qty: 6 }), /Insufficient/);
  assert.equal(JSON.stringify(w.data), before);
  run('settings', { mode: 'direct' });
  before = JSON.stringify(w.data);
  for (const p of [
    { lines: [{ itemId: product.id, qty: 1, price: -1 }] },
    { lines: [{ itemId: product.id, qty: 6, price: 1 }] },
    { paid: 30, lines: [{ itemId: product.id, qty: 1, price: 12 }] },
    { discount: 13, lines: [{ itemId: product.id, qty: 1, price: 12 }] },
    { paid: 0, lines: [{ itemId: product.id, qty: 1, price: 12 }] },
  ]) {
    assert.throws(() => run('sale', p));
    assert.equal(JSON.stringify(w.data), before);
  }
  assert.throws(() => run('wastage', { itemId: cotton.id, qty: 100, reason: 'Loss' }));
  assert.equal(JSON.stringify(w.data), before);
});
test('idempotent posting guard for goods receipt, batch and sales invoice', () => {
  const f = flow();
  for (const [type, p, d] of [
    ['receipt', { sourceId: f.order.id, lines: [] }, f.first],
    ['production', { recipeId: f.recipe.id, qty: 1 }, f.batch],
    ['sale', { lines: [] }, f.sale],
  ]) {
    const old = JSON.stringify(f.w.data);
    assert.throws(() => f.run(type, p, d.id), /already been posted/);
    assert.equal(JSON.stringify(f.w.data), old);
  }
});
test('purchase return uses original supplier credit, carrying value issue and linked payment', () => {
  const { w, run, first, cotton } = flow();
  const d = run('purchaseReturn', { sourceId: first.id, lines: [{ itemId: cotton.id, qty: 1 }] });
  assert.equal(d.total, 600);
  assert.equal(d.cost, 467);
  assert.equal(d.paid, 0);
  assert.equal(balance(w.data, first), 600);
  run('supplierPayment', { sourceId: first.id, amount: 6 });
  assert.equal(balance(w.data, first), 0);
  assert.throws(() => run('supplierPayment', { sourceId: first.id, amount: 1 }), /outstanding/);
  validateData(w.data);
});
test('unit conversion validates dimensions, custom units, positive quantities and precision', () => {
  const { w, run, cotton, product } = fixture();
  assert.equal(converted(w.data, 500, 'g', 'kg'), 500000);
  assert.throws(() => converted(w.data, 1, 'L', 'kg'), /incompatible/);
  const dozen = run('unit', { name: 'Dozen', symbol: 'doz', baseId: 'ea', factor: 12 });
  assert.equal(converted(w.data, 1, dozen.id, 'ea'), 12 * Q);
  assert.throws(() => run('unit', { name: 'Duplicate', symbol: ' KG ' }));
  for (const v of [-1, '', 'NaN', 'Infinity', '1e4', 0, '.1', '0.0000001', '1,000'])
    assert.throws(() => qty(v));
  assert.equal(money('0.29'), 29);
  assert.throws(() => money('1.005'));
  assert.throws(() =>
    run('recipe', {
      productId: product.id,
      name: 'Invalid',
      lines: [{ itemId: cotton.id, unitId: 'L', qty: 1 }],
    }),
  );
  assert.throws(() => run('recipe', { productId: product.id, lines: [] }));
  assert.throws(() =>
    run('recipe', {
      productId: product.id,
      name: 'Repeat',
      lines: [
        { itemId: cotton.id, qty: 1 },
        { itemId: cotton.id, qty: 2 },
      ],
    }),
  );
  validateData(w.data);
});
test('archive preserves references; unreferenced items delete safely; posted units and currencies lock', () => {
  const { w, run, cotton, recipe } = fixture();
  assert.throws(() => run('retireItem', { id: cotton.id }), /zero/);
  assert.throws(() => run('settings', { currency: 'EUR' }), /locked/);
  assert.throws(() => run('item', { ...cotton, id: cotton.id, unitId: 'g' }), /unit is locked/);
  run('wastage', { itemId: cotton.id, qty: 10, reason: 'All damaged' });
  run('retireItem', { id: cotton.id });
  assert.equal(stock(w, cotton).archived, true);
  assert.throws(() => run('production', { recipeId: recipe.id, qty: 1 }), /archived/);
  run('unarchive', { id: cotton.id });
  assert.equal(stock(w, cotton).archived, false);
  const unused = run('item', { name: 'Unused', sku: 'U', kind: 'raw', unitId: 'ea' });
  run('retireItem', { id: unused.id });
  assert.equal(get(w.data, 'items', unused.id), undefined);
  validateData(w.data);
});
test('invalid dates, empty notes, missing relationships, overreceipts and duplicate order lines rejected', () => {
  const { w, run, cotton, first, order, supplier } = flow();
  for (const day of ['2025-02-30', 'no date', '2099-12-31', '2020-01-01'])
    assert.throws(() =>
      run('wastage', { itemId: cotton.id, qty: 1, reason: 'Date check', date: day }),
    );
  assert.throws(() => run('wastage', { itemId: cotton.id, qty: 1, reason: ' ' }));
  assert.throws(() => run('order', { partnerId: 'absent', lines: [] }));
  assert.throws(() =>
    run('receipt', { sourceId: order.id, lines: [{ itemId: cotton.id, qty: 1 }] }),
  );
  assert.throws(() =>
    run('order', {
      partnerId: supplier.id,
      lines: [1, 2].map(() => ({ itemId: cotton.id, qty: 1, price: 1 })),
    }),
  );
  assert.throws(() =>
    run('item', { kind: 'raw', name: 'X', sku: 'ZZ', unitId: 'ea', categoryId: 'absent' }),
  );
  assert.throws(() => run('partner', { kind: 'supplier', name: 'Other', email: 'invalid' }));
});
test('adjustments reconcile to source, threshold events are generated once on crossing', () => {
  const { w, run, cotton } = fixture();
  run('adjustment', { itemId: cotton.id, direction: 'out', qty: 8, reason: 'Physical count' });
  const alerts = () => w.data.notifications.filter((n) => n.level === 'warning');
  assert.equal(alerts().length, 1);
  run('adjustment', { itemId: cotton.id, direction: 'out', qty: 1, reason: 'Count correction' });
  assert.equal(alerts().length, 1);
  run('adjustment', {
    itemId: cotton.id,
    direction: 'in',
    qty: 2,
    price: 5,
    reason: 'Found stock',
  });
  assert.equal(stock(w, cotton).q, 3 * Q);
  assert.equal(stock(w, cotton).value, 1400);
  run('readNotifications', {});
  assert.ok(w.data.notifications.every((n) => n.read));
  validateData(w.data);
});
test('all eleven reports, historical cutoffs and financial series use posted data', () => {
  const { w, run, customer, first, sale, product } = flow();
  for (const n of REPORTS) {
    const r = report(w.data, n, all, today());
    assert.ok(r.headers.length >= 2);
    assert.ok(r.rows.every((row) => row.length === r.headers.length));
  }
  const pnl = report(w.data, 'Profit & cost', all, today());
  assert.deepEqual(
    pnl.rows.slice(0, 3).map((r) => r[1]),
    ['$33.00', '$12.25', '$20.75'],
  );
  assert.equal(report(w.data, 'Customers', all, today()).rows[0][5], '$23.00');
  assert.equal(report(w.data, 'Suppliers', all, today()).rows[0][5], '$37.50');
  assert.equal(report(w.data, 'Sales', all, '2000-01-01').rows.length, 0);
  const s = financialSeries(w.data, today(), today());
  assert.deepEqual(s, [{ date: today(), sales: 3300, purchases: 4250 }]);
  run('saleReturn', { sourceId: sale.id, lines: [{ itemId: product.id, qty: 1 }] });
  assert.equal(financialSeries(w.data, today(), today())[0].sales, 2200);
  assert.match(csv(['Name'], [['=SUM(A1)'], ['a"b']]), /"'=SUM\(A1\)"/);
});
test('allocation arithmetic conserves every cent across arbitrary partial returns', () => {
  for (const total of [1, 29, 100, 1225, 13579, 900000000000])
    for (const n of [3, 7, 19, 100]) {
      let s = 0;
      for (let i = 0; i < n; i++) s += portion(total, i, 1, n);
      assert.equal(s, total);
    }
  assert.equal(ratio(8999999999999, 3000000, 3000000), 8999999999999);
});
test('deferred refund settles retained customer credit without changing stock again', () => {
  const { w, run, sale, product } = flow();
  const r = run('saleReturn', {
    sourceId: sale.id,
    refund: 0,
    lines: [{ itemId: product.id, qty: 3 }],
  });
  assert.equal(balance(w.data, sale), -1000);
  const stockBefore = w.data.ledger.length;
  run('customerRefund', { sourceId: sale.id, amount: 10 });
  assert.equal(balance(w.data, sale), 0);
  assert.equal(w.data.ledger.length, stockBefore);
  assert.throws(() => run('customerRefund', { sourceId: sale.id, amount: 1 }), /credit/);
  validateData(w.data);
});

test('multi-product invoice discount and full refund allocate every minor unit exactly once', () => {
  const w = workspace();
  const lines = [];
  for (let i = 0; i < 15; i++) {
    const product = w.run('item', {
      kind: 'finished',
      sku: 'MULTI-' + i,
      name: 'QA product ' + i,
      unitId: 'ea',
      buyPrice: 1,
      sellPrice: (2 + i / 100).toFixed(2),
      opening: 2,
    });
    lines.push({ itemId: product.id, qty: 1, price: (2 + i / 100).toFixed(2) });
  }
  const sale = w.run('sale', { discount: '1.01', lines });
  assert.deepEqual([sale.subtotal, sale.discount, sale.total, sale.cost], [3105, 101, 3004, 1500]);
  assert.equal(
    sale.lines.reduce((a, l) => a + l.discount, 0),
    101,
  );
  const credit = w.run('saleReturn', { sourceId: sale.id, lines });
  assert.equal(credit.paid, 3004);
  assert.equal(credit.cost, 1500);
  assert.equal(balance(w.data, sale), 0);
  validateData(w.data);
});

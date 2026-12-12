import { initial, Q, today } from '../src/core/model.js';
import { command } from '../src/core/commands.js';
export function workspace() {
  let data = initial();
  return {
    get data() {
      return data;
    },
    set data(v) {
      data = v;
    },
    run(type, p = {}, request) {
      const c = command(data, type, p, request);
      data = c.next;
      return c.result;
    },
  };
}
export function fixture() {
  const w = workspace(),
    run = w.run;
  run('settings', { name: 'QA Textile Workshop', owner: 'QA Owner' });
  const category = run('category', { name: 'Textiles' }),
    supplier = run('partner', { kind: 'supplier', name: 'QA Fibre Supply' }),
    customer = run('partner', { kind: 'customer', name: 'QA Retail' });
  const cotton = run('item', {
      kind: 'raw',
      name: 'Cotton yarn',
      sku: 'RM-YARN',
      unitId: 'kg',
      opening: 10,
      buyPrice: 4,
      minimum: 2,
      categoryId: category.id,
      supplierId: supplier.id,
    }),
    trim = run('item', {
      kind: 'raw',
      name: 'Fastener',
      sku: 'RM-TRIM',
      unitId: 'ea',
      buyPrice: 0.5,
      opening: 10,
      minimum: 3,
    }),
    product = run('item', {
      kind: 'finished',
      name: 'Woven panel',
      sku: 'FP-PANEL',
      unitId: 'ea',
      sellPrice: 12,
    });
  const recipe = run('recipe', {
    name: 'Panel standard',
    productId: product.id,
    yield: 1,
    lines: [
      { itemId: cotton.id, unitId: 'g', qty: 500 },
      { itemId: trim.id, unitId: 'ea', qty: 2 },
    ],
  });
  return { w, run, category, supplier, customer, cotton, trim, product, recipe };
}
export function flow() {
  const f = fixture(),
    { run, supplier, customer, cotton, trim, product, recipe } = f;
  const order = run('order', {
    partnerId: supplier.id,
    lines: [
      { itemId: cotton.id, qty: 5, price: 6 },
      { itemId: trim.id, qty: 10, price: 1.25 },
    ],
  });
  const first = run('receipt', {
    sourceId: order.id,
    paid: 5,
    lines: [
      { itemId: cotton.id, qty: 2 },
      { itemId: trim.id, qty: 4 },
    ],
  });
  const second = run('receipt', {
    sourceId: order.id,
    lines: [
      { itemId: cotton.id, qty: 3 },
      { itemId: trim.id, qty: 6 },
    ],
  });
  const batch = run('production', { recipeId: recipe.id, qty: 4 });
  const sale = run('sale', {
    partnerId: customer.id,
    discount: 3,
    paid: 10,
    lines: [{ itemId: product.id, qty: 3, price: 12 }],
  });
  return { ...f, order, first, second, batch, sale };
}

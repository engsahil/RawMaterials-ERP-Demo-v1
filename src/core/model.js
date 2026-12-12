export const VERSION = '1.1.0',
  Q = 1000000;
export const STORES = [
  'settings',
  'units',
  'categories',
  'items',
  'partners',
  'recipes',
  'documents',
  'ledger',
  'notifications',
];
export const CURRENCIES = ['USD', 'PKR', 'EUR', 'GBP', 'INR', 'AED', 'CAD', 'AUD'];
export const TYPES = {
  opening: 'Opening balance',
  order: 'Purchase order',
  receipt: 'Goods receipt',
  purchaseReturn: 'Purchase return',
  production: 'Production batch',
  sale: 'Sales invoice',
  saleReturn: 'Sales return',
  wastage: 'Wastage',
  adjustment: 'Stock adjustment',
  customerPayment: 'Customer payment',
  supplierPayment: 'Supplier payment',
  customerRefund: 'Customer refund',
  supplierRefund: 'Supplier refund',
};
export const PREFIX = {
  opening: 'OB',
  order: 'PO',
  receipt: 'GR',
  purchaseReturn: 'PR',
  production: 'MO',
  sale: 'INV',
  saleReturn: 'SR',
  wastage: 'WST',
  adjustment: 'ADJ',
  customerPayment: 'CP',
  supplierPayment: 'SP',
  customerRefund: 'CRF',
  supplierRefund: 'VRF',
};
export const id = () => crypto.randomUUID();
export function today(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export const norm = (v) =>
  String(v ?? '')
    .normalize('NFKC')
    .trim()
    .replace(/\s+/g, ' ')
    .toLocaleLowerCase('en-US');
export function need(ok, message) {
  if (!ok) throw Error(message);
  return ok;
}
export function text(v, label, max = 160, optional = false) {
  need(typeof v === 'string' || (optional && v == null), `Enter ${label.toLowerCase()}.`);
  const s = String(v ?? '')
    .normalize('NFKC')
    .trim()
    .replace(/\s+/g, ' ');
  need(
    (optional || s.length > 0) && s.length <= max,
    `${label} must be ${optional ? '0' : '1'}–${max} characters.`,
  );
  return s;
}
export function integer(v, msg = 'Value is outside the supported range.') {
  need(Number.isSafeInteger(v) && Math.abs(v) <= 9000000000000, msg);
  return v;
}
export function decimal(v, places, label, zero = false) {
  const s = String(v ?? '').trim();
  need(
    new RegExp(`^\\d+(?:\\.\\d{1,${places}})?$`).test(s),
    `${label}: enter a nonnegative number with at most ${places} decimal places.`,
  );
  const [w, f = ''] = s.split('.');
  const n = integer(Number(BigInt(w) * 10n ** BigInt(places) + BigInt(f.padEnd(places, '0'))));
  need(
    zero ? n >= 0 : n > 0,
    `${label} must be ${zero ? 'zero or greater' : 'greater than zero'}.`,
  );
  return n;
}
export const qty = (v, zero = false) => decimal(v, 6, 'Quantity', zero);
export const money = (v) => decimal(v ?? 0, 2, 'Amount', true);
export function ratio(v, n, d) {
  need(d > 0, 'Invalid divisor.');
  const a = BigInt(v) * BigInt(n),
    b = BigInt(d);
  return integer(Number((a + (a >= 0n ? b / 2n : -b / 2n)) / b));
}
export const portion = (v, used, take, total) =>
  ratio(v, used + take, total) - ratio(v, used, total);
export function date(v) {
  need(
    /^\d{4}-\d{2}-\d{2}$/.test(v) &&
      Number.isFinite(Date.parse(v + 'T12:00:00Z')) &&
      new Date(v + 'T12:00:00Z').toISOString().slice(0, 10) === v,
    'Enter a valid business date.',
  );
  need(v <= today(), 'Future-dated postings are not allowed.');
  return v;
}
export const asNumber = (q) => Number((q / Q).toFixed(6));
export function initial() {
  const s = Object.fromEntries(STORES.map((k) => [k, []]));
  s.settings = [
    {
      id: 'business',
      businessId: id(),
      name: 'Local workspace',
      owner: '',
      currency: 'USD',
      mode: 'production',
      period: '30',
      compact: false,
      license: null,
      licenseActive: false,
      createdAt: new Date().toISOString(),
    },
  ];
  s.units = [
    ['ea', 'Each', 'count', 1],
    ['kg', 'Kilogram', 'mass', 1000],
    ['g', 'Gram', 'mass', 1],
    ['L', 'Litre', 'volume', 1000],
    ['mL', 'Millilitre', 'volume', 1],
    ['m', 'Metre', 'length', 100],
    ['cm', 'Centimetre', 'length', 1],
  ].map(([symbol, name, dimension, factor]) => ({ id: symbol, symbol, name, dimension, factor }));
  return s;
}
// Indexed lookups on immutable snapshots. Staged command writes update any materialized index.
const lookupCache = new WeakMap();
export function get(s, k, key) {
  if (!key) return undefined;
  const rows = s[k];
  let index = lookupCache.get(rows);
  if (!index || index.length !== rows.length) {
    index = { length: rows.length, byId: new Map(rows.map((r) => [r.id, r])) };
    lookupCache.set(rows, index);
  }
  return index.byId.get(key);
}
export function indexWrite(rows, row) {
  const ix = lookupCache.get(rows);
  if (ix) {
    ix.length = rows.length;
    ix.byId.set(row.id, row);
  }
}
export const currentRecipes = (s) => {
  const old = new Set(s.recipes.map((r) => r.previousId));
  return s.recipes.filter((r) => !old.has(r.id));
};
export function scaleQuantity(q, n, d) {
  const result = ratio(q, n, d);
  need(result > 0, 'Quantity is below the supported precision.');
  need(
    (BigInt(q) * BigInt(n)) % BigInt(d) === 0n,
    'This quantity cannot be represented in the stock unit. Use a larger batch.',
  );
  return result;
}
export function converted(s, amount, from, to) {
  const a = get(s, 'units', from),
    b = get(s, 'units', to);
  need(
    a && b && a.dimension === b.dimension,
    'The recipe unit is incompatible with the material unit.',
  );
  return scaleQuantity(qty(amount), a.factor, b.factor);
}
export function recipePlan(s, r, n) {
  need(r, 'Select an active recipe for this product.');
  return r.lines.map((l) => {
    const i = get(s, 'items', l.itemId);
    need(i && !i.archived, 'This recipe uses an archived material.');
    const q = scaleQuantity(l.q, n, r.yieldQ);
    const cost = i.q ? ratio(i.value, q, i.q) : ratio(i.buyPrice, q, Q);
    return { itemId: i.id, name: i.name, unitId: i.unitId, q, available: i.q, cost };
  });
}
const sourceCache = new WeakMap();
export function related(s, docId, type) {
  const rows = s.documents;
  let cache = sourceCache.get(rows);
  if (!cache || cache.length !== rows.length) {
    const bySource = new Map();
    for (const d of rows)
      if (d.sourceId) {
        if (!bySource.has(d.sourceId)) bySource.set(d.sourceId, []);
        bySource.get(d.sourceId).push(d);
      }
    cache = { length: rows.length, bySource };
    sourceCache.set(rows, cache);
  }
  const found = cache.bySource.get(docId) || [];
  return type ? found.filter((d) => d.type === type) : found;
}
export const usedQ = (s, docId, type, itemId) =>
  related(s, docId, type).reduce(
    (a, d) => a + d.lines.filter((l) => l.itemId === itemId).reduce((x, l) => x + l.q, 0),
    0,
  );
export function balance(s, d) {
  const returns = related(s, d.id, d.type === 'sale' ? 'saleReturn' : 'purchaseReturn');
  const payments = related(s, d.id, d.type === 'sale' ? 'customerPayment' : 'supplierPayment');
  return (
    d.total -
    d.paid -
    returns.reduce((a, r) => a + r.total - r.paid, 0) -
    payments.reduce((a, r) => a + r.total, 0) +
    related(s, d.id, d.type === 'sale' ? 'customerRefund' : 'supplierRefund').reduce(
      (a, r) => a + r.total,
      0,
    )
  );
}
export function docStatus(s, d) {
  if (d.type === 'order') {
    const received = d.lines.map((l) => usedQ(s, d.id, 'receipt', l.itemId));
    return received.every((q, i) => q === d.lines[i].q)
      ? 'Received'
      : received.some(Boolean)
        ? 'Part received'
        : 'Open';
  }
  if (['sale', 'receipt'].includes(d.type)) {
    const b = balance(s, d);
    return b < 0 ? 'Credit' : b === 0 ? 'Settled' : 'Outstanding';
  }
  return d.type === 'production' ? 'Completed' : 'Posted';
}
export function moneyFormat(c, code = 'USD', digits = 2) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: code,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(c / 100);
}

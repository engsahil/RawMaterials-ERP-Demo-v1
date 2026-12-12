import {
  Q,
  get,
  asNumber,
  today,
  balance,
  currentRecipes,
  recipePlan,
  moneyFormat,
  docStatus,
} from './model.js';
export function dateRange(period = 'month', anchor = new Date()) {
  const end = today(anchor),
    start = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate());
  if (period === 'month') start.setDate(1);
  else if (period === 'week') start.setDate(start.getDate() - 6);
  else if (period === '30') start.setDate(start.getDate() - 29);
  else if (period === 'year') start.setMonth(0, 1);
  else if (period === 'all') return { from: '0001-01-01', to: end };
  return { from: today(start), to: end };
}
export const between = (a, from, to) => a.date >= from && a.date <= to;
export function metrics(s, from, to) {
  const docs = s.documents.filter((d) => between(d, from, to)),
    sum = (t, f = 'total') => docs.filter((d) => d.type === t).reduce((a, d) => a + d[f], 0);
  const items = s.items.filter((i) => !i.archived),
    raw = items.filter((i) => i.kind === 'raw'),
    finished = items.filter((i) => i.kind === 'finished'),
    sales = sum('sale') - sum('saleReturn'),
    cost = sum('sale', 'cost') - sum('saleReturn', 'cost');
  return {
    raw: raw.length,
    finished: finished.length,
    rawValue: raw.reduce((a, i) => a + i.value, 0),
    finishedValue: finished.reduce((a, i) => a + i.value, 0),
    value: items.reduce((a, i) => a + i.value, 0),
    low: items.filter((i) => i.q <= i.minQ).length,
    sales,
    cost,
    gross: sales - cost,
    purchases: sum('receipt') - sum('purchaseReturn'),
    batches: docs.filter((d) => d.type === 'production').length,
    orders: docs.filter((d) => d.type === 'order').length,
    invoices: docs.filter((d) => d.type === 'sale').length,
    wastage: sum('wastage'),
    docs: docs.length,
  };
}
export function financialSeries(s, from, to, weekly = false) {
  let first = from === '0001-01-01' ? s.documents.map((d) => d.date).sort()[0] || to : from;
  const start = new Date(first + 'T12:00:00Z'),
    end = new Date(to + 'T12:00:00Z');
  const days = Math.max(1, Math.round((end - start) / 86400000) + 1),
    step = Math.max(weekly ? 7 : 1, Math.ceil(days / 60)),
    b = [];
  for (let i = 0; i < days; i += step) {
    const d = new Date(start.valueOf() + i * 86400000);
    b.push({ date: d.toISOString().slice(0, 10), sales: 0, purchases: 0 });
  }
  for (const d of s.documents) {
    if (d.date < first || d.date > to) continue;
    const at = Math.floor((Date.parse(d.date + 'T12:00:00Z') - start) / 86400000 / step),
      v = b[at];
    if (!v) continue;
    if (d.type === 'sale') v.sales += d.total;
    if (d.type === 'saleReturn') v.sales -= d.total;
    if (d.type === 'receipt') v.purchases += d.total;
    if (d.type === 'purchaseReturn') v.purchases -= d.total;
  }
  return b;
}
export const REPORTS = [
  'Inventory',
  'Stock valuation',
  'Low stock',
  'Purchases',
  'Suppliers',
  'Production',
  'Material consumption',
  'Sales',
  'Customers',
  'Wastage',
  'Profit & cost',
];
export function report(s, name, from, to) {
  const fmt = (n) => moneyFormat(n, s.settings[0].currency),
    m = metrics(s, from, to),
    docs = s.documents.filter((d) => between(d, from, to)),
    unit = (i) => get(s, 'units', i.unitId)?.symbol || i.unitId;
  let headers = [],
    rows = [],
    note = 'Posted documents in the selected period.';
  if (['Inventory', 'Stock valuation', 'Low stock'].includes(name)) {
    const balances = new Map();
    for (const l of s.ledger.filter((l) => l.date <= to)) {
      const b = balances.get(l.itemId) || { q: 0, v: 0 };
      b.q += l.q;
      b.v += l.value;
      balances.set(l.itemId, b);
    }
    headers = ['SKU', 'Item', 'Type', 'Quantity', 'Unit', 'Stock value'];
    rows = s.items
      .filter((i) => i.createdAt.slice(0, 10) <= to || balances.has(i.id))
      .filter(
        (i) => name !== 'Low stock' || (!i.archived && (balances.get(i.id)?.q || 0) <= i.minQ),
      )
      .map((i) => [
        i.sku,
        i.name,
        i.kind === 'raw' ? 'Raw material' : 'Finished product',
        asNumber(balances.get(i.id)?.q || 0),
        unit(i),
        fmt(balances.get(i.id)?.v || 0),
      ]);
    note = `Closing balances through ${to}. Low-stock thresholds use current item settings.`;
  } else if (['Suppliers', 'Customers'].includes(name)) {
    const kind = name === 'Suppliers' ? 'supplier' : 'customer',
      types =
        kind === 'supplier'
          ? ['receipt', 'purchaseReturn', 'supplierPayment', 'supplierRefund']
          : ['sale', 'saleReturn', 'customerPayment', 'customerRefund'];
    headers = ['Name', 'Contact', 'Invoiced', 'Returns', 'Net paid', 'Closing balance'];
    rows = s.partners
      .filter((p) => p.kind === kind)
      .map((p) => {
        const all = s.documents.filter((d) => d.partnerId === p.id && d.date <= to),
          ds = all.filter((d) => d.date >= from);
        const sum = (ls, t, k) => ls.filter((d) => d.type === t).reduce((a, d) => a + d[k], 0);
        const due = (ls) =>
          sum(ls, types[0], 'total') -
          sum(ls, types[1], 'total') -
          sum(ls, types[0], 'paid') +
          sum(ls, types[1], 'paid') -
          sum(ls, types[2], 'total') +
          sum(ls, types[3], 'total');
        return [
          p.name,
          p.phone || p.email || '—',
          fmt(sum(ds, types[0], 'total')),
          fmt(sum(ds, types[1], 'total')),
          fmt(
            sum(ds, types[0], 'paid') -
              sum(ds, types[1], 'paid') +
              sum(ds, types[2], 'total') -
              sum(ds, types[3], 'total'),
          ),
          fmt(due(all)),
        ];
      });
    note =
      'Activity is period-filtered; closing balance includes all postings through the end date.';
  } else if (name === 'Material consumption') {
    headers = ['Date', 'Reference', 'Material', 'Quantity used', 'Unit', 'Cost'];
    rows = s.ledger
      .filter(
        (l) =>
          between(l, from, to) &&
          ['Production consumption', 'Direct sale consumption'].includes(l.reason),
      )
      .map((l) => {
        const i = get(s, 'items', l.itemId);
        return [
          l.date,
          get(s, 'documents', l.docId).ref,
          i.name,
          asNumber(-l.q),
          unit(i),
          fmt(-l.value),
        ];
      });
    note = 'Gross materials issued to production and direct sales, before returns.';
  } else if (name === 'Profit & cost') {
    headers = ['Measure', 'Amount'];
    rows = [
      ['Net sales after discounts and returns', fmt(m.sales)],
      ['Cost of goods sold, net of returns', fmt(m.cost)],
      ['Gross profit (before expenses)', fmt(m.gross)],
      ['Wastage at carrying cost', fmt(m.wastage)],
      ['Net purchases received', fmt(m.purchases)],
    ];
    note =
      'Gross profit is not net profit. Tax, labour, overhead and other operating expenses are not included.';
  } else {
    const types =
      {
        Purchases: ['order', 'receipt', 'purchaseReturn'],
        Production: ['production'],
        Sales: ['sale', 'saleReturn'],
        Wastage: ['wastage'],
      }[name] || [];
    headers = ['Date', 'Reference', 'Activity', 'Details', 'Amount', 'Status'];
    rows = docs
      .filter((d) => types.includes(d.type))
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((d) => [
        d.date,
        d.ref,
        {
          order: 'Order',
          receipt: 'Receipt',
          purchaseReturn: 'Return',
          production: 'Batch',
          sale: 'Invoice',
          saleReturn: 'Return',
          wastage: 'Wastage',
        }[d.type],
        d.partnerName ||
          d.reason ||
          d.lines.map((l) => `${asNumber(l.q)} ${l.unitId} ${l.name}`).join(', '),
        fmt(d.total * (d.type.endsWith('Return') ? -1 : 1)),
        docStatus(s, d),
      ]);
  }
  return { headers, rows, note };
}
export function csv(headers, rows) {
  return (
    '\uFEFF' +
    [headers, ...rows]
      .map((r) =>
        r
          .map((v) => {
            let t = String(v ?? '');
            if (/^[\s]*[=+@\-\t\r]/.test(t)) t = "'" + t;
            return '"' + t.replaceAll('"', '""') + '"';
          })
          .join(','),
      )
      .join('\r\n')
  );
}

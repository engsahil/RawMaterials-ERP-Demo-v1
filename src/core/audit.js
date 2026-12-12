import { need, ratio, portion, Q, integer } from './model.js';
/** Independent replay, used at the trust boundary (backup import), not during normal rendering. */
export function auditHistory(s) {
  const docs = new Map(s.documents.map((d) => [d.id, d])),
    stock = new Map(),
    used = new Map(),
    due = new Map(),
    latest = new Map();
  const ordered = [...s.documents].sort(
    (a, b) =>
      a.sequence - b.sequence || a.postedAt.localeCompare(b.postedAt) || a.id.localeCompare(b.id),
  );
  for (const d of ordered) {
    const check = (ok, msg) => need(ok, `${d.ref}: ${msg}`);
    integer(d.sequence);
    check(d.sequence > 0, 'Invalid posting sequence.');
    const source = d.sourceId ? docs.get(d.sourceId) : null;
    if (source) {
      check(source.sequence < d.sequence, 'Source must precede its derived transaction.');
      check(
        d.date >= (latest.get(source.id) || source.date),
        'Source events are backdated out of order.',
      );
      latest.set(source.id, d.date);
    }
    for (const m of d.movements) {
      const b = stock.get(m.itemId) || { q: 0, value: 0, date: '' };
      check(m.date >= b.date, 'Out-of-order stock movement.');
      if (m.q < 0) {
        check(b.q >= -m.q, 'Historical stock falls below zero.');
        check(
          m.value === -ratio(b.value, -m.q, b.q),
          'Issue cost differs from the historical weighted-average cost.',
        );
      }
      b.q = integer(b.q + m.q);
      b.value = integer(b.value + m.value);
      b.date = m.date;
      check(b.value >= 0 && (b.q !== 0 || b.value === 0), 'Invalid historical carrying value.');
      stock.set(m.itemId, b);
    }
    if (d.type === 'sale') {
      let before = 0;
      for (const l of d.lines) {
        const gross = ratio(l.price, l.q, Q),
          discount = d.subtotal ? portion(d.discount, before, gross, d.subtotal) : 0;
        check(
          l.net === gross - discount && l.discount === discount,
          'Incorrect discount allocation.',
        );
        before += gross;
        const ms = d.movements.filter((m) => m.forItem === l.itemId);
        check(
          ms.length > 0 &&
            ms.every((m) => m.q < 0) &&
            l.cost === -ms.reduce((a, m) => a + m.value, 0),
          'Cost of goods sold differs from stock issues.',
        );
      }
      check(d.partnerId || d.paid === d.total, 'An unpaid sale must have a customer.');
    }
    if (d.type === 'order') {
      check(
        d.paid === 0 && d.cost === 0,
        'Purchase orders cannot be paid or costed before receipt.',
      );
      for (const l of d.lines)
        check(l.net === ratio(l.price, l.q, Q), 'Order unit price or total mismatch.');
    }
    if (d.type === 'opening') {
      for (const l of d.lines)
        check(
          l.net === ratio(l.price, l.q, Q) &&
            d.movements.find((m) => m.itemId === l.itemId)?.value === l.net,
          'Opening valuation mismatch.',
        );
    }
    if (d.type === 'production') {
      check(
        d.cost === -d.movements.filter((m) => m.q < 0).reduce((a, m) => a + m.value, 0) &&
          d.cost === d.total,
        'Batch cost mismatch.',
      );
      check(
        Array.isArray(d.consumption) && d.consumption.length === d.movements.length - 1,
        'Missing consumption snapshot.',
      );
      for (const l of d.consumption) {
        const m = d.movements.find((m) => m.itemId === l.itemId && m.q < 0);
        check(m && l.q === -m.q && l.cost === -m.value, 'Consumption snapshot mismatch.');
      }
    }
    if (['wastage', 'adjustment'].includes(d.type))
      check(
        d.cost === d.total &&
          d.lines.every(
            (l) => l.net === Math.abs(d.movements.find((m) => m.itemId === l.itemId).value),
          ),
        'Stock adjustment value mismatch.',
      );
    if (['sale', 'receipt'].includes(d.type)) due.set(d.id, d.total - d.paid);
    if (['receipt', 'saleReturn', 'purchaseReturn'].includes(d.type)) {
      for (const l of d.lines) {
        const orig = source.lines.find((x) => l.itemId === x.itemId),
          key = source.id + ':' + d.type + ':' + l.itemId,
          prev = used.get(key) || 0;
        check(l.offsetQ === prev, 'Conflicting or missing partial-quantity history.');
        check(
          l.net === portion(orig.net, prev, l.q, orig.q) && l.price === orig.price,
          'Incorrect receipt or return credit.',
        );
        used.set(key, prev + l.q);
        if (d.type === 'receipt')
          check(
            d.movements.find((m) => m.itemId === l.itemId)?.value === l.net && l.cost === l.net,
            'Receipt carrying cost mismatch.',
          );
        if (d.type === 'saleReturn') {
          check(d.mode === source.mode, 'Return uses the wrong consumption mode.');
          const original = source.movements.filter((m) => m.forItem === l.itemId);
          const returns = d.movements.filter((m) => m.forItem === l.itemId);
          let cost = 0;
          for (const m of original) {
            const q = portion(-m.q, prev, l.q, orig.q),
              v = portion(-m.value, prev, l.q, orig.q);
            if (!q) {
              check(v === 0, 'Unrepresentable return amount.');
              continue;
            }
            const back = returns.find((z) => z.itemId === m.itemId);
            check(
              back && back.q === q && back.value === v,
              'Return does not reverse original stock and cost.',
            );
            cost += v;
          }
          check(
            l.cost === cost &&
              returns.every((z) => z.q > 0 && original.some((m) => m.itemId === z.itemId)),
            'Return cost or item mismatch.',
          );
        }
        if (d.type === 'purchaseReturn')
          check(
            l.cost === -d.movements.find((m) => m.itemId === l.itemId)?.value,
            'Supplier return stock value mismatch.',
          );
      }
      if (d.type.endsWith('Return')) {
        check(d.cost === d.lines.reduce((a, l) => a + l.cost, 0), 'Return cost total mismatch.');
        const b = due.get(source.id);
        check(
          d.paid <= Math.max(0, Math.min(d.total, d.total - b)),
          'Refund exceeds original settlement.',
        );
        due.set(source.id, b - d.total + d.paid);
      }
    }
    if (d.type.endsWith('Payment') || d.type.endsWith('Refund')) {
      const refund = d.type.endsWith('Refund'),
        b = due.get(source.id);
      check(
        d.total === d.paid && d.total > 0 && d.total <= (refund ? -b : b),
        'Settlement exceeds the available balance.',
      );
      due.set(source.id, b + (refund ? d.total : -d.total));
    }
  }
  return true;
}

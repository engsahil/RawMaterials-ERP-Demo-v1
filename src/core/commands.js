import {
  Q,
  STORES,
  CURRENCIES,
  TYPES,
  PREFIX,
  id,
  need,
  text,
  norm,
  integer,
  money,
  qty,
  date,
  today,
  ratio,
  portion,
  converted,
  recipePlan,
  currentRecipes,
  get,
  indexWrite,
  usedQ,
  balance,
  related,
} from './model.js';

/** Pure command planner. Input records are never mutated. Commit the returned write set atomically. */
export function command(state, type, p = {}, requestId = id(), now = new Date().toISOString()) {
  const s = { ...state },
    changes = [],
    touched = new Set(),
    positions = new Map();
  let result;
  function put(k, row) {
    if (!touched.has(k)) {
      s[k] = [...s[k]];
      touched.add(k);
      positions.set(k, new Map(s[k].map((v, i) => [v.id, i])));
    }
    const pos = positions.get(k),
      n = pos.get(row.id);
    if (n == null) {
      pos.set(row.id, s[k].length);
      s[k].push(row);
    } else s[k][n] = row;
    indexWrite(s[k], row);
    changes.push({ store: k, row });
    return row;
  }
  function remove(k, key) {
    s[k] = s[k].filter((r) => r.id !== key);
    touched.add(k);
    changes.push({ store: k, key });
  }
  const find = (k, key, label = k) => {
    const r = get(s, k, key);
    need(r, `The selected ${label} no longer exists.`);
    return r;
  };
  const item = (key, kind) => {
    const r = find('items', key, 'item');
    need(!r.archived, 'Archived items cannot be posted.');
    need(!kind || r.kind === kind, 'This item has the wrong inventory type.');
    return r;
  };
  const requirePartner = (key, kind) => {
    const a = find('partners', key, kind);
    need(a.kind === kind, `Select a ${kind}.`);
    return a;
  };
  const unique = (k, field, value, key, filter = () => true) =>
    need(
      !s[k].some((r) => r.id !== key && filter(r) && norm(r[field]) === norm(value)),
      `This ${field === 'sku' ? 'SKU' : field === 'symbol' ? 'unit symbol' : 'name'} is already in use. Choose a different one.`,
    );
  const note = (title, detail, sourceId = '', level = 'info') =>
    put('notifications', { id: id(), title, detail, sourceId, level, read: false, createdAt: now });
  const cfg = s.settings[0];
  function lines(rows) {
    need(
      Array.isArray(rows) && rows.length > 0 && rows.length <= 200,
      'Add between 1 and 200 line items.',
    );
    need(
      new Set(rows.map((l) => l.itemId)).size === rows.length,
      'Combine duplicate items into one line.',
    );
    return rows;
  }
  function make(kind, key = requestId) {
    need(!get(s, 'documents', key), 'This transaction has already been posted.');
    const dt = date(p.date || today());
    const ref = `${PREFIX[kind]}-${key.replace(/[^\w]/g, '').slice(-7).toUpperCase()}`;
    need(
      !s.documents.some((d) => d.ref === ref),
      'Reference collision. Close and reopen this form.',
    );
    return {
      id: key,
      ref,
      type: kind,
      sequence: s.documents.reduce((n, d) => Math.max(n, d.sequence || 0), 0) + 1,
      date: dt,
      postedAt: now,
      currency: cfg.currency,
      mode: cfg.mode,
      sourceId: '',
      partnerId: '',
      partnerName: '',
      lines: [],
      movements: [],
      total: 0,
      subtotal: 0,
      discount: 0,
      paid: 0,
      cost: 0,
      notes: text(p.notes ?? '', 'Notes', 2000, true),
    };
  }
  function line(i, q, price = 0) {
    return {
      itemId: i.id,
      sku: i.sku,
      name: i.name,
      unitId: i.unitId,
      q,
      price,
      net: ratio(price, q, Q),
      cost: 0,
    };
  }
  function move(d, key, dq, amount, reason, forItem = key) {
    const i = item(key);
    integer(dq);
    need(dq !== 0, 'A stock movement cannot be zero.');
    need(
      !i.lastDate || d.date >= i.lastDate,
      `${i.name}: posting date must be on or after ${i.lastDate}.`,
    );
    need(i.q + dq >= 0, `Insufficient stock of ${i.name}. Available: ${i.q / Q} ${i.unitId}.`);
    const dv = dq < 0 ? -ratio(i.value, -dq, i.q) : integer(amount);
    need(dq < 0 || dv >= 0, 'Receipt cost cannot be negative.');
    const updated = {
      ...i,
      q: integer(i.q + dq),
      value: integer(i.value + dv),
      updatedAt: now,
      lastDate: d.date,
    };
    need(updated.value >= 0, 'Invalid stock valuation.');
    put('items', updated);
    const m = {
      id: `${d.id}:${d.movements.length}`,
      docId: d.id,
      itemId: key,
      forItem,
      q: dq,
      value: dv,
      reason,
      date: d.date,
      postedAt: now,
    };
    d.movements.push(m);
    put('ledger', m);
    if (updated.q <= i.minQ && i.q > i.minQ)
      note('Low stock', `${i.name} has reached its minimum stock level.`, d.id, 'warning');
    return Math.abs(dv);
  }
  function post(d) {
    d.total = integer(d.total);
    d.cost = integer(d.cost);
    d.status = 'posted';
    put('documents', d);
    result = d;
    note(`${TYPES[d.type]} posted`, `${d.ref}${d.partnerName ? ' · ' + d.partnerName : ''}`, d.id);
  }
  function source(kind) {
    const o = find('documents', p.sourceId, 'source transaction');
    need(o.type === kind, 'Incorrect source transaction type.');
    need((p.date || today()) >= o.date, 'The posting date cannot precede the source document.');
    need(
      !related(s, o.id).some((d) => d.date > (p.date || today())),
      'Posting date cannot precede a later receipt, return or payment on this document.',
    );
    return o;
  }
  function setParty(d, r) {
    d.partnerId = r.id;
    d.partnerName = r.name;
    d.partnerAddress = r.address || '';
  }
  if (type === 'category') {
    const old = p.id ? find('categories', p.id) : null;
    const name = text(p.name, 'Category name', 80);
    unique('categories', 'name', name, old?.id);
    result = put('categories', {
      id: old?.id || id(),
      name,
      notes: text(p.notes ?? '', 'Notes', 500, true),
      createdAt: old?.createdAt || now,
      updatedAt: now,
    });
  } else if (type === 'deleteCategory') {
    find('categories', p.id);
    need(
      !s.items.some((i) => i.categoryId === p.id),
      'Reassign the items in this category before deleting it.',
    );
    remove('categories', p.id);
  } else if (type === 'unit') {
    const symbol = text(p.symbol, 'Unit symbol', 12),
      name = text(p.name, 'Unit name', 60);
    unique('units', 'symbol', symbol);
    const base = p.baseId ? find('units', p.baseId) : null;
    const factor = base ? Number(p.factor) * base.factor : 1;
    need(
      Number.isSafeInteger(factor) && factor > 0 && factor <= 1e9,
      'Conversion must resolve to a positive whole number of smallest base units.',
    );
    const key = id();
    result = put('units', {
      id: key,
      symbol,
      name,
      dimension: base ? base.dimension : `custom:${key}`,
      factor,
    });
  } else if (type === 'partner') {
    const old = p.id ? find('partners', p.id) : null;
    const kind = old?.kind || p.kind;
    need(['supplier', 'customer'].includes(kind), 'Invalid contact type.');
    const name = text(p.name, 'Name');
    unique('partners', 'name', name, old?.id, (r) => r.kind === kind);
    const email = text(p.email ?? '', 'Email', 200, true);
    need(!email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 'Enter a valid email address.');
    result = put('partners', {
      id: old?.id || id(),
      kind,
      name,
      email,
      phone: text(p.phone ?? '', 'Phone', 60, true),
      address: text(p.address ?? '', 'Address', 500, true),
      notes: text(p.notes ?? '', 'Notes', 1500, true),
      createdAt: old?.createdAt || now,
      updatedAt: now,
    });
  } else if (type === 'item') {
    const old = p.id ? find('items', p.id) : null,
      kind = old?.kind || p.kind;
    need(['raw', 'finished'].includes(kind), 'Choose an inventory type.');
    const sku = text(p.sku, 'SKU', 50).toUpperCase(),
      name = text(p.name, 'Item name');
    unique('items', 'sku', sku, old?.id);
    find('units', p.unitId, 'unit');
    if (p.categoryId) find('categories', p.categoryId, 'category');
    if (p.supplierId) requirePartner(p.supplierId, 'supplier');
    if (old && old.unitId !== p.unitId)
      need(
        !s.documents.some((d) => d.lines.some((l) => l.itemId === old.id)) &&
          !s.recipes.some(
            (r) => r.productId === old.id || r.lines.some((l) => l.itemId === old.id),
          ) &&
          !s.ledger.some((m) => m.itemId === old.id),
        'The unit is locked by historical records.',
      );
    const i = put('items', {
      id: old?.id || id(),
      kind,
      name,
      sku,
      unitId: p.unitId,
      categoryId: p.categoryId || '',
      supplierId: p.supplierId || '',
      buyPrice: money(p.buyPrice || 0),
      sellPrice: money(p.sellPrice || 0),
      minQ: qty(p.minimum || 0, true),
      q: old?.q || 0,
      value: old?.value || 0,
      archived: old?.archived || false,
      lastDate: old?.lastDate || '',
      createdAt: old?.createdAt || now,
      updatedAt: now,
    });
    if (!old && qty(p.opening || 0, true) > 0) {
      const q = qty(p.opening);
      const d = make('opening');
      d.lines = [line(i, q, i.buyPrice)];
      d.total = d.lines[0].net;
      move(d, i.id, q, d.total, 'Opening stock');
      post(d);
    }
    result = get(s, 'items', i.id);
  } else if (type === 'retireItem') {
    const i = find('items', p.id);
    need(i.q === 0, 'Reduce stock to zero before archiving this item.');
    const used =
      s.documents.some((d) => d.lines.some((l) => l.itemId === i.id)) ||
      s.recipes.some((r) => r.productId === i.id || r.lines.some((l) => l.itemId === i.id)) ||
      s.ledger.some((m) => m.itemId === i.id);
    if (used || p.archive) result = put('items', { ...i, archived: true, updatedAt: now });
    else remove('items', i.id);
  } else if (type === 'unarchive') {
    const i = find('items', p.id);
    result = put('items', { ...i, archived: false, updatedAt: now });
  } else if (type === 'recipe') {
    const old = p.previousId ? find('recipes', p.previousId) : null;
    need(
      !old || currentRecipes(s).some((r) => r.id === old.id),
      'Edit the latest recipe revision.',
    );
    const product = item(old?.productId || p.productId, 'finished');
    const name = text(p.name || 'Standard recipe', 'Recipe name', 100);
    need(
      !currentRecipes(s).some(
        (r) => r.id !== old?.id && r.productId === product.id && norm(r.name) === norm(name),
      ),
      'This product already has a recipe with that name.',
    );
    const ls = lines(p.lines).map((l) => {
      const i = item(l.itemId, 'raw');
      return {
        itemId: i.id,
        unitId: l.unitId || i.unitId,
        inputQ: qty(l.qty),
        q: converted(s, l.qty, l.unitId || i.unitId, i.unitId),
      };
    });
    result = put('recipes', {
      id: id(),
      productId: product.id,
      name,
      yieldQ: qty(p.yield || 1),
      lines: ls,
      revision: (old?.revision || 0) + 1,
      previousId: old?.id || '',
      createdAt: now,
    });
  } else if (type === 'production') {
    need(
      cfg.mode === 'production',
      'Standalone production is unavailable in direct-consumption mode.',
    );
    const r = find('recipes', p.recipeId, 'recipe');
    need(
      currentRecipes(s).some((x) => x.id === r.id),
      'Select the current recipe revision.',
    );
    const i = item(r.productId, 'finished'),
      q = qty(p.qty),
      d = make(type);
    d.recipeId = r.id;
    d.consumption = recipePlan(s, r, q);
    for (const l of d.consumption)
      d.cost += move(d, l.itemId, -l.q, 0, 'Production consumption', i.id);
    move(d, i.id, q, d.cost, 'Production output');
    d.lines = [{ ...line(i, q), cost: d.cost, net: d.cost }];
    d.total = d.cost;
    post(d);
  } else if (type === 'order') {
    const d = make(type);
    setParty(d, requirePartner(p.partnerId, 'supplier'));
    d.lines = lines(p.lines).map((l) => line(item(l.itemId, 'raw'), qty(l.qty), money(l.price)));
    d.total = d.lines.reduce((a, l) => a + l.net, 0);
    post(d);
  } else if (type === 'receipt') {
    const o = source('order'),
      d = make(type);
    d.sourceId = o.id;
    setParty(d, requirePartner(o.partnerId, 'supplier'));
    d.lines = lines(p.lines).map((l) => {
      const original = o.lines.find((z) => z.itemId === l.itemId);
      need(original, 'Material is not on this purchase order.');
      const i = item(l.itemId, 'raw'),
        q = qty(l.qty),
        used = usedQ(s, o.id, 'receipt', i.id);
      need(q + used <= original.q, `Receipt exceeds the remaining order for ${i.name}.`);
      const net = portion(original.net, used, q, original.q);
      move(d, i.id, q, net, 'Goods received');
      return { ...line(i, q, original.price), offsetQ: used, net, cost: net };
    });
    d.total = d.lines.reduce((a, l) => a + l.net, 0);
    d.paid = money(p.paid || 0);
    need(d.paid <= d.total, 'Payment cannot exceed the receipt total.');
    post(d);
  } else if (type === 'sale') {
    const d = make(type);
    if (p.partnerId) setParty(d, requirePartner(p.partnerId, 'customer'));
    else d.partnerName = 'Walk-in customer';
    d.businessName = cfg.name;
    d.businessOwner = cfg.owner;
    d.lines = lines(p.lines).map((l) => {
      const i = item(l.itemId, 'finished'),
        q = qty(l.qty),
        out = line(i, q, money(l.price ?? i.sellPrice / 100));
      if (cfg.mode === 'direct') {
        const r = find(
          'recipes',
          l.recipeId || currentRecipes(s).find((r) => r.productId === i.id)?.id,
          'recipe',
        );
        need(
          r.productId === i.id && currentRecipes(s).some((x) => x.id === r.id),
          'Select a current recipe for this product.',
        );
        out.recipeId = r.id;
        for (const m of recipePlan(s, r, q))
          out.cost += move(d, m.itemId, -m.q, 0, 'Direct sale consumption', i.id);
      } else out.cost = move(d, i.id, -q, 0, 'Product sold');
      return out;
    });
    d.subtotal = d.lines.reduce((a, l) => a + l.net, 0);
    d.discount = money(p.discount || 0);
    need(d.discount <= d.subtotal, 'Discount cannot exceed the subtotal.');
    let before = 0;
    d.lines = d.lines.map((l) => {
      const discount = d.subtotal ? portion(d.discount, before, l.net, d.subtotal) : 0;
      before += l.net;
      return { ...l, net: l.net - discount, discount };
    });
    d.total = d.subtotal - d.discount;
    d.cost = d.lines.reduce((a, l) => a + l.cost, 0);
    d.paid = p.paid === '' || p.paid == null ? d.total : money(p.paid);
    need(d.paid <= d.total, 'Payment cannot exceed the invoice total.');
    need(d.partnerId || d.paid === d.total, 'Select a customer for a sale on credit.');
    post(d);
  } else if (type === 'saleReturn' || type === 'purchaseReturn') {
    const sale = type === 'saleReturn',
      o = source(sale ? 'sale' : 'receipt'),
      d = make(type);
    d.sourceId = o.id;
    d.partnerId = o.partnerId;
    d.partnerName = o.partnerName;
    d.mode = o.mode;
    d.lines = lines(p.lines).map((l) => {
      const orig = o.lines.find((z) => z.itemId === l.itemId);
      need(orig, 'Item is not on the source document.');
      const i = item(l.itemId),
        q = qty(l.qty),
        used = usedQ(s, o.id, type, i.id);
      need(used + q <= orig.q, `Return exceeds the unreturned quantity of ${i.name}.`);
      const net = portion(orig.net, used, q, orig.q);
      let cost = 0;
      if (sale) {
        for (const m of o.movements.filter((m) => m.forItem === i.id)) {
          const restoreQ = portion(-m.q, used, q, orig.q);
          const v = portion(-m.value, used, q, orig.q);
          need(restoreQ > 0 || v === 0, 'Return a larger quantity to preserve unit precision.');
          if (restoreQ) cost += move(d, m.itemId, restoreQ, v, 'Sale returned', i.id);
        }
      } else cost = move(d, i.id, -q, 0, 'Returned to supplier');
      return { ...line(i, q, orig.price), offsetQ: used, net, cost };
    });
    d.total = d.lines.reduce((a, l) => a + l.net, 0);
    d.cost = d.lines.reduce((a, l) => a + l.cost, 0);
    const maxRefund = Math.max(0, Math.min(d.total, d.total - balance(s, o)));
    d.paid = p.refund == null || p.refund === '' ? maxRefund : money(p.refund);
    need(d.paid <= maxRefund, 'Refund exceeds the amount paid after applying outstanding credit.');
    post(d);
  } else if (type === 'customerPayment' || type === 'supplierPayment') {
    const o = source(type === 'customerPayment' ? 'sale' : 'receipt'),
      d = make(type);
    d.total = money(p.amount);
    need(
      d.total > 0 && d.total <= balance(s, o),
      'Payment must be positive and cannot exceed the outstanding balance.',
    );
    d.sourceId = o.id;
    d.partnerId = o.partnerId;
    d.partnerName = o.partnerName;
    d.paid = d.total;
    post(d);
  } else if (type === 'customerRefund' || type === 'supplierRefund') {
    const o = source(type === 'customerRefund' ? 'sale' : 'receipt'),
      d = make(type);
    d.total = money(p.amount);
    need(
      d.total > 0 && d.total <= -balance(s, o),
      'Refund must be positive and cannot exceed the available credit.',
    );
    d.sourceId = o.id;
    d.partnerId = o.partnerId;
    d.partnerName = o.partnerName;
    d.paid = d.total;
    post(d);
  } else if (type === 'wastage' || type === 'adjustment') {
    const i = item(p.itemId),
      q = qty(p.qty),
      d = make(type);
    d.reason = text(p.reason, 'Reason', 350);
    const add = type === 'adjustment' && p.direction === 'in';
    const cost = move(
      d,
      i.id,
      add ? q : -q,
      add ? ratio(money(p.price ?? 0), q, Q) : 0,
      add ? 'Adjustment in' : type === 'wastage' ? 'Wastage' : 'Adjustment out',
    );
    d.lines = [{ ...line(i, q), net: cost, cost }];
    d.total = d.cost = cost;
    post(d);
  } else if (type === 'settings') {
    const n = { ...cfg };
    if (p.name != null) n.name = text(p.name, 'Business name');
    if (p.owner != null) n.owner = text(p.owner, 'Owner name');
    if (p.currency != null) {
      need(CURRENCIES.includes(p.currency), 'Unsupported currency.');
      need(
        p.currency === cfg.currency || (!s.documents.length && !s.items.length),
        'Currency is locked after prices or transactions are recorded. No currency conversion is performed.',
      );
      n.currency = p.currency;
    }
    if (p.mode != null) {
      need(['direct', 'production'].includes(p.mode), 'Invalid consumption mode.');
      n.mode = p.mode;
    }
    if (p.period != null) {
      need(['30', 'week', 'month', 'year', 'all'].includes(p.period), 'Invalid dashboard period.');
      n.period = p.period;
    }
    if (p.compact != null) n.compact = Boolean(p.compact);
    result = put('settings', n);
  } else if (type === 'license') {
    result = put('settings', { ...cfg, license: p.license || null, licenseActive: !!p.active });
  } else if (type === 'readNotifications') {
    for (const n of s.notifications)
      if (!n.read && (!p.id || n.id === p.id)) put('notifications', { ...n, read: true });
  } else throw Error('Unknown operation.');
  return { next: s, changes, result };
}

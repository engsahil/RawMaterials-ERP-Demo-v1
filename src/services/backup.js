import { auditHistory } from '../core/audit.js';
import {
  STORES,
  VERSION,
  CURRENCIES,
  TYPES,
  Q,
  need,
  norm,
  integer,
  ratio,
  portion,
  today,
} from '../core/model.js';
export function canonical(v) {
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  if (v !== null && typeof v === 'object')
    return (
      '{' +
      Object.keys(v)
        .sort()
        .map((k) => JSON.stringify(k) + ':' + canonical(v[k]))
        .join(',') +
      '}'
    );
  return JSON.stringify(v);
}
async function checksum(v) {
  return [
    ...new Uint8Array(
      await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical(v))),
    ),
  ]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
const sorted = (s) =>
  Object.fromEntries(STORES.map((k) => [k, [...s[k]].sort((a, b) => a.id.localeCompare(b.id))]));
export async function exportBackup(data) {
  const payload = {
    format: 'servixa',
    schemaVersion: 1,
    appVersion: VERSION,
    exportedAt: new Date().toISOString(),
    data: sorted(data),
  };
  return {
    ...payload,
    integrity: {
      algorithm: 'SHA-256',
      counts: Object.fromEntries(STORES.map((k) => [k, data[k].length])),
      checksum: await checksum(payload),
    },
  };
}
export async function verifyBackup(file) {
  need(file && file.format === 'servixa', 'Not a Servixa business backup.');
  need(
    file.schemaVersion === 1 && file.appVersion === VERSION,
    'Unsupported backup version. Use a compatible Servixa release.',
  );
  need(validTime(file.exportedAt), 'Invalid export timestamp.');
  need(file.integrity?.algorithm === 'SHA-256', 'Missing integrity metadata.');
  const { integrity, ...payload } = file;
  need(
    (await checksum(payload)) === integrity.checksum,
    'Checksum mismatch. This backup is damaged or has been changed.',
  );
  const counts = validateData(file.data);
  need(
    STORES.every((k) => counts[k] === integrity.counts?.[k]),
    'Backup record counts do not match.',
  );
  return counts;
}
const validTime = (v) => typeof v === 'string' && Number.isFinite(Date.parse(v));
const validDay = (v) =>
  typeof v === 'string' &&
  /^\d{4}-\d\d-\d\d$/.test(v) &&
  validTime(v + 'T12:00Z') &&
  new Date(v + 'T12:00Z').toISOString().slice(0, 10) === v;
export function validateData(s) {
  need(
    s && typeof s === 'object' && Object.keys(s).length === STORES.length,
    'Invalid or missing data sections.',
  );
  const maps = {},
    counts = {};
  for (const k of STORES) {
    need(Array.isArray(s[k]) && s[k].length <= 500000, `Invalid ${k} section.`);
    maps[k] = new Map();
    for (const r of s[k]) {
      need(r && typeof r.id === 'string' && /^[\w:.\-]{1,140}$/.test(r.id), `Invalid ID in ${k}.`);
      need(!maps[k].has(r.id), `Duplicate ID in ${k}: ${r.id}.`);
      maps[k].set(r.id, r);
    }
    counts[k] = s[k].length;
  }
  const ref = (k, key) => {
    need(maps[k].has(key), `Missing ${k} reference: ${String(key).slice(0, 100)}.`);
    return maps[k].get(key);
  };
  const str = (v, max = 200) =>
    need(
      typeof v === 'string' && v.trim().length > 0 && v.length <= max,
      'Invalid required text field.',
    );
  const num = (v, positive = false) => {
    integer(v, 'Invalid numeric field.');
    need(positive ? v > 0 : v >= 0, 'Invalid negative or zero quantity.');
  };
  const optional = (v, max = 2000) =>
    need(typeof v === 'string' && v.length <= max, 'Invalid optional text field.');
  const unique = (ls, key, msg) => {
    const seen = new Set();
    for (const r of ls) {
      const n = key(r);
      need(!seen.has(n), msg);
      seen.add(n);
    }
  };
  need(
    s.settings.length === 1 && s.settings[0].id === 'business',
    'A single business profile is required.',
  );
  const cfg = s.settings[0];
  str(cfg.name);
  str(cfg.businessId);
  need(
    validTime(cfg.createdAt) &&
      (!cfg.period || ['30', 'week', 'month', 'year', 'all'].includes(cfg.period)) &&
      typeof cfg.licenseActive === 'boolean',
    'Invalid workspace metadata or preferences.',
  );
  need(
    typeof cfg.owner === 'string' &&
      CURRENCIES.includes(cfg.currency) &&
      ['production', 'direct'].includes(cfg.mode) &&
      typeof cfg.compact === 'boolean',
    'Invalid workspace configuration.',
  );
  unique(s.units, (r) => norm(r.symbol), 'Duplicate unit symbol.');
  for (const u of s.units) {
    str(u.name);
    str(u.symbol, 12);
    str(u.dimension);
    num(u.factor, true);
  }
  unique(s.categories, (r) => norm(r.name), 'Duplicate normalized category name.');
  for (const c of s.categories) {
    str(c.name);
    optional(c.notes, 500);
    need(validTime(c.createdAt) && validTime(c.updatedAt), 'Invalid category timestamps.');
  }
  unique(s.partners, (r) => r.kind + ':' + norm(r.name), 'Duplicate partner name.');
  for (const p of s.partners) {
    str(p.name);
    for (const k of ['email', 'address', 'phone', 'notes']) optional(p[k]);
    need(
      ['supplier', 'customer'].includes(p.kind) && validTime(p.createdAt) && validTime(p.updatedAt),
      'Invalid contact record.',
    );
  }
  unique(s.items, (r) => norm(r.sku), 'Duplicate SKU in backup.');
  for (const i of s.items) {
    str(i.sku, 50);
    str(i.name);
    ref('units', i.unitId);
    need(
      ['raw', 'finished'].includes(i.kind) &&
        typeof i.archived === 'boolean' &&
        validTime(i.createdAt) &&
        validTime(i.updatedAt),
      'Invalid item record.',
    );
    if (i.categoryId) ref('categories', i.categoryId);
    if (i.supplierId)
      need(ref('partners', i.supplierId).kind === 'supplier', 'Invalid material supplier.');
    for (const k of ['q', 'value', 'buyPrice', 'sellPrice', 'minQ']) num(i[k]);
    need(i.q !== 0 || i.value === 0, 'Zero-stock item has a nonzero carrying value.');
  }
  const revisions = new Set();
  for (const r of s.recipes) {
    str(r.name);
    need(validTime(r.createdAt), 'Invalid recipe timestamp.');
    need(ref('items', r.productId).kind === 'finished', 'Invalid recipe product.');
    num(r.yieldQ, true);
    num(r.revision, true);
    need(
      Array.isArray(r.lines) && r.lines.length > 0 && r.lines.length <= 200,
      'Invalid recipe lines.',
    );
    unique(r.lines, (l) => l.itemId, 'Duplicate material in recipe.');
    for (const l of r.lines) {
      const m = ref('items', l.itemId),
        u = ref('units', l.unitId),
        base = ref('units', m.unitId);
      need(m.kind === 'raw' && u.dimension === base.dimension, 'Incompatible recipe units.');
      num(l.q, true);
      num(l.inputQ, true);
      need(
        BigInt(l.q) * BigInt(base.factor) === BigInt(l.inputQ) * BigInt(u.factor),
        'Recipe conversion mismatch.',
      );
    }
    if (r.previousId) {
      const old = ref('recipes', r.previousId);
      need(
        old.productId === r.productId && old.revision === r.revision - 1 && !revisions.has(old.id),
        'Invalid or branched recipe revision.',
      );
      revisions.add(old.id);
    } else need(r.revision === 1, 'Missing previous recipe revision.');
  }
  unique(s.documents, (d) => d.ref, 'Duplicate transaction reference.');
  const expected = new Map(),
    balances = new Map(),
    used = new Map();
  for (const d of s.documents) {
    need(
      Object.hasOwn(TYPES, d.type) &&
        validDay(d.date) &&
        validTime(d.postedAt) &&
        d.currency === cfg.currency,
      'Invalid document type, date or currency.',
    );
    str(d.ref);
    optional(d.notes);
    optional(d.partnerName);
    if (d.reason !== undefined) str(d.reason, 350);
    if (d.businessName !== undefined) str(d.businessName);
    if (d.partnerAddress !== undefined) optional(d.partnerAddress, 500);
    need(
      ['production', 'direct'].includes(d.mode) &&
        Array.isArray(d.lines) &&
        Array.isArray(d.movements),
      'Invalid document format.',
    );
    for (const k of ['total', 'cost', 'subtotal', 'discount', 'paid']) num(d[k]);
    const isPayment = d.type.endsWith('Payment') || d.type.endsWith('Refund');
    need(
      isPayment ? d.lines.length === 0 : d.lines.length > 0,
      'Missing or unexpected document lines.',
    );
    unique(d.lines, (l) => l.itemId, 'Duplicate transaction line.');
    for (const l of d.lines) {
      const i = ref('items', l.itemId);
      ref('units', l.unitId);
      need(i.unitId === l.unitId, 'Document unit mismatch.');
      num(l.q, true);
      num(l.price);
      num(l.net);
      num(l.cost);
      str(l.name);
      str(l.sku);
      if (l.recipeId) need(ref('recipes', l.recipeId).productId === i.id, 'Invalid sale recipe.');
    }
    if (d.partnerId) {
      const p = ref('partners', d.partnerId);
      need(
        p.kind ===
          (['order', 'receipt', 'purchaseReturn', 'supplierPayment', 'supplierRefund'].includes(
            d.type,
          )
            ? 'supplier'
            : 'customer'),
        'Incorrect document partner type.',
      );
    }
    if (
      ['order', 'receipt', 'purchaseReturn', 'supplierPayment', 'supplierRefund'].includes(d.type)
    )
      need(d.partnerId, 'Supplier is required.');
    if (d.recipeId)
      need(
        ref('recipes', d.recipeId).productId === d.lines[0]?.itemId,
        'Invalid production recipe.',
      );
    if (d.type === 'production')
      need(d.recipeId && d.mode === 'production', 'Invalid batch record.');
    if (!isPayment)
      need(d.total === d.lines.reduce((a, l) => a + l.net, 0), 'Document totals do not reconcile.');
    need(d.paid <= d.total, 'Payment exceeds document total.');
    if (d.type === 'sale') {
      need(
        d.total === d.subtotal - d.discount &&
          d.subtotal === d.lines.reduce((a, l) => a + ratio(l.price, l.q, Q), 0),
        'Invoice totals do not reconcile.',
      );
      need(d.cost === d.lines.reduce((a, l) => a + l.cost, 0), 'Invoice cost mismatch.');
    }
    const sourceType = {
      receipt: 'order',
      saleReturn: 'sale',
      purchaseReturn: 'receipt',
      customerPayment: 'sale',
      supplierPayment: 'receipt',
      customerRefund: 'sale',
      supplierRefund: 'receipt',
    }[d.type];
    if (sourceType) {
      const src = ref('documents', d.sourceId);
      need(
        src.type === sourceType && src.date <= d.date && src.partnerId === d.partnerId,
        'Invalid source document relationship.',
      );
      for (const l of d.lines) {
        const original = src.lines.find((x) => x.itemId === l.itemId);
        need(original, 'Source line is missing.');
        const key = src.id + ':' + d.type + ':' + l.itemId;
        const n = (used.get(key) || 0) + l.q;
        need(n <= original.q, 'Received or returned quantity exceeds the source.');
        used.set(key, n);
      }
    } else need(!d.sourceId, 'Unexpected source reference.');
    const effects = new Map();
    for (let j = 0; j < d.movements.length; j++) {
      const m = d.movements[j];
      need(
        m.id === `${d.id}:${j}` &&
          m.docId === d.id &&
          m.date === d.date &&
          m.postedAt === d.postedAt,
        'Stock movement is not linked to its document.',
      );
      const i = ref('items', m.itemId);
      ref('items', m.forItem);
      str(m.reason, 100);
      need(
        d.lines.some((l) => l.itemId === m.forItem),
        'Movement is not assigned to a document line.',
      );
      integer(m.q);
      integer(m.value);
      need(m.q !== 0 && (m.q > 0 ? m.value >= 0 : m.value <= 0), 'Invalid stock movement sign.');
      need(!expected.has(m.id), 'Duplicate movement.');
      expected.set(m.id, m);
      const b = balances.get(i.id) || [0, 0, ''];
      b[0] += m.q;
      b[1] += m.value;
      b[2] = b[2] > m.date ? b[2] : m.date;
      balances.set(i.id, b);
      effects.set(i.id, (effects.get(i.id) || 0) + m.q);
    }
    if (
      ['order', 'customerPayment', 'supplierPayment', 'customerRefund', 'supplierRefund'].includes(
        d.type,
      )
    )
      need(d.movements.length === 0, 'Unexpected inventory movement.');
    if (
      ['opening', 'receipt', 'purchaseReturn', 'wastage', 'adjustment'].includes(d.type) ||
      (d.type === 'sale' && d.mode === 'production')
    ) {
      need(d.movements.length === d.lines.length, 'Stock movement count mismatch.');
      for (const l of d.lines) {
        const positive = ['opening', 'receipt'].includes(d.type);
        const q = effects.get(l.itemId);
        need(
          d.type === 'adjustment' ? Math.abs(q) === l.q : q === (positive ? l.q : -l.q),
          'Stock movement quantity mismatch.',
        );
      }
    }
    if (d.type === 'production') {
      const r = ref('recipes', d.recipeId);
      need(
        d.lines.length === 1 &&
          d.movements.length === r.lines.length + 1 &&
          effects.get(r.productId) === d.lines[0].q,
        'Batch output does not reconcile.',
      );
      for (const l of r.lines)
        need(
          effects.get(l.itemId) === -ratio(l.q, d.lines[0].q, r.yieldQ),
          'Batch consumption mismatch.',
        );
      need(
        d.movements.reduce((a, m) => a + m.value, 0) === 0,
        'Production value is not conserved.',
      );
    }
    if (d.type === 'sale' && d.mode === 'direct') {
      for (const l of d.lines) {
        const r = ref('recipes', l.recipeId),
          ms = d.movements.filter((m) => m.forItem === l.itemId);
        need(
          ms.length === r.lines.length &&
            r.lines.every((v) =>
              ms.some((m) => m.itemId === v.itemId && m.q === -ratio(v.q, l.q, r.yieldQ)),
            ),
          'Direct-sale consumption mismatch.',
        );
      }
    }
  }
  need(expected.size === s.ledger.length, 'Missing or extra stock ledger entries.');
  for (const l of s.ledger)
    need(
      expected.has(l.id) && canonical(l) === canonical(expected.get(l.id)),
      'Ledger differs from the source transaction.',
    );
  for (const i of s.items) {
    const b = balances.get(i.id) || [0, 0, ''];
    need(
      i.q === b[0] && i.value === b[1] && i.lastDate === b[2],
      `Stock does not reconcile for ${i.sku}.`,
    );
  }
  for (const n of s.notifications) {
    str(n.title);
    need(
      typeof n.detail === 'string' && validTime(n.createdAt) && typeof n.read === 'boolean',
      'Invalid notification.',
    );
    if (n.sourceId) ref('documents', n.sourceId);
  }
  auditHistory(s);
  return counts;
}
const equal = (a, b) => canonical(a) === canonical(b);
/** Permitted aliases are mapped before reference validation. Ambiguity aborts the entire merge. */
export function mergeData(local, incoming) {
  const add = structuredClone(incoming),
    merged = structuredClone(local);
  let identical = 0,
    inserted = 0,
    mapped = 0;
  need(
    local.settings[0].currency === add.settings[0].currency,
    'Cannot merge different currencies. Use a separate installation or replace.',
  );
  const aliases = { units: new Map(), categories: new Map(), partners: new Map() };
  for (const k of ['units', 'categories', 'partners']) {
    for (const r of add[k]) {
      if (local[k].some((o) => o.id === r.id)) continue;
      const alias = local[k].find(
        (o) =>
          o.id !== r.id &&
          (k === 'units'
            ? norm(o.symbol) === norm(r.symbol)
            : norm(o.name) === norm(r.name) && (k !== 'partners' || o.kind === r.kind)),
      );
      if (alias) {
        const keys =
          k === 'units'
            ? ['dimension', 'factor', 'name']
            : k === 'categories'
              ? ['notes']
              : ['email', 'phone', 'address', 'notes'];
        need(
          keys.every((f) => (alias[f] || '') === (r[f] || '')),
          `Conflicting ${k} records: ${r.name}.`,
        );
        aliases[k].set(r.id, alias.id);
        mapped++;
      }
    }
    add[k] = add[k].filter((r) => !aliases[k].has(r.id));
  }
  const alias = (k, v) => aliases[k].get(v) || v;
  for (const i of add.items) {
    i.unitId = alias('units', i.unitId);
    i.categoryId = alias('categories', i.categoryId);
    i.supplierId = alias('partners', i.supplierId);
  }
  for (const r of add.recipes) for (const l of r.lines) l.unitId = alias('units', l.unitId);
  for (const d of add.documents) {
    d.partnerId = alias('partners', d.partnerId);
    for (const l of [...d.lines, ...(d.consumption || [])]) l.unitId = alias('units', l.unitId);
  }
  for (const k of STORES.filter((k) => k !== 'settings')) {
    const map = new Map(merged[k].map((r) => [r.id, r]));
    for (const r of add[k]) {
      const o = map.get(r.id);
      if (o) {
        let a = { ...o },
          b = { ...r };
        if (k === 'items') {
          for (const f of ['q', 'value', 'lastDate', 'updatedAt']) {
            delete a[f];
            delete b[f];
          }
          o.updatedAt = o.updatedAt > r.updatedAt ? o.updatedAt : r.updatedAt;
        }
        if (k === 'notifications') {
          o.read = o.read || r.read;
          delete a.read;
          delete b.read;
        }
        need(equal(a, b), `Conflicting ${k} ID ${r.id}. Nothing was merged.`);
        identical++;
        continue;
      }
      merged[k].push(r);
      map.set(r.id, r);
      inserted++;
    }
  }
  const histories = (rows) => {
    const out = new Map();
    for (const m of rows) {
      if (!out.has(m.itemId)) out.set(m.itemId, new Set());
      out.get(m.itemId).add(m.id);
    }
    return out;
  };
  const localHistory = histories(local.ledger),
    incomingHistory = histories(incoming.ledger);
  for (const [key, a] of localHistory) {
    const b = incomingHistory.get(key);
    if (b)
      need(
        !([...a].some((k) => !b.has(k)) && [...b].some((k) => !a.has(k))),
        `Divergent stock history for ${local.items.find((i) => i.id === key)?.sku}. Use an authoritative backup instead of combining competing stock issues.`,
      );
  }
  const bs = new Map(merged.items.map((i) => [i.id, i]));
  for (const i of merged.items) {
    i.q = 0;
    i.value = 0;
    i.lastDate = '';
  }
  for (const m of merged.ledger) {
    const i = bs.get(m.itemId);
    need(i, 'Missing item in merged ledger.');
    i.q = integer(i.q + m.q);
    i.value = integer(i.value + m.value);
    if (m.date > i.lastDate) i.lastDate = m.date;
  }
  validateData(merged);
  return { data: merged, summary: { inserted, identical, mapped } };
}
export async function prepareImport(file, local, mode) {
  await verifyBackup(file);
  return mode === 'merge'
    ? mergeData(local, file.data)
    : {
        data: file.data,
        summary: {
          inserted: STORES.reduce((v, k) => v + file.data[k].length, 0),
          identical: 0,
          mapped: 0,
        },
      };
}

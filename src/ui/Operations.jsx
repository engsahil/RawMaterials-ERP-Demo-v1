import React, { useState, useMemo } from 'react';
import {
  useApp,
  Icon,
  Button,
  IconButton,
  PageHead,
  Select,
  Empty,
  Table,
  Badge,
  fmtDate,
  fmtQ,
  SearchBox,
  Field,
  Modal,
  Form,
  Tabs,
  InlineNote,
  PanelHead,
} from './common.jsx';
import {
  Q,
  asNumber,
  get,
  moneyFormat,
  currentRecipes,
  recipePlan,
  balance,
  TYPES,
  qty,
  money,
  ratio,
  portion,
  usedQ,
  docStatus,
  today,
} from '../core/model.js';
import { DocumentTable, docIcon } from './Dashboard.jsx';
export function SummaryStrip({ items }) {
  return (
    <div className="summary-strip">
      {items.map(([label, value, icon]) => (
        <div key={label}>
          <span className="summary-icon">
            <Icon name={icon} />
          </span>
          <div>
            <small>{label}</small>
            <b>{value}</b>
          </div>
        </div>
      ))}
    </div>
  );
}
function RequiredSetup({ title, detail, action, target, params = {} }) {
  const { open, close } = useApp();
  return (
    <Modal title={title} onClose={close}>
      <div className="detail-body">
        <Empty
          icon="list"
          title={detail}
          detail="Create the required record first, then return to this transaction."
        >
          <Button variant="primary" icon="plus" onClick={() => open(target, params)}>
            {action}
          </Button>
        </Empty>
      </div>
    </Modal>
  );
}
const options = (data, kind) => data.items.filter((i) => !i.archived && i.kind === kind);
const symbol = (s, u) => get(s, 'units', u)?.symbol || u;
const cost = (data, r) => {
  try {
    return recipePlan(data, r, r.yieldQ).reduce((a, l) => a + l.cost, 0);
  } catch {
    return null;
  }
};
export function Recipes() {
  const { data, open } = useApp(),
    [q, setQ] = useState(''),
    [versions, setVersions] = useState('current'),
    cur = data.settings[0].currency;
  const list = versions === 'current' ? currentRecipes(data) : data.recipes;
  return (
    <>
      <PageHead
        title="Recipes / BOM"
        description="Versioned recipes, material requirements and production costs."
      >
        <Button variant="primary" icon="plus" onClick={() => open('recipe')}>
          Create recipe
        </Button>
      </PageHead>
      <section className="panel">
        <div className="table-tools">
          <SearchBox value={q} onChange={setQ} placeholder="Search recipes or products…" />
          <Select
            aria-label="Recipe versions"
            value={versions}
            onChange={(e) => setVersions(e.target.value)}
          >
            <option value="current">Current recipes</option>
            <option value="all">All revisions</option>
          </Select>
        </div>
        <Table
          rows={list.filter((r) =>
            `${r.name} ${get(data, 'items', r.productId)?.name}`
              .toLowerCase()
              .includes(q.toLowerCase()),
          )}
          onRow={(r) => open('recipeDetail', { id: r.id }, false)}
          columns={[
            {
              key: 'name',
              label: 'Recipe',
              sortable: true,
              render: (r) => (
                <span className="cell-icon">
                  <Icon name="recipes" />
                  {r.name}
                </span>
              ),
            },
            {
              key: 'product',
              label: 'Finished product',
              render: (r) => get(data, 'items', r.productId).name,
            },
            {
              key: 'revision',
              label: 'Revision',
              render: (r) => <Badge tone="neutral">v{r.revision}</Badge>,
            },
            {
              key: 'yieldQ',
              label: 'Batch yield',
              align: 'right',
              render: (r) =>
                `${fmtQ(r.yieldQ)} ${symbol(data, get(data, 'items', r.productId).unitId)}`,
            },
            { key: 'materials', label: 'Materials', align: 'right', render: (r) => r.lines.length },
            {
              key: 'cost',
              label: 'Estimated cost',
              align: 'right',
              render: (r) =>
                cost(data, r) == null ? 'Unavailable' : moneyFormat(cost(data, r), cur),
            },
          ]}
          empty={
            !list.length ? (
              <Empty
                icon="recipes"
                title="No recipes yet"
                detail="Link raw materials to a finished product with a bill of materials."
              />
            ) : undefined
          }
        />
      </section>
    </>
  );
}
function LineEditor({ rows, setRows, kind, mode, recipe = false }) {
  const { data } = useApp();
  const items = options(data, kind),
    update = (idx, patch) => setRows(rows.map((l, j) => (idx === j ? { ...l, ...patch } : l)));
  return (
    <div className="line-editor">
      <div className="form-section-title">
        <h3>{recipe ? 'Required materials' : kind === 'finished' ? 'Products' : 'Materials'}</h3>
        <span>
          {rows.length} {rows.length === 1 ? 'line' : 'lines'}
        </span>
      </div>
      {rows.map((l, idx) => {
        const i = get(data, 'items', l.itemId),
          u = get(data, 'units', i?.unitId),
          rs = currentRecipes(data).filter((r) => r.productId === i?.id);
        return (
          <div className="entry-line" key={l.key}>
            <div className="entry-line-main">
              <label className="field item-select">
                <span>{kind === 'raw' ? 'Material' : 'Product'}</span>
                <Select
                  aria-label={`${kind === 'raw' ? 'Material' : 'Product'} ${idx + 1}`}
                  required
                  value={l.itemId}
                  onChange={(e) => {
                    const it = get(data, 'items', e.target.value);
                    update(idx, {
                      itemId: it?.id || '',
                      unitId: it?.unitId || '',
                      price: it ? (kind === 'raw' ? it.buyPrice : it.sellPrice) / 100 : 0,
                      recipeId: currentRecipes(data).find((r) => r.productId === it?.id)?.id || '',
                    });
                  }}
                >
                  <option value="">Select {kind === 'raw' ? 'material' : 'product'}</option>
                  {items.map((i) => (
                    <option
                      key={i.id}
                      value={i.id}
                      disabled={rows.some((z, j) => j !== idx && z.itemId === i.id)}
                    >
                      {i.name} · {i.sku}
                    </option>
                  ))}
                </Select>
              </label>
              <Field label={`Quantity${!recipe && u ? ' (' + u.symbol + ')' : ''}`}>
                <input
                  aria-label={`Line ${idx + 1} quantity`}
                  type="number"
                  min="0.000001"
                  step="0.000001"
                  required
                  value={l.qty}
                  onChange={(e) => update(idx, { qty: e.target.value })}
                />
              </Field>
              {recipe ? (
                <Field label="Unit">
                  <Select
                    required
                    value={l.unitId}
                    onChange={(e) => update(idx, { unitId: e.target.value })}
                  >
                    {!u && <option value="">Unit</option>}
                    {data.units
                      .filter((v) => v.dimension === u?.dimension)
                      .map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.symbol}
                        </option>
                      ))}
                  </Select>
                </Field>
              ) : (
                <Field label="Unit price">
                  <input
                    aria-label={`Line ${idx + 1} price`}
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={l.price}
                    onChange={(e) => update(idx, { price: e.target.value })}
                  />
                </Field>
              )}
              <IconButton
                icon="close"
                label={`Remove line ${idx + 1}`}
                disabled={rows.length === 1}
                onClick={() => setRows(rows.filter((_, j) => j !== idx))}
              />
            </div>
            {i && (
              <div className="line-meta">
                <span>
                  Available: {fmtQ(i.q)} {u?.symbol}
                </span>
                {!recipe && (
                  <b>
                    {moneyFormat(
                      Math.round(Number(l.price) * Number(l.qty) * 100) || 0,
                      data.settings[0].currency,
                    )}
                  </b>
                )}
              </div>
            )}
            {kind === 'finished' && mode === 'direct' && i && (
              <Field label="Fulfillment recipe">
                <Select
                  required
                  value={l.recipeId}
                  onChange={(e) => update(idx, { recipeId: e.target.value })}
                >
                  <option value="">Select recipe</option>
                  {rs.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} · v{r.revision}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
          </div>
        );
      })}
      <Button
        icon="plus"
        size="small"
        onClick={() =>
          setRows([
            ...rows,
            {
              key: crypto.randomUUID(),
              itemId: '',
              qty: '1',
              price: '0',
              unitId: '',
              recipeId: '',
            },
          ])
        }
        disabled={rows.length >= items.length || rows.length >= 200}
      >
        Add line
      </Button>
    </div>
  );
}
export function RecipeForm({ id, productId }) {
  const { data, close, submit } = useApp(),
    old = get(data, 'recipes', id);
  const [rows, setRows] = useState(
    old
      ? old.lines.map((l, j) => ({ ...l, key: j, qty: asNumber(l.inputQ) }))
      : [{ key: 0, itemId: '', qty: '1', unitId: '' }],
  );
  if (!options(data, 'finished').length)
    return (
      <RequiredSetup
        title="Create recipe"
        detail="A finished product is required"
        action="Add finished product"
        target="item"
        params={{ kind: 'finished' }}
      />
    );
  if (!options(data, 'raw').length)
    return (
      <RequiredSetup
        title="Create recipe"
        detail="Add a raw material first"
        action="Add material"
        target="item"
        params={{ kind: 'raw' }}
      />
    );
  return (
    <Modal
      title={old ? 'Revise recipe' : 'Create recipe'}
      subtitle={
        old
          ? `A new revision will preserve version ${old.revision} and its production history.`
          : undefined
      }
      onClose={close}
      wide
    >
      <Form
        onClose={close}
        submit={old ? 'Save new revision' : 'Create recipe'}
        onSave={(p) =>
          submit(
            'recipe',
            { ...p, productId: old?.productId || p.productId, previousId: old?.id, lines: rows },
            'Recipe saved.',
          )
        }
      >
        <div className="form-grid">
          <Field label="Finished product" wide>
            <Select
              name="productId"
              required
              disabled={!!old}
              defaultValue={old?.productId || productId || ''}
            >
              <option value="">Select finished product</option>
              {options(data, 'finished').map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name} · {i.sku}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Recipe name">
            <input
              name="name"
              required
              maxLength="100"
              defaultValue={old?.name || 'Standard recipe'}
            />
          </Field>
          <Field label="Batch yield (product base unit)">
            <input
              name="yield"
              type="number"
              step="0.000001"
              min="0.000001"
              required
              defaultValue={old ? asNumber(old.yieldQ) : 1}
            />
          </Field>
        </div>
        <LineEditor recipe rows={rows} setRows={setRows} kind="raw" />
      </Form>
    </Modal>
  );
}
export function RecipeDetail({ id }) {
  const { data, close, open } = useApp(),
    r = get(data, 'recipes', id),
    i = get(data, 'items', r?.productId),
    cur = data.settings[0].currency;
  if (!r || !i) return null;
  const v = cost(data, r),
    active = currentRecipes(data).some((n) => n.id === id);
  return (
    <Modal
      title={r.name}
      subtitle={`${i.name} · Revision ${r.revision} · ${active ? 'Current' : 'Historical'}`}
      onClose={close}
      wide
    >
      <div className="detail-body">
        <div className="detail-stats">
          <div>
            <small>Batch yield</small>
            <strong>
              {fmtQ(r.yieldQ)} <em>{symbol(data, i.unitId)}</em>
            </strong>
          </div>
          <div>
            <small>Recipe cost</small>
            <strong>{v == null ? 'Unavailable' : moneyFormat(v, cur)}</strong>
          </div>
          <div>
            <small>Cost per unit</small>
            <strong>{v == null ? 'Unavailable' : moneyFormat(ratio(v, Q, r.yieldQ), cur)}</strong>
          </div>
        </div>
        <Table
          rows={r.lines.map((l) => ({ ...l, id: l.itemId }))}
          footer={false}
          columns={[
            { key: 'itemId', label: 'Material', render: (l) => get(data, 'items', l.itemId).name },
            {
              key: 'inputQ',
              label: 'Recipe quantity',
              render: (l) => `${fmtQ(l.inputQ)} ${symbol(data, l.unitId)}`,
            },
            {
              key: 'q',
              label: 'Base quantity',
              render: (l) => `${fmtQ(l.q)} ${symbol(data, get(data, 'items', l.itemId).unitId)}`,
            },
            {
              key: 'available',
              label: 'Availability',
              render: (l) => (
                <Badge tone={get(data, 'items', l.itemId).q >= l.q ? 'green' : 'amber'}>
                  {get(data, 'items', l.itemId).q >= l.q ? 'Available' : 'Shortage'}
                </Badge>
              ),
            },
          ]}
        />
        <InlineNote>
          Estimate uses current carrying costs, or the reference purchase price when stock is zero.
          Posted batches retain their original costs.
        </InlineNote>
      </div>
      <footer className="modal-foot">
        <Button onClick={close}>Close</Button>
        {active && (
          <Button variant="primary" icon="edit" onClick={() => open('recipe', { id })}>
            Revise recipe
          </Button>
        )}
      </footer>
    </Modal>
  );
}
export function ProductionForm() {
  const { data, close, submit } = useApp(),
    rs = currentRecipes(data).filter((r) => !get(data, 'items', r.productId)?.archived),
    [pid, setPid] = useState(''),
    [rid, setRid] = useState(''),
    [n, setN] = useState('1');
  if (data.settings[0].mode === 'direct')
    return (
      <Modal title="Production mode" onClose={close}>
        <div className="detail-body">
          <InlineNote>
            Direct consumption is enabled. A sale consumes its recipe materials, so a separate
            production batch would double-count consumption. Change the mode in Settings to produce
            batches.
          </InlineNote>
          <Button onClick={close}>Understood</Button>
        </div>
      </Modal>
    );
  if (!rs.length)
    return (
      <RequiredSetup
        title="Run production"
        detail="Create a recipe before producing a batch"
        action="Create recipe"
        target="recipe"
      />
    );
  let plan = [],
    error = '';
  try {
    if (rid) plan = recipePlan(data, get(data, 'recipes', rid), qty(n));
  } catch (e) {
    error = e.message;
  }
  const cur = data.settings[0].currency;
  return (
    <Modal
      title="Run production"
      subtitle="Review material requirements before posting the batch."
      onClose={close}
      wide
    >
      <Form
        onClose={close}
        submit="Confirm production"
        onSave={(p) =>
          submit(
            'production',
            { ...p, recipeId: rid, qty: n },
            'Production batch posted. Stock updated.',
          )
        }
      >
        <div className="form-grid">
          <Field label="Finished product">
            <Select
              required
              value={pid}
              onChange={(e) => {
                setPid(e.target.value);
                setRid(rs.find((r) => r.productId === e.target.value)?.id || '');
              }}
            >
              <option value="">Select product</option>
              {options(data, 'finished')
                .filter((i) => rs.some((r) => r.productId === i.id))
                .map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                  </option>
                ))}
            </Select>
          </Field>
          <Field label="Recipe">
            <Select required value={rid} onChange={(e) => setRid(e.target.value)}>
              <option value="">Select recipe</option>
              {rs
                .filter((r) => r.productId === pid)
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} · v{r.revision}
                  </option>
                ))}
            </Select>
          </Field>
          <Field label="Production quantity">
            <input
              type="number"
              required
              min="0.000001"
              step="0.000001"
              value={n}
              onChange={(e) => setN(e.target.value)}
            />
          </Field>
          <DateField />
        </div>
        {error && <InlineNote tone="warning">{error}</InlineNote>}
        {plan.length > 0 && (
          <>
            <h3>Material requirements</h3>
            <Table
              rows={plan.map((l) => ({ ...l, id: l.itemId }))}
              footer={false}
              columns={[
                { key: 'name', label: 'Material' },
                {
                  key: 'q',
                  label: 'Required',
                  render: (l) => `${fmtQ(l.q)} ${symbol(data, l.unitId)}`,
                },
                {
                  key: 'available',
                  label: 'Available',
                  render: (l) => (
                    <Badge tone={l.available >= l.q ? 'green' : 'amber'}>
                      {fmtQ(l.available)} {symbol(data, l.unitId)}
                    </Badge>
                  ),
                },
                {
                  key: 'cost',
                  label: 'Cost',
                  align: 'right',
                  render: (l) => moneyFormat(l.cost, cur),
                },
              ]}
            />
            <div className="total-line">
              <span>Production cost</span>
              <strong>
                {moneyFormat(
                  plan.reduce((a, l) => a + l.cost, 0),
                  cur,
                )}
              </strong>
            </div>
          </>
        )}
        <Field label="Batch notes (optional)">
          <textarea name="notes" maxLength="2000" />
        </Field>
      </Form>
    </Modal>
  );
}
export function DateField() {
  return (
    <Field label="Posting date">
      <input name="date" type="date" required max={today()} defaultValue={today()} />
    </Field>
  );
}
export function TradeForm({ sale = false }) {
  const { data, close, submit } = useApp(),
    cfg = data.settings[0],
    kind = sale ? 'finished' : 'raw',
    partners = data.partners.filter((p) => p.kind === (sale ? 'customer' : 'supplier'));
  const [rows, setRows] = useState([{ key: 0, itemId: '', qty: '1', price: '0', recipeId: '' }]),
    [discount, setDiscount] = useState('0'),
    [paid, setPaid] = useState('');
  if (!options(data, kind).length)
    return (
      <RequiredSetup
        title={sale ? 'Record sale' : 'Create purchase order'}
        detail={`Add a ${sale ? 'finished product' : 'raw material'} first`}
        action={sale ? 'Add finished product' : 'Add material'}
        target="item"
        params={{ kind }}
      />
    );
  if (!sale && !partners.length)
    return (
      <RequiredSetup
        title="Create purchase order"
        detail="A supplier is required"
        action="Add supplier"
        target="partner"
        params={{ kind: 'supplier' }}
      />
    );
  const subtotal = rows.reduce(
      (a, l) => a + (Math.round(Number(l.qty) * Number(l.price) * 100) || 0),
      0,
    ),
    total = subtotal - (sale ? Math.round(Number(discount) * 100) : 0);
  return (
    <Modal title={sale ? 'Record sale' : 'Create purchase order'} onClose={close} wide>
      <Form
        onClose={close}
        submit={sale ? 'Post sale' : 'Create order'}
        onSave={(p) =>
          submit(
            sale ? 'sale' : 'order',
            { ...p, lines: rows, discount, paid },
            sale
              ? 'Sale posted. Invoice is ready.'
              : 'Purchase order created. Receive goods from the order.',
          )
        }
      >
        <div className="form-grid">
          <Field label={sale ? 'Customer' : 'Supplier'}>
            <Select name="partnerId" required={!sale} defaultValue="">
              <option value="">
                {sale ? 'Walk-in customer (paid in full)' : 'Select supplier'}
              </option>
              {partners.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
          <DateField />
        </div>
        <LineEditor rows={rows} setRows={setRows} kind={kind} mode={cfg.mode} />
        {sale && (
          <>
            <div className="form-grid">
              <Field label={`Discount (${cfg.currency})`}>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={discount}
                  onChange={(e) => setDiscount(e.target.value)}
                />
              </Field>
              <Field label={`Amount paid (${cfg.currency})`} hint="Leave blank for full payment.">
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder={(Math.max(0, total) / 100).toFixed(2)}
                  value={paid}
                  onChange={(e) => setPaid(e.target.value)}
                />
              </Field>
            </div>
            <div className="totals">
              <span>
                Subtotal <b>{moneyFormat(subtotal, cfg.currency)}</b>
              </span>
              <span>
                Outstanding{' '}
                <b>
                  {moneyFormat(
                    paid === '' ? 0 : Math.max(0, total - Math.round(Number(paid) * 100)),
                    cfg.currency,
                  )}
                </b>
              </span>
            </div>
          </>
        )}
        <div className="total-line">
          <span>{sale ? 'Invoice total' : 'Order total'}</span>
          <strong>{moneyFormat(total, cfg.currency)}</strong>
        </div>
        <Field label="Notes (optional)">
          <textarea name="notes" maxLength="2000" rows="2" />
        </Field>
        <InlineNote icon={sale ? 'inventory' : 'receive'}>
          {sale
            ? cfg.mode === 'direct'
              ? 'Direct consumption: posting consumes the selected recipes’ raw materials.'
              : 'Production mode: posting deducts finished-product stock only.'
            : 'Creating an order does not change inventory. Stock increases when goods are received.'}
        </InlineNote>
      </Form>
    </Modal>
  );
}
export function FulfillForm({ sourceId, kind }) {
  const { data, close, submit } = useApp(),
    o = get(data, 'documents', sourceId),
    isReceipt = kind === 'receipt',
    ls = o.lines
      .map((l) => ({ ...l, used: usedQ(data, o.id, kind, l.itemId) }))
      .filter((l) => l.q > l.used);
  const [amounts, setAmounts] = useState(
    Object.fromEntries(ls.map((l) => [l.itemId, String(asNumber(l.q - l.used))])),
  );
  let total = 0;
  for (const l of ls) {
    try {
      total += portion(l.net, l.used, qty(amounts[l.itemId], true), l.q);
    } catch {}
  }
  const maxRefund = Math.max(0, Math.min(total, total - balance(data, o)));
  return (
    <Modal
      title={
        isReceipt ? 'Receive goods' : kind === 'saleReturn' ? 'Return sale' : 'Return to supplier'
      }
      subtitle={`${o.ref} · ${o.partnerName}`}
      onClose={close}
      wide
    >
      <Form
        onClose={close}
        submit={isReceipt ? 'Confirm receipt' : 'Post return'}
        onSave={(p) =>
          submit(
            kind,
            {
              ...p,
              sourceId,
              lines: ls
                .filter((l) => Number(amounts[l.itemId]) > 0)
                .map((l) => ({ itemId: l.itemId, qty: amounts[l.itemId] })),
            },
            isReceipt
              ? 'Goods received. Inventory updated.'
              : 'Return posted. Stock and balance updated.',
          )
        }
      >
        <p className="form-hint">
          Enter the actual {isReceipt ? 'received' : 'returned'} quantities. Use zero to skip a
          line.
        </p>
        {ls.map((l) => (
          <div className="receive-line" key={l.itemId}>
            <div>
              <b>{l.name}</b>
              <small>
                {fmtQ(l.q - l.used)} {symbol(data, l.unitId)} remaining
              </small>
            </div>
            <Field label={isReceipt ? 'Receive quantity' : 'Return quantity'}>
              <input
                aria-label={`Quantity for ${l.name}`}
                type="number"
                step="0.000001"
                min="0"
                max={asNumber(l.q - l.used)}
                value={amounts[l.itemId]}
                onChange={(e) => setAmounts({ ...amounts, [l.itemId]: e.target.value })}
              />
            </Field>
          </div>
        ))}
        <div className="form-grid">
          <DateField />
          <Field
            label={isReceipt ? 'Amount paid to supplier' : 'Cash refund'}
            hint={
              isReceipt
                ? 'Unpaid amounts remain payable.'
                : 'Blank refunds the amount due after credit.'
            }
          >
            <input
              name={isReceipt ? 'paid' : 'refund'}
              type="number"
              min="0"
              step="0.01"
              max={(isReceipt ? total : maxRefund) / 100}
              defaultValue={isReceipt ? '0' : ''}
              placeholder={(maxRefund / 100).toFixed(2)}
            />
          </Field>
        </div>
        <div className="total-line">
          <span>{isReceipt ? 'Received value' : 'Return credit'}</span>
          <strong>{moneyFormat(total, o.currency)}</strong>
        </div>
        {!isReceipt && o.mode === 'direct' && kind === 'saleReturn' && (
          <InlineNote tone="warning">
            Only confirm if the original components have been recovered and are reusable. The
            recorded ingredient quantities will return to stock.
          </InlineNote>
        )}
        <Field label="Notes (optional)">
          <textarea name="notes" maxLength="2000" />
        </Field>
      </Form>
    </Modal>
  );
}
export function PaymentForm({ sourceId }) {
  const { data, close, submit } = useApp(),
    o = get(data, 'documents', sourceId),
    b = balance(data, o);
  return (
    <Modal
      title={b < 0 ? 'Refund credit' : 'Record payment'}
      subtitle={`${o.ref} · ${o.partnerName}`}
      onClose={close}
    >
      <Form
        onClose={close}
        submit={b < 0 ? 'Post refund' : 'Record payment'}
        onSave={(p) =>
          submit(
            (o.type === 'sale' ? 'customer' : 'supplier') + (b < 0 ? 'Refund' : 'Payment'),
            { ...p, sourceId },
            b < 0 ? 'Credit refunded.' : 'Payment recorded.',
          )
        }
      >
        <div className="total-line">
          <span>{b < 0 ? 'Available credit' : 'Outstanding balance'}</span>
          <strong>{moneyFormat(Math.abs(b), o.currency)}</strong>
        </div>
        <div className="form-grid">
          <Field label={b < 0 ? 'Refund amount' : 'Payment amount'}>
            <input
              required
              type="number"
              step="0.01"
              min="0.01"
              max={Math.abs(b) / 100}
              name="amount"
              defaultValue={(Math.abs(b) / 100).toFixed(2)}
            />
          </Field>
          <DateField />
        </div>
        <Field label="Payment reference / notes">
          <input name="notes" maxLength="2000" />
        </Field>
      </Form>
    </Modal>
  );
}
export function StockForm({ waste = false }) {
  const { data, close, submit } = useApp(),
    [key, setKey] = useState(''),
    [direction, setDir] = useState('out'),
    i = get(data, 'items', key);
  if (!data.items.some((i) => !i.archived))
    return (
      <RequiredSetup
        title={waste ? 'Record wastage' : 'Stock adjustment'}
        detail="Add an inventory item first"
        action="Add material"
        target="item"
        params={{ kind: 'raw' }}
      />
    );
  return (
    <Modal title={waste ? 'Record wastage' : 'Stock adjustment'} onClose={close}>
      <Form
        onClose={close}
        submit={waste ? 'Record wastage' : 'Post adjustment'}
        onSave={(p) =>
          submit(
            waste ? 'wastage' : 'adjustment',
            { ...p, itemId: key, direction },
            'Stock movement posted.',
          )
        }
      >
        <Field label="Inventory item">
          <Select required value={key} onChange={(e) => setKey(e.target.value)}>
            <option value="">Select an item</option>
            {data.items
              .filter((i) => !i.archived)
              .map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name} · {i.sku}
                </option>
              ))}
          </Select>
        </Field>
        {i && (
          <p className="form-hint">
            Available stock:{' '}
            <b>
              {fmtQ(i.q)} {symbol(data, i.unitId)}
            </b>
          </p>
        )}
        {!waste && (
          <Field label="Adjustment direction">
            <Select value={direction} onChange={(e) => setDir(e.target.value)}>
              <option value="out">Remove stock</option>
              <option value="in">Add stock</option>
            </Select>
          </Field>
        )}
        <div className="form-grid">
          <Field label="Quantity">
            <input name="qty" required min="0.000001" step="0.000001" type="number" />
          </Field>
          <DateField />
          {!waste && direction === 'in' && (
            <Field label="Unit cost" wide>
              <input
                key={key}
                required
                name="price"
                type="number"
                min="0"
                step="0.01"
                defaultValue={i ? i.buyPrice / 100 : 0}
              />
            </Field>
          )}
        </div>
        <Field label="Reason">
          <input
            name="reason"
            required
            maxLength="350"
            placeholder={
              waste ? 'e.g. Damaged during processing' : 'e.g. Physical count correction'
            }
          />
        </Field>
        <Field label="Notes (optional)">
          <textarea name="notes" maxLength="2000" />
        </Field>
      </Form>
    </Modal>
  );
}
export function DocumentDetail({ id }) {
  const { data, close, open } = useApp(),
    d = get(data, 'documents', id);
  if (!d) return null;
  const returns = d.type === 'sale' ? 'saleReturn' : 'purchaseReturn',
    isTrade = ['sale', 'receipt'].includes(d.type),
    owed = isTrade ? balance(data, d) : 0,
    hasReturn = isTrade && d.lines.some((l) => l.q > usedQ(data, d.id, returns, l.itemId));
  const src = get(data, 'documents', d.sourceId),
    linked = data.documents.filter((o) => o.sourceId === d.id);
  return (
    <Modal title={TYPES[d.type]} subtitle={d.ref} onClose={close} wide className="document-modal">
      <div className="detail-body printable">
        <div className="invoice-head">
          <div>
            <small>BUSINESS RECORD</small>
            <h2>{d.businessName || data.settings[0].name}</h2>
            <p>
              {TYPES[d.type]} · {d.ref}
            </p>
          </div>
          <Badge dot>{docStatus(data, d)}</Badge>
        </div>
        <dl className="facts">
          <dt>Posting date</dt>
          <dd>{fmtDate(d.date)}</dd>
          {d.partnerName && (
            <>
              <dt>
                {[
                  'order',
                  'receipt',
                  'purchaseReturn',
                  'supplierPayment',
                  'supplierRefund',
                ].includes(d.type)
                  ? 'Supplier'
                  : 'Customer'}
              </dt>
              <dd>{d.partnerName}</dd>
            </>
          )}
          {d.partnerAddress && (
            <>
              <dt>Address</dt>
              <dd>{d.partnerAddress}</dd>
            </>
          )}
          {src && (
            <>
              <dt>Source document</dt>
              <dd>
                <button
                  className="text-link"
                  onClick={() => open('document', { id: src.id }, false)}
                >
                  {src.ref}
                  <Icon name="external" size={13} />
                </button>
              </dd>
            </>
          )}
          {d.recipeId && (
            <>
              <dt>Recipe revision</dt>
              <dd>
                <button
                  className="text-link"
                  onClick={() => open('recipeDetail', { id: d.recipeId }, false)}
                >
                  {get(data, 'recipes', d.recipeId)?.name} · v
                  {get(data, 'recipes', d.recipeId)?.revision}
                </button>
              </dd>
            </>
          )}
          {d.reason && (
            <>
              <dt>Reason</dt>
              <dd>{d.reason}</dd>
            </>
          )}
        </dl>
        {d.lines.length > 0 && (
          <Table
            rows={d.lines.map((l) => ({ ...l, id: l.itemId }))}
            footer={false}
            columns={[
              {
                key: 'name',
                label: 'Item',
                render: (l) => (
                  <div className="stack-cell">
                    <b>{l.name}</b>
                    <small>{l.sku}</small>
                  </div>
                ),
              },
              {
                key: 'q',
                label: 'Quantity',
                align: 'right',
                render: (l) => `${fmtQ(l.q)} ${symbol(data, l.unitId)}`,
              },
              ...(['sale', 'order', 'receipt', 'saleReturn', 'purchaseReturn'].includes(d.type)
                ? [
                    {
                      key: 'price',
                      label: 'Unit price',
                      align: 'right',
                      render: (l) => moneyFormat(l.price, d.currency),
                    },
                  ]
                : []),
              {
                key: 'net',
                label: 'Amount',
                align: 'right',
                render: (l) => moneyFormat(l.net, d.currency),
              },
            ]}
          />
        )}
        <div className="totals">
          {d.type === 'sale' && (
            <>
              <span>
                Subtotal<b>{moneyFormat(d.subtotal, d.currency)}</b>
              </span>
              <span>
                Discount<b>{moneyFormat(d.discount, d.currency)}</b>
              </span>
            </>
          )}
          <span className="total-strong">
            Total<b>{moneyFormat(d.total, d.currency)}</b>
          </span>
          {isTrade && (
            <>
              <span>
                Paid at posting<b>{moneyFormat(d.paid, d.currency)}</b>
              </span>
              <span>
                Current outstanding<b>{moneyFormat(owed, d.currency)}</b>
              </span>
            </>
          )}
          {d.type.endsWith('Return') && (
            <span>
              Cash refunded<b>{moneyFormat(d.paid, d.currency)}</b>
            </span>
          )}
        </div>
        {d.notes && <p className="document-note">{d.notes}</p>}
        {d.movements.length > 0 && (
          <details className="disclosure">
            <summary>
              Stock movements <span>{d.movements.length}</span>
            </summary>
            {d.movements.map((m) => (
              <div className="movement-row" key={m.id}>
                <span>
                  {get(data, 'items', m.itemId).name}
                  <small>{m.reason}</small>
                </span>
                <b>
                  {m.q > 0 ? '+' : ''}
                  {fmtQ(m.q)} {symbol(data, get(data, 'items', m.itemId).unitId)}
                </b>
              </div>
            ))}
          </details>
        )}
        {linked.length > 0 && (
          <details className="disclosure">
            <summary>
              Linked transactions <span>{linked.length}</span>
            </summary>
            {linked.map((o) => (
              <button
                className="line-button"
                key={o.id}
                onClick={() => open('document', { id: o.id }, false)}
              >
                {o.ref} · {TYPES[o.type]}
                <b>{moneyFormat(o.total, o.currency)}</b>
              </button>
            ))}
          </details>
        )}
        <p className="audit-line">
          Posted {new Date(d.postedAt).toLocaleString()} ·{' '}
          {d.mode === 'direct' ? 'Direct consumption' : 'Production-based'}
        </p>
      </div>
      <footer className="modal-foot wrap">
        <Button icon="print" onClick={() => window.print()}>
          Print {d.type === 'sale' ? 'invoice' : 'record'}
        </Button>
        <div className="spacer" />
        {hasReturn && (
          <Button icon="undo" onClick={() => open('fulfill', { sourceId: d.id, kind: returns })}>
            Return {d.type === 'sale' ? 'sale' : 'goods'}
          </Button>
        )}
        {isTrade && owed !== 0 && (
          <Button variant="primary" onClick={() => open('payment', { sourceId: d.id })}>
            {owed < 0 ? 'Refund credit' : 'Record payment'}
          </Button>
        )}
        {d.type === 'order' && docStatus(data, d) !== 'Received' && (
          <Button
            variant="primary"
            icon="receive"
            onClick={() => open('fulfill', { sourceId: d.id, kind: 'receipt' })}
          >
            Receive goods
          </Button>
        )}
      </footer>
    </Modal>
  );
}
export function TransactionPage({ type }) {
  const { data, open } = useApp(),
    [query, setQuery] = useState(''),
    [tab, setTab] = useState('All records');
  const config = {
    purchases: [
      'Purchases',
      'Purchase orders, goods receipts and supplier returns.',
      'Create purchase',
      'order',
      ['order', 'receipt', 'purchaseReturn', 'supplierPayment', 'supplierRefund'],
    ],
    sales: [
      'Sales',
      'Sales invoices, customer payments and returns.',
      'Record sale',
      'sale',
      ['sale', 'saleReturn', 'customerPayment', 'customerRefund'],
    ],
    production: [
      'Production',
      'Production batches, material consumption and output.',
      'Run production',
      'production',
      ['production'],
    ],
    wastage: [
      'Wastage',
      'Track material losses and finished-product write-offs.',
      'Record wastage',
      'wastage',
      ['wastage'],
    ],
  }[type];
  const docs = data.documents.filter((d) => config[4].includes(d.type)),
    c = data.settings[0].currency,
    amount = (t) => docs.filter((d) => d.type === t).reduce((a, d) => a + d.total, 0);
  const summaries =
    type === 'purchases'
      ? [
          [
            'Open orders',
            docs.filter((d) => d.type === 'order' && docStatus(data, d) !== 'Received').length,
            'purchases',
          ],
          ['Net received', moneyFormat(amount('receipt') - amount('purchaseReturn'), c), 'receive'],
          [
            'Outstanding payable',
            moneyFormat(
              docs.filter((d) => d.type === 'receipt').reduce((a, d) => a + balance(data, d), 0),
              c,
            ),
            'bank',
          ],
        ]
      : type === 'sales'
        ? [
            ['Net sales', moneyFormat(amount('sale') - amount('saleReturn'), c), 'sales'],
            ['Invoices', docs.filter((d) => d.type === 'sale').length, 'file'],
            [
              'Outstanding receivable',
              moneyFormat(
                docs.filter((d) => d.type === 'sale').reduce((a, d) => a + balance(data, d), 0),
                c,
              ),
              'money',
            ],
          ]
        : type === 'production'
          ? [
              ['Completed batches', docs.length, 'production'],
              ['Production cost', moneyFormat(amount('production'), c), 'coins'],
              ['Current recipes', currentRecipes(data).length, 'recipes'],
            ]
          : [
              ['Wastage records', docs.length, 'wastage'],
              ['Value written off', moneyFormat(amount('wastage'), c), 'coins'],
              [
                'Affected items',
                new Set(docs.flatMap((d) => d.lines.map((l) => l.itemId))).size,
                'inventory',
              ],
            ];
  return (
    <>
      <PageHead title={config[0]} description={config[1]}>
        <Button variant="primary" icon="plus" onClick={() => open(config[3])}>
          {config[2]}
        </Button>
      </PageHead>
      <SummaryStrip items={summaries} />
      <section className="panel">
        <div className="table-tools">
          <SearchBox
            value={query}
            onChange={setQuery}
            placeholder="Search reference, item or contact…"
          />
          {config[4].length > 1 && (
            <Select
              aria-label="Transaction type"
              value={tab}
              onChange={(e) => setTab(e.target.value)}
            >
              <option>All records</option>
              {config[4].map((k) => (
                <option key={k} value={k}>
                  {TYPES[k]}
                </option>
              ))}
            </Select>
          )}
        </div>
        <DocumentTable
          docs={docs.filter(
            (d) =>
              (tab === 'All records' || d.type === tab) &&
              [d.ref, d.partnerName, ...d.lines.map((l) => l.name)]
                .join(' ')
                .toLowerCase()
                .includes(query.toLowerCase()),
          )}
          empty={
            !docs.length ? (
              <Empty
                icon={type}
                title={`No ${type === 'production' ? 'production batches' : type === 'wastage' ? 'wastage records' : type === 'sales' ? 'sales' : 'purchases'} yet`}
                detail={
                  type === 'purchases'
                    ? 'Create a purchase order, then receive the quantities that arrive.'
                    : type === 'sales'
                      ? 'Record your first sale to generate an invoice.'
                      : type === 'production'
                        ? 'Produce a batch to convert raw materials into finished stock.'
                        : 'Record a loss to deduct stock and preserve its audit trail.'
                }
              />
            ) : undefined
          }
        />
      </section>
    </>
  );
}

import React, { useState } from 'react';
import {
  useApp,
  Icon,
  Button,
  IconButton,
  PageHead,
  PanelHead,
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
} from '../core/model.js';
import { DocumentTable } from './Dashboard.jsx';
const lower = (k) => (k === 'raw' ? 'material' : 'product');
export function Catalog({ kind }) {
  const { data, open } = useApp(),
    [query, setQuery] = useState(''),
    [cat, setCat] = useState(''),
    [status, setStatus] = useState('active');
  const c = data.settings[0].currency,
    all = data.items.filter((i) => i.kind === kind),
    list = all.filter(
      (i) =>
        (status === 'all' || (status === 'archived' ? i.archived : !i.archived)) &&
        (!cat || i.categoryId === cat) &&
        `${i.name} ${i.sku}`.toLowerCase().includes(query.toLowerCase()),
    );
  return (
    <>
      <PageHead
        title={kind === 'raw' ? 'Raw Materials' : 'Finished Products'}
        description={
          kind === 'raw'
            ? 'Material catalog, purchase costs and stock levels.'
            : 'Finished inventory, pricing and recipe associations.'
        }
      >
        <Button variant="primary" icon="plus" onClick={() => open('item', { kind })}>
          Add {lower(kind)}
        </Button>
      </PageHead>
      <section className="panel">
        <div className="table-tools">
          <SearchBox
            value={query}
            onChange={setQuery}
            placeholder={`Search ${kind === 'raw' ? 'materials' : 'products'} or SKU…`}
          />
          <div className="tool-filters">
            <Select
              aria-label="Filter by category"
              value={cat}
              onChange={(e) => setCat(e.target.value)}
            >
              <option value="">All categories</option>
              {data.categories.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </Select>
            <Select
              aria-label="Item status"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="active">Active</option>
              <option value="archived">Archived</option>
              <option value="all">All statuses</option>
            </Select>
          </div>
        </div>
        <Table
          rows={list}
          onRow={(i) => open('itemDetail', { id: i.id }, false)}
          columns={[
            {
              key: 'name',
              label: kind === 'raw' ? 'Material' : 'Product',
              sortable: true,
              render: (i) => (
                <div className="identity-cell">
                  <span className="cell-tile">
                    <Icon name={kind} />
                  </span>
                  <span>
                    <b>{i.name}</b>
                    <small className="mono">{i.sku}</small>
                  </span>
                </div>
              ),
            },
            {
              key: 'categoryId',
              label: 'Category',
              render: (i) => get(data, 'categories', i.categoryId)?.name || 'Uncategorized',
            },
            {
              key: 'q',
              label: 'Available stock',
              sortable: true,
              align: 'right',
              render: (i) => (
                <span>
                  {fmtQ(i.q)} <small>{get(data, 'units', i.unitId)?.symbol}</small>
                </span>
              ),
            },
            {
              key: 'price',
              label: kind === 'raw' ? 'Purchase price' : 'Selling price',
              align: 'right',
              value: (i) => (kind === 'raw' ? i.buyPrice : i.sellPrice),
              sortable: true,
              render: (i) => moneyFormat(kind === 'raw' ? i.buyPrice : i.sellPrice, c),
            },
            {
              key: 'value',
              label: 'Stock value',
              align: 'right',
              sortable: true,
              render: (i) => moneyFormat(i.value, c),
            },
            {
              key: 'status',
              label: 'Status',
              render: (i) => (
                <Badge tone={i.archived ? 'neutral' : i.q <= i.minQ ? 'amber' : 'green'} dot>
                  {i.archived ? 'Archived' : i.q <= i.minQ ? 'Low stock' : 'In stock'}
                </Badge>
              ),
            },
          ]}
          empty={
            !all.length ? (
              <Empty
                icon={kind}
                title={`No ${kind === 'raw' ? 'raw materials' : 'finished products'} yet`}
                detail={`Add your first ${lower(kind)} to start tracking ${kind === 'raw' ? 'stock and purchase costs' : 'finished stock and selling prices'}.`}
              >
                <Button icon="plus" onClick={() => open('item', { kind })}>
                  Add {lower(kind)}
                </Button>
              </Empty>
            ) : undefined
          }
        />
      </section>
    </>
  );
}
export function ItemForm({ id, kind = 'raw' }) {
  const { data, close, submit } = useApp(),
    i = get(data, 'items', id);
  kind = i?.kind || kind;
  return (
    <Modal title={`${i ? 'Edit' : 'Add'} ${lower(kind)}`} onClose={close}>
      <Form
        onClose={close}
        submit={i ? 'Save changes' : `Add ${lower(kind)}`}
        onSave={(p) =>
          submit('item', { ...p, kind, id }, `${kind === 'raw' ? 'Material' : 'Product'} saved.`)
        }
      >
        <div className="form-grid">
          <Field label={kind === 'raw' ? 'Material name' : 'Product name'} wide>
            <input
              name="name"
              required
              maxLength="160"
              defaultValue={i?.name}
              placeholder={kind === 'raw' ? 'e.g. Cotton yarn' : 'e.g. Woven fabric'}
              autoComplete="off"
            />
          </Field>
          <Field label="SKU / item code">
            <input
              required
              name="sku"
              maxLength="50"
              defaultValue={i?.sku}
              placeholder={kind === 'raw' ? 'RM-001' : 'FP-001'}
            />
          </Field>
          <Field label="Base unit">
            <Select name="unitId" defaultValue={i?.unitId || 'ea'}>
              {data.units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.symbol})
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Category">
            <Select name="categoryId" defaultValue={i?.categoryId || ''}>
              <option value="">Uncategorized</option>
              {data.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          {kind === 'raw' ? (
            <Field label="Preferred supplier">
              <Select name="supplierId" defaultValue={i?.supplierId || ''}>
                <option value="">No preferred supplier</option>
                {data.partners
                  .filter((p) => p.kind === 'supplier')
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </Select>
            </Field>
          ) : (
            <Field label={`Selling price (${data.settings[0].currency})`}>
              <input
                name="sellPrice"
                type="number"
                step="0.01"
                min="0"
                required
                defaultValue={i ? i.sellPrice / 100 : 0}
              />
            </Field>
          )}
          <Field
            label={`${kind === 'raw' ? 'Purchase price' : 'Reference cost'} (${data.settings[0].currency})`}
          >
            <input
              required
              type="number"
              step="0.01"
              min="0"
              name="buyPrice"
              defaultValue={i ? i.buyPrice / 100 : 0}
            />
          </Field>
          <Field label="Minimum stock">
            <input
              required
              type="number"
              step="0.000001"
              min="0"
              name="minimum"
              defaultValue={i ? asNumber(i.minQ) : 0}
            />
          </Field>
          {!i && (
            <Field
              label="Opening stock"
              wide
              hint="Creates an opening balance at the unit cost entered above."
            >
              <input
                name="opening"
                type="number"
                defaultValue="0"
                step="0.000001"
                min="0"
                required
              />
            </Field>
          )}
        </div>
        {i && (
          <InlineNote>
            Use a stock adjustment to change on-hand quantities. Price edits do not change
            historical costs.
          </InlineNote>
        )}
      </Form>
    </Modal>
  );
}
export function ItemDetail({ id }) {
  const { data, close, open, mutate, toast } = useApp(),
    i = get(data, 'items', id),
    [confirm, setConfirm] = useState(false),
    [error, setError] = useState('');
  if (!i) return null;
  const cur = data.settings[0].currency,
    unit = get(data, 'units', i.unitId)?.symbol || i.unitId,
    rs = currentRecipes(data).filter((r) => r.productId === id),
    docs = data.documents.filter(
      (d) => d.lines.some((l) => l.itemId === id) || d.movements.some((m) => m.itemId === id),
    );
  const historic =
    docs.length ||
    data.recipes.some((r) => r.productId === id || r.lines.some((l) => l.itemId === id));
  return (
    <Modal
      title={i.name}
      subtitle={`${i.sku} · ${i.kind === 'raw' ? 'Raw material' : 'Finished product'}`}
      onClose={close}
      wide
    >
      <div className="detail-body">
        <div className="detail-stats">
          <div>
            <small>Available stock</small>
            <strong>
              {fmtQ(i.q)} <em>{unit}</em>
            </strong>
          </div>
          <div>
            <small>Stock value</small>
            <strong>{moneyFormat(i.value, cur)}</strong>
          </div>
          <div>
            <small>{i.q ? 'Average unit cost' : 'Reference unit cost'}</small>
            <strong>{moneyFormat(i.q ? Math.round((i.value * Q) / i.q) : i.buyPrice, cur)}</strong>
          </div>
        </div>
        <dl className="facts">
          <dt>Category</dt>
          <dd>{get(data, 'categories', i.categoryId)?.name || 'Uncategorized'}</dd>
          <dt>Minimum stock</dt>
          <dd>
            {fmtQ(i.minQ)} {unit}
          </dd>
          <dt>{i.kind === 'raw' ? 'Purchase price' : 'Selling price'}</dt>
          <dd>{moneyFormat(i.kind === 'raw' ? i.buyPrice : i.sellPrice, cur)}</dd>
          <dt>Preferred supplier</dt>
          <dd>{get(data, 'partners', i.supplierId)?.name || 'Not assigned'}</dd>
          <dt>Created</dt>
          <dd>{fmtDate(i.createdAt)}</dd>
          <dt>Last updated</dt>
          <dd>{fmtDate(i.updatedAt)}</dd>
        </dl>
        {i.kind === 'finished' && (
          <>
            <h3>Linked recipes</h3>
            {rs.length ? (
              rs.map((r) => (
                <button
                  className="line-button"
                  key={r.id}
                  onClick={() => open('recipeDetail', { id: r.id }, false)}
                >
                  <Icon name="recipes" />
                  {r.name} · v{r.revision}
                  <Icon name="next" size={15} />
                </button>
              ))
            ) : (
              <p className="muted">
                No recipe assigned.{' '}
                <button className="text-link" onClick={() => open('recipe', { productId: i.id })}>
                  Create recipe
                </button>
              </p>
            )}
          </>
        )}
        <h3>Transaction history</h3>
        <DocumentTable
          docs={docs}
          perPage={5}
          empty={<Empty compact icon="history" title="No history for this item" />}
        />
        {confirm && (
          <InlineNote tone="warning" icon="alert">
            {historic
              ? 'This item will be archived. Its history will remain intact.'
              : 'This unused item will be permanently deleted.'}{' '}
            <button
              className="text-link"
              onClick={async () => {
                try {
                  await mutate('retireItem', { id });
                  toast(historic ? 'Item archived.' : 'Item deleted.');
                  close();
                } catch (e) {
                  setError(e.message);
                }
              }}
            >
              Confirm {historic ? 'archive' : 'delete'}
            </button>
          </InlineNote>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
      </div>
      <footer className="modal-foot">
        <Button
          icon="archive"
          onClick={async () => {
            if (i.archived) {
              try {
                await mutate('unarchive', { id });
                toast('Item reactivated.');
                close();
              } catch (e) {
                setError(e.message);
              }
            } else setConfirm(!confirm);
          }}
        >
          {i.archived ? 'Reactivate' : historic ? 'Archive' : 'Delete'}
        </Button>
        <div className="spacer" />
        <Button icon="edit" variant="primary" onClick={() => open('item', { id, kind: i.kind })}>
          Edit {lower(i.kind)}
        </Button>
      </footer>
    </Modal>
  );
}
export function Categories() {
  const { data, open } = useApp(),
    [q, setQ] = useState('');
  return (
    <>
      <PageHead title="Categories" description="Organize raw materials and finished products.">
        <Button variant="primary" icon="plus" onClick={() => open('category')}>
          Add category
        </Button>
      </PageHead>
      <section className="panel">
        <div className="table-tools">
          <SearchBox value={q} onChange={setQ} placeholder="Search categories…" />
          <span className="count-label">{data.categories.length} categories</span>
        </div>
        <Table
          rows={data.categories.filter((c) => c.name.toLowerCase().includes(q.toLowerCase()))}
          onRow={(c) => open('category', { id: c.id })}
          columns={[
            {
              key: 'name',
              label: 'Category',
              sortable: true,
              render: (c) => (
                <span className="cell-icon">
                  <Icon name="categories" />
                  {c.name}
                </span>
              ),
            },
            {
              key: 'items',
              label: 'Assigned items',
              render: (c) => data.items.filter((i) => i.categoryId === c.id).length,
            },
            { key: 'notes', label: 'Notes', render: (c) => c.notes || '—' },
            { key: 'updatedAt', label: 'Updated', render: (c) => fmtDate(c.updatedAt) },
          ]}
          empty={
            !data.categories.length ? (
              <Empty
                icon="categories"
                title="No categories yet"
                detail="Create a category to group related inventory items."
              />
            ) : undefined
          }
        />
      </section>
    </>
  );
}
export function CategoryForm({ id }) {
  const { data, close, submit } = useApp(),
    c = get(data, 'categories', id),
    [del, setDel] = useState(false);
  return (
    <Modal title={c ? 'Edit category' : 'Add category'} onClose={close}>
      <Form
        onClose={close}
        submit={del ? 'Confirm deletion' : c ? 'Save changes' : 'Add category'}
        destructive={del}
        onSave={(p) =>
          submit(
            del ? 'deleteCategory' : 'category',
            { ...p, id },
            del ? 'Category deleted.' : 'Category saved.',
          )
        }
        footer={
          c && (
            <Button icon="wastage" onClick={() => setDel(!del)}>
              {del ? 'Keep category' : 'Delete'}
            </Button>
          )
        }
      >
        <Field label="Category name">
          <input
            required
            name="name"
            maxLength="80"
            defaultValue={c?.name}
            placeholder="e.g. Textiles"
          />
        </Field>
        <Field label="Notes (optional)">
          <textarea name="notes" maxLength="500" defaultValue={c?.notes} />
        </Field>
        {del && (
          <InlineNote tone="warning">
            Delete this category only if no items are assigned to it.
          </InlineNote>
        )}
      </Form>
    </Modal>
  );
}
export function Contacts({ kind }) {
  const { data, open } = useApp(),
    [q, setQ] = useState(''),
    all = data.partners.filter((p) => p.kind === kind),
    isS = kind === 'supplier',
    cur = data.settings[0].currency;
  return (
    <>
      <PageHead
        title={isS ? 'Suppliers' : 'Customers'}
        description={
          isS
            ? 'Supplier contacts, purchasing history and payables.'
            : 'Customer contacts, invoices and receivables.'
        }
      >
        <Button variant="primary" icon="plus" onClick={() => open('partner', { kind })}>
          Add {kind}
        </Button>
      </PageHead>
      <section className="panel">
        <div className="table-tools">
          <SearchBox value={q} onChange={setQ} placeholder={`Search ${kind}s…`} />
          <span className="count-label">{all.length} contacts</span>
        </div>
        <Table
          rows={all.filter((p) =>
            [p.name, p.email, p.phone].join(' ').toLowerCase().includes(q.toLowerCase()),
          )}
          onRow={(p) => open('partnerDetail', { id: p.id }, false)}
          columns={[
            {
              key: 'name',
              label: isS ? 'Supplier' : 'Customer',
              sortable: true,
              render: (p) => (
                <div className="identity-cell">
                  <span className="initial-tile">{p.name.slice(0, 2).toUpperCase()}</span>
                  <b>{p.name}</b>
                </div>
              ),
            },
            { key: 'phone', label: 'Phone', render: (p) => p.phone || '—' },
            { key: 'email', label: 'Email', render: (p) => p.email || '—' },
            {
              key: 'balance',
              label: 'Outstanding',
              align: 'right',
              render: (p) =>
                moneyFormat(
                  data.documents
                    .filter((d) => d.partnerId === p.id && d.type === (isS ? 'receipt' : 'sale'))
                    .reduce((a, d) => a + balance(data, d), 0),
                  cur,
                ),
            },
          ]}
          empty={
            !all.length ? (
              <Empty
                icon={isS ? 'suppliers' : 'customers'}
                title={`No ${kind}s yet`}
                detail={`Add a ${kind} to keep contact details and transaction history together.`}
              />
            ) : undefined
          }
        />
      </section>
    </>
  );
}
export function PartnerForm({ id, kind }) {
  const { data, close, submit } = useApp(),
    p = get(data, 'partners', id);
  kind = p?.kind || kind;
  return (
    <Modal title={`${p ? 'Edit' : 'Add'} ${kind}`} onClose={close}>
      <Form
        onClose={close}
        submit={p ? 'Save changes' : `Add ${kind}`}
        onSave={(v) => submit('partner', { ...v, id, kind }, 'Contact saved.')}
      >
        <div className="form-grid">
          <Field label={`${kind === 'supplier' ? 'Supplier' : 'Customer'} name`} wide>
            <input required name="name" defaultValue={p?.name} maxLength="160" />
          </Field>
          <Field label="Phone">
            <input name="phone" type="tel" defaultValue={p?.phone} maxLength="60" />
          </Field>
          <Field label="Email">
            <input name="email" type="email" defaultValue={p?.email} maxLength="200" />
          </Field>
          <Field label="Address" wide>
            <input name="address" defaultValue={p?.address} maxLength="500" />
          </Field>
          <Field label="Notes" wide>
            <textarea name="notes" defaultValue={p?.notes} maxLength="1500" />
          </Field>
        </div>
      </Form>
    </Modal>
  );
}
export function PartnerDetail({ id }) {
  const { data, close, open } = useApp(),
    p = get(data, 'partners', id);
  if (!p) return null;
  const docs = data.documents.filter((d) => d.partnerId === id),
    owed = docs
      .filter((d) => ['receipt', 'sale'].includes(d.type))
      .reduce((a, d) => a + balance(data, d), 0);
  return (
    <Modal
      title={p.name}
      subtitle={p.kind === 'supplier' ? 'Supplier account' : 'Customer account'}
      onClose={close}
      wide
    >
      <div className="detail-body">
        <dl className="facts">
          <dt>Phone</dt>
          <dd>{p.phone || 'Not entered'}</dd>
          <dt>Email</dt>
          <dd>{p.email || 'Not entered'}</dd>
          <dt>Address</dt>
          <dd>{p.address || 'Not entered'}</dd>
          <dt>Notes</dt>
          <dd>{p.notes || '—'}</dd>
          <dt>Outstanding balance</dt>
          <dd>{moneyFormat(owed, data.settings[0].currency)}</dd>
        </dl>
        <h3>Account history</h3>
        <DocumentTable
          docs={docs}
          perPage={5}
          empty={<Empty compact icon="history" title="No account transactions yet" />}
        />
      </div>
      <footer className="modal-foot">
        <Button onClick={close}>Close</Button>
        <Button variant="primary" icon="edit" onClick={() => open('partner', { id })}>
          Edit contact
        </Button>
      </footer>
    </Modal>
  );
}

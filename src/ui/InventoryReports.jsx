import React, { useState, useMemo } from 'react';
import {
  useApp,
  Icon,
  Button,
  PageHead,
  PanelHead,
  Select,
  Empty,
  Table,
  Badge,
  fmtDate,
  fmtQ,
  SearchBox,
  Tabs,
  InlineNote,
  download,
} from './common.jsx';
import { Q, get, moneyFormat, today, TYPES } from '../core/model.js';
import { metrics, dateRange, report, REPORTS, csv } from '../core/reports.js';
import { SummaryStrip } from './Operations.jsx';
import { DocumentTable } from './Dashboard.jsx';
export function Inventory() {
  const { data, open, routeTab } = useApp(),
    [tab, setTab] = useState(
      ['Low stock', 'Stock ledger', 'Transactions'].includes(routeTab) ? routeTab : 'Stock on hand',
    ),
    [query, setQuery] = useState(''),
    [kind, setKind] = useState('all');
  const cfg = data.settings[0],
    m = metrics(data, '0001-01-01', today()),
    match = (v) => v.toLowerCase().includes(query.toLowerCase()),
    items = data.items.filter(
      (i) =>
        !i.archived &&
        (kind === 'all' || i.kind === kind) &&
        match(i.sku + ' ' + i.name) &&
        (tab !== 'Low stock' || i.q <= i.minQ),
    );
  const ms = data.ledger
    .filter((l) => {
      const i = get(data, 'items', l.itemId);
      return (
        (kind === 'all' || kind === i.kind) &&
        match([i.name, i.sku, l.reason, get(data, 'documents', l.docId)?.ref].join(' '))
      );
    })
    .sort((a, b) => b.postedAt.localeCompare(a.postedAt));
  return (
    <>
      <PageHead title="Inventory" description="Current balances and a source-linked stock ledger.">
        <Button icon="exchange" variant="primary" onClick={() => open('adjustment')}>
          Stock adjustment
        </Button>
      </PageHead>
      <SummaryStrip
        items={[
          ['Inventory value', moneyFormat(m.value, cfg.currency), 'inventory'],
          ['Active items', m.raw + m.finished, 'box'],
          ['Low-stock items', m.low, 'alert'],
        ]}
      />
      <section className="panel">
        <Tabs
          values={['Stock on hand', 'Low stock', 'Stock ledger', 'Transactions']}
          active={tab}
          onChange={(t) => {
            setTab(t);
            setQuery('');
          }}
        />
        <div className="table-tools">
          <SearchBox
            value={query}
            onChange={setQuery}
            placeholder={
              tab === 'Transactions' ? 'Search transactions…' : 'Search item, SKU or reference…'
            }
          />
          {tab !== 'Transactions' && (
            <Select
              aria-label="Inventory type"
              value={kind}
              onChange={(e) => setKind(e.target.value)}
            >
              <option value="all">All item types</option>
              <option value="raw">Raw materials</option>
              <option value="finished">Finished products</option>
            </Select>
          )}
        </div>
        {tab === 'Transactions' ? (
          <DocumentTable
            docs={data.documents.filter((d) => match(`${d.ref} ${TYPES[d.type]} ${d.partnerName}`))}
            empty={
              <Empty
                icon="history"
                title="No matching transactions"
                detail="Posted transactions are recorded here automatically."
              />
            }
          />
        ) : tab === 'Stock ledger' ? (
          <Table
            rows={ms}
            onRow={(l) => open('document', { id: l.docId }, false)}
            columns={[
              { key: 'date', label: 'Date', sortable: true, render: (l) => fmtDate(l.date) },
              {
                key: 'docId',
                label: 'Source',
                render: (l) => (
                  <span className="reference">{get(data, 'documents', l.docId)?.ref}</span>
                ),
              },
              { key: 'item', label: 'Item', render: (l) => get(data, 'items', l.itemId)?.name },
              { key: 'reason', label: 'Movement' },
              {
                key: 'q',
                label: 'Quantity',
                align: 'right',
                render: (l) => (
                  <span className={l.q < 0 ? 'outgoing' : 'incoming'}>
                    {l.q > 0 ? '+' : ''}
                    {fmtQ(l.q)} {get(data, 'units', get(data, 'items', l.itemId).unitId)?.symbol}
                  </span>
                ),
              },
              {
                key: 'value',
                label: 'Value',
                align: 'right',
                render: (l) => moneyFormat(l.value, cfg.currency),
              },
            ]}
            empty={
              <Empty
                icon="list"
                title="No stock movements"
                detail="A movement appears when stock enters or leaves inventory."
              />
            }
          />
        ) : (
          <Table
            rows={items}
            onRow={(i) => open('itemDetail', { id: i.id }, false)}
            columns={[
              {
                key: 'sku',
                label: 'SKU',
                sortable: true,
                render: (i) => <span className="reference">{i.sku}</span>,
              },
              { key: 'name', label: 'Item', sortable: true },
              {
                key: 'kind',
                label: 'Type',
                render: (i) => (
                  <Badge tone="neutral">
                    {i.kind === 'raw' ? 'Raw material' : 'Finished product'}
                  </Badge>
                ),
              },
              {
                key: 'q',
                label: 'On hand',
                sortable: true,
                align: 'right',
                render: (i) => `${fmtQ(i.q)} ${get(data, 'units', i.unitId)?.symbol}`,
              },
              { key: 'minQ', label: 'Minimum', align: 'right', render: (i) => fmtQ(i.minQ) },
              {
                key: 'value',
                label: 'Stock value',
                align: 'right',
                sortable: true,
                render: (i) => moneyFormat(i.value, cfg.currency),
              },
            ]}
            empty={
              <Empty
                icon={tab === 'Low stock' ? 'shield' : 'inventory'}
                title={tab === 'Low stock' ? 'No low-stock items' : 'No matching inventory'}
                detail={
                  tab === 'Low stock'
                    ? 'Items at or below their reorder level appear here.'
                    : 'Add items to your catalog or adjust the filters.'
                }
              />
            }
          />
        )}
      </section>
    </>
  );
}
export function Reports() {
  const { data, toast } = useApp(),
    [name, setName] = useState('Inventory'),
    [from, setFrom] = useState(dateRange('month').from),
    [to, setTo] = useState(today());
  const valid = from && to && from <= to && to <= today(),
    r = useMemo(
      () => (valid ? report(data, name, from, to) : { headers: [], rows: [], note: '' }),
      [data, name, from, to, valid],
    );
  const rows = useMemo(() => r.rows.map((v, i) => Object.assign({ id: i + 1 }, v)), [r]);
  return (
    <>
      <PageHead title="Reports" description="Business reports calculated from your posted records.">
        <Button
          icon="export"
          disabled={!valid}
          onClick={() => {
            download(
              `Servixa-${name.replaceAll(' ', '-')}-${from}-${to}.csv`,
              csv(r.headers, r.rows),
              'text/csv;charset=utf-8',
            );
            toast('Report exported as CSV.');
          }}
        >
          Export CSV
        </Button>
      </PageHead>
      <section className="panel report-controls">
        <label>
          <span>Report</span>
          <Select value={name} onChange={(e) => setName(e.target.value)}>
            {REPORTS.map((n) => (
              <option key={n}>{n}</option>
            ))}
          </Select>
        </label>
        <label>
          <span>From</span>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} max={to} />
        </label>
        <label>
          <span>Through</span>
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            min={from}
            max={today()}
          />
        </label>
      </section>
      {valid ? (
        <section className="panel">
          <PanelHead title={name === 'Profit & cost' ? 'Gross profit and costs' : `${name} report`}>
            <Badge tone="neutral">{r.rows.length} rows</Badge>
          </PanelHead>
          <div className="report-note">{r.note}</div>
          <Table
            rows={rows}
            columns={r.headers.map((h, i) => ({ key: String(i), label: h, sortable: true }))}
            empty={
              <Empty
                icon="reports"
                title="No records in this report"
                detail="Post a transaction or select a different date range."
              />
            }
          />
        </section>
      ) : (
        <InlineNote tone="warning">Choose a valid range ending on or before today.</InlineNote>
      )}
    </>
  );
}
export function Notifications() {
  const { data, mutate, open, toast, account } = useApp(),
    [filter, setFilter] = useState('All events');
  const count = data.notifications.filter((n) => !n.read).length,
    events = data.notifications
      .filter(
        (n) => filter === 'All events' || (filter === 'Unread' ? !n.read : n.level === 'warning'),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const [limit, setLimit] = useState(30);
  return (
    <>
      <PageHead
        title="Notifications"
        description="Stock alerts and events from your local workspace."
      >
        <Button
          icon="checks"
          disabled={!count || !account}
          onClick={async () => {
            try {
              await mutate('readNotifications', {});
              toast('All notifications marked as read.');
            } catch (e) {
              toast(e.message);
            }
          }}
        >
          Mark all as read
        </Button>
      </PageHead>
      <section className="panel">
        <Tabs
          values={['All events', 'Unread', 'Stock alerts']}
          active={filter}
          onChange={setFilter}
        />
        {events.length ? (
          <div className="event-list">
            {events.slice(0, limit).map((n) => (
              <button
                className={n.read ? '' : 'unread'}
                key={n.id}
                onClick={async () => {
                  try {
                    if (!n.read) await mutate('readNotifications', { id: n.id });
                    if (n.sourceId) open('document', { id: n.sourceId }, false);
                  } catch (e) {
                    toast(e.message);
                  }
                }}
              >
                <span className={`event-icon ${n.level}`}>
                  <Icon name={n.level === 'warning' ? 'alert' : 'file'} />
                </span>
                <div>
                  <b>{n.title}</b>
                  <p>{n.detail}</p>
                  <small>{new Date(n.createdAt).toLocaleString()}</small>
                </div>
                {!n.read && <i className="tiny-dot" />}
                <Icon name="next" size={15} />
              </button>
            ))}
            {events.length > limit && (
              <Button onClick={() => setLimit(limit + 30)}>Load more</Button>
            )}
          </div>
        ) : (
          <Empty
            icon="notifications"
            title={filter === 'Unread' ? 'You’re all caught up' : 'No events to display'}
            detail="Notifications are generated when you post transactions or stock reaches its minimum."
          />
        )}
      </section>
    </>
  );
}

import React, { useMemo, useState } from 'react';
import {
  useApp,
  Icon,
  Button,
  PageHead,
  PanelHead,
  Select,
  Empty,
  Meter,
  Table,
  Badge,
  fmtDate,
  fmtQ,
} from './common.jsx';
import { dateRange, metrics, financialSeries } from '../core/reports.js';
import { today, TYPES, moneyFormat, docStatus } from '../core/model.js';
export const docIcon = (t) =>
  ({
    order: 'purchases',
    receipt: 'receive',
    purchaseReturn: 'undo',
    production: 'production',
    sale: 'sales',
    saleReturn: 'undo',
    wastage: 'wastage',
    opening: 'box',
    adjustment: 'exchange',
    customerPayment: 'money',
    supplierPayment: 'bank',
    customerRefund: 'undo',
    supplierRefund: 'undo',
  })[t];
export function DocumentTable({ docs, mini = false, empty, perPage = 12 }) {
  const { data, open } = useApp();
  const currency = data.settings[0].currency;
  return (
    <Table
      rows={[...docs].sort((a, b) => b.postedAt.localeCompare(a.postedAt))}
      perPage={perPage}
      footer={!mini}
      onRow={(r) => open('document', { id: r.id }, false)}
      columns={[
        {
          key: 'ref',
          label: 'Reference',
          sortable: !mini,
          render: (r) => <span className="reference">{r.ref}</span>,
        },
        {
          key: 'type',
          label: 'Transaction',
          render: (r) => (
            <span className="cell-icon">
              <Icon name={docIcon(r.type)} size={15} />
              {TYPES[r.type]}
            </span>
          ),
        },
        { key: 'date', label: 'Date', sortable: !mini, render: (r) => fmtDate(r.date) },
        {
          key: 'total',
          label: 'Amount',
          align: 'right',
          sortable: !mini,
          render: (r) => moneyFormat(r.total, currency),
        },
        {
          key: 'status',
          label: 'Status',
          render: (r) => {
            const v = docStatus(data, r);
            return (
              <Badge
                tone={['Outstanding', 'Open', 'Part received'].includes(v) ? 'amber' : 'green'}
              >
                {v}
              </Badge>
            );
          },
        },
      ]}
      empty={empty}
    />
  );
}
function FinancialChart({ from, to, summary }) {
  const { data, account, open } = useApp(),
    [weekly, setWeekly] = useState(false),
    [hover, setHover] = useState(null);
  const series = useMemo(() => financialSeries(data, from, to, weekly), [data, from, to, weekly]),
    cur = data.settings[0].currency;
  const width = 620,
    height = 154,
    left = 46,
    right = 12,
    top = 12,
    bottom = 25;
  const max = Math.max(100, ...series.flatMap((v) => [v.sales, v.purchases])),
    min = Math.min(0, ...series.flatMap((v) => [v.sales, v.purchases]));
  const x = (i) =>
      left + (width - left - right) * (series.length === 1 ? 0.5 : i / (series.length - 1)),
    y = (v) => top + ((height - bottom - top) * (max - v)) / (max - min);
  const line = (k) =>
    series.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v[k]).toFixed(1)}`).join(' ');
  const label = (d) =>
    new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const active = hover != null ? series[Math.min(hover, series.length - 1)] : null;
  const any = series.some((v) => v.sales || v.purchases);
  const indices = new Set(
    Array.from({ length: Math.min(5, series.length) }, (_, i) =>
      Math.round((i * (series.length - 1)) / (Math.min(5, series.length) - 1 || 1)),
    ),
  );
  return (
    <section className="panel finance">
      <PanelHead title="Sales & purchases">
        <Select
          aria-label="Chart interval"
          value={weekly ? 'Weekly' : 'Daily'}
          onChange={(e) => {
            setWeekly(e.target.value === 'Weekly');
            setHover(null);
          }}
        >
          <option>Daily</option>
          <option>Weekly</option>
        </Select>
      </PanelHead>
      <div className="chart-legend">
        <span>
          <i className="swatch forest" />
          Net sales <b>{moneyFormat(summary.sales, cur)}</b>
        </span>
        <span>
          <i className="swatch sage" />
          Purchases <b>{moneyFormat(summary.purchases, cur)}</b>
        </span>
      </div>
      <div className="graph" onMouseLeave={() => setHover(null)}>
        <svg
          role="img"
          aria-label={`Net sales and received purchases from ${from} to ${to}. ${any ? '' : 'No financial activity in this period.'}`}
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="none"
          onMouseMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setHover(
              Math.max(
                0,
                Math.min(
                  series.length - 1,
                  Math.round(
                    ((((e.clientX - r.left) / r.width) * width - left) / (width - left - right)) *
                      (series.length - 1),
                  ),
                ),
              ),
            );
          }}
        >
          {[0, 1, 2, 3].map((i) => {
            const v = min + ((max - min) * i) / 3;
            return (
              <g key={i}>
                <line
                  x1={left}
                  x2={width - right}
                  y1={y(v)}
                  y2={y(v)}
                  stroke="#e0e7e1"
                  strokeDasharray="3 4"
                />
                <text x={left - 10} y={y(v) + 3.5} textAnchor="end">
                  {any
                    ? new Intl.NumberFormat('en-US', {
                        notation: 'compact',
                        maximumFractionDigits: 1,
                      }).format(v / 100)
                    : i === 0
                      ? '0'
                      : '—'}
                </text>
              </g>
            );
          })}
          {any && (
            <path
              d={`${line('sales')} L${x(series.length - 1)},${y(0)} L${x(0)},${y(0)} Z`}
              fill="#e5efe7"
            />
          )}
          <path d={line('purchases')} fill="none" stroke="#a9c4ac" strokeWidth="2.5" />
          <path d={line('sales')} fill="none" stroke="#427354" strokeWidth="2" />
          {series.map(
            (v, i) =>
              indices.has(i) && (
                <text
                  key={v.date}
                  x={x(i)}
                  y={height - 4}
                  textAnchor={i === 0 ? 'start' : i === series.length - 1 ? 'end' : 'middle'}
                >
                  {label(v.date)}
                </text>
              ),
          )}
          {active && (
            <g>
              <line
                x1={x(hover)}
                x2={x(hover)}
                y1={top}
                y2={height - bottom}
                stroke="#9ab3a0"
                strokeDasharray="2 3"
              />
              <circle cx={x(hover)} cy={y(active.sales)} r="3" fill="#376b4f" />
            </g>
          )}
        </svg>
        {!any && (
          <div className="chart-empty">
            <span className="chart-empty-symbol">
              <Icon name="bars" size={18} />
            </span>
            <span>No activity in this period</span>
            {!account && (
              <button className="chart-setup" onClick={() => open('signup', {}, false)}>
                Create workspace <Icon name="right" size={12} />
              </button>
            )}
          </div>
        )}
        {active && any && (
          <div className="chart-tip">
            <b>{label(active.date)}</b> · Sales {moneyFormat(active.sales, cur)} · Purchases{' '}
            {moneyFormat(active.purchases, cur)}
          </div>
        )}
      </div>
      <div className="chart-caption">
        <span className="tiny-dot" />
        Posted sales and goods receipts, net of returns
      </div>
    </section>
  );
}
function StockMix({ m }) {
  const { navigate } = useApp(),
    total = m.raw + m.finished,
    p = total ? m.raw / total : 0;
  const r = 48,
    c = 2 * Math.PI * r;
  return (
    <section className="panel composition">
      <PanelHead title="Inventory mix">
        <button
          className="plain-icon"
          aria-label="Open inventory"
          onClick={() => navigate('inventory')}
        >
          <Icon name="external" size={16} />
        </button>
      </PanelHead>
      <div className="donut-box">
        <svg
          viewBox="0 0 140 140"
          role="img"
          aria-label={`${m.raw} raw materials, ${m.finished} finished products`}
        >
          <circle cx="70" cy="70" r="60" fill="none" stroke="#edf0eb" strokeWidth="1" />
          {Array.from({ length: 60 }, (_, i) => (
            <line
              key={i}
              x1="70"
              y1="7"
              x2="70"
              y2={i % 5 === 0 ? '11' : '9'}
              transform={`rotate(${i * 6} 70 70)`}
              stroke="#c5d1c6"
              strokeWidth="1"
            />
          ))}
          <circle
            cx="70"
            cy="70"
            r={r}
            fill="none"
            stroke={total ? '#b5cbb5' : '#dce6d9'}
            strokeWidth="16"
          />
          {m.raw > 0 && (
            <circle
              cx="70"
              cy="70"
              r={r}
              fill="none"
              stroke="#366949"
              strokeWidth="16"
              strokeDasharray={`${c * p} ${c * (1 - p)}`}
              transform="rotate(-90 70 70)"
            />
          )}
          <text className="donut-count" x="70" y="70" textAnchor="middle">
            {total}
          </text>
          <text className="donut-label" x="70" y="88" textAnchor="middle">
            Total items
          </text>
        </svg>
      </div>
      <div className="mix-legend">
        <button onClick={() => navigate('raw')}>
          <span>
            <i className="swatch forest" />
            Raw materials
          </span>
          <b>
            {m.raw}
            <Icon name="next" size={12} />
          </b>
        </button>
        <button onClick={() => navigate('finished')}>
          <span>
            <i className="swatch sage" />
            Finished products
          </span>
          <b>
            {m.finished}
            <Icon name="next" size={12} />
          </b>
        </button>
      </div>
    </section>
  );
}
const actions = [
  ['item', 'raw', 'Add material', 'raw'],
  ['order', 'purchases', 'Create purchase', 'amber'],
  ['production', 'production', 'Run production', 'blue'],
  ['sale', 'sales', 'Record sale', 'mauve'],
];
export default function Dashboard() {
  const { data, open, navigate, period, setPeriod } = useApp(),
    [menu, setMenu] = useState(false);
  const { from, to } = dateRange(period),
    m = metrics(data, from, to),
    cur = data.settings[0].currency;
  const ds = data.documents.filter((d) => d.date >= from && d.date <= to);
  const low = data.items.filter((i) => !i.archived && i.q <= i.minQ);
  return (
    <>
      <PageHead
        title="Dashboard"
        description={new Date().toLocaleDateString('en-US', {
          weekday: 'long',
          month: 'long',
          day: 'numeric',
          year: 'numeric',
        })}
      >
        <div className="date-select">
          <Icon name="calendar" size={16} />
          <Select
            aria-label="Dashboard date range"
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
          >
            <option value="30">Last 30 days</option>
            <option value="week">Last 7 days</option>
            <option value="month">This month</option>
            <option value="year">This year</option>
            <option value="all">All time</option>
          </Select>
        </div>
        <div className="menu-host">
          <Button
            variant="primary"
            icon="plus"
            end="down"
            onClick={() => setMenu(!menu)}
            aria-expanded={menu}
          >
            New transaction
          </Button>
          {menu && (
            <>
              <button
                className="menu-dismiss"
                aria-label="Close transaction options"
                onClick={() => setMenu(false)}
              />
              <div className="pop-menu">
                {[
                  ['order', 'purchases', 'Purchase order'],
                  ['production', 'production', 'Production batch'],
                  ['sale', 'sales', 'Sales invoice'],
                  ['wastage', 'wastage', 'Record wastage'],
                  ['adjustment', 'exchange', 'Stock adjustment'],
                ].map(([t, i, n]) => (
                  <button
                    key={t}
                    onClick={() => {
                      setMenu(false);
                      open(t);
                    }}
                  >
                    <Icon name={i} size={16} />
                    {n}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </PageHead>
      <div className="metrics">
        <Meter
          tone="dark"
          icon="inventory"
          label="Inventory value"
          value={moneyFormat(m.value, cur)}
          detail={
            <>
              <span className="mini-dot" />
              Current stock valuation
            </>
          }
          onClick={() => navigate('inventory')}
        />
        <Meter
          icon="money"
          label="Net sales"
          value={moneyFormat(m.sales, cur)}
          detail={
            <>
              <span className="mini-dot" />
              {m.invoices} {m.invoices === 1 ? 'invoice' : 'invoices'} this period
            </>
          }
          onClick={() => navigate('sales')}
        />
        <Meter
          icon="production"
          label="Production batches"
          value={m.batches.toLocaleString()}
          detail={
            <>
              <span className="mini-dot" />
              Completed this period
            </>
          }
          onClick={() => navigate('production')}
        />
        <Meter
          tone="warm"
          icon="alert"
          label="Stock alerts"
          value={m.low.toLocaleString()}
          detail={
            <>
              <span className="mini-dot" />
              Items at or below minimum
            </>
          }
          onClick={() => navigate('inventory', 'Low stock')}
        />
      </div>
      <div className="dashboard-charts">
        <FinancialChart from={from} to={to} summary={m} />
        <StockMix m={m} />
      </div>
      <section className="quick-section">
        <div className="section-label">
          <h2>Quick actions</h2>
          <span />
        </div>
        <div className="action-grid">
          {actions.map(([t, i, n, tone]) => (
            <button key={t} onClick={() => open(t, t === 'item' ? { kind: 'raw' } : {})}>
              <span className={`action-icon ${tone}`}>
                <Icon name={i} size={19} />
              </span>
              {n}
              <Icon name="plus" className="action-plus" size={15} />
            </button>
          ))}
        </div>
      </section>
      <section className="panel transactions">
        <PanelHead title="Recent transactions">
          <button className="text-link" onClick={() => navigate('inventory', 'Transactions')}>
            View all <Icon name="right" size={14} />
          </button>
        </PanelHead>
        <DocumentTable
          docs={ds
            .slice()
            .sort((a, b) => b.postedAt.localeCompare(a.postedAt))
            .slice(0, 5)}
          mini
          empty={
            <Empty
              compact
              icon="list"
              title="No transactions yet"
              detail="Your purchases, production and sales will appear here."
            />
          }
        />
      </section>
      <div className="dashboard-bottom">
        <section className="panel">
          <PanelHead title="Stock alerts">
            <Badge tone={low.length ? 'amber' : 'neutral'}>{low.length}</Badge>
          </PanelHead>
          {low.length ? (
            <div className="small-list">
              {low.slice(0, 4).map((i) => (
                <button key={i.id} onClick={() => open('itemDetail', { id: i.id }, false)}>
                  <span>
                    {i.name}
                    <small>{i.sku}</small>
                  </span>
                  <b>
                    {fmtQ(i.q)} {i.unitId}
                  </b>
                </button>
              ))}
            </div>
          ) : (
            <div className="quiet-state">
              <Icon name="shield" />
              <span>No low-stock items</span>
            </div>
          )}
        </section>
        <section className="panel">
          <PanelHead title="Production activity">
            <button className="text-link" onClick={() => navigate('production')}>
              View batches <Icon name="right" size={14} />
            </button>
          </PanelHead>
          {ds.some((d) => d.type === 'production') ? (
            <div className="small-list">
              {ds
                .filter((d) => d.type === 'production')
                .sort((a, b) => b.postedAt.localeCompare(a.postedAt))
                .slice(0, 3)
                .map((d) => (
                  <button key={d.id} onClick={() => open('document', { id: d.id }, false)}>
                    {d.lines[0].name}
                    <b>
                      {fmtQ(d.lines[0].q)} {d.lines[0].unitId}
                    </b>
                  </button>
                ))}
            </div>
          ) : (
            <div className="quiet-state">
              <Icon name="production" />
              <span>No batches in this period</span>
            </div>
          )}
        </section>
      </div>
    </>
  );
}

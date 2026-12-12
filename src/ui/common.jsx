import React, { createContext, useContext, useEffect, useRef, useState, useId } from 'react';
import {
  LayoutDashboard,
  Boxes,
  PackageCheck,
  Tags,
  Workflow,
  Factory,
  ShoppingCart,
  Truck,
  Layers3,
  ReceiptText,
  Users,
  Trash2,
  ChartNoAxesCombined,
  Bell,
  Settings2,
  UserRound,
  Info,
  Package,
  ArrowDownToLine,
  ArrowUpRight,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  ChevronsUpDown,
  Plus,
  X,
  Search,
  Check,
  CheckCheck,
  Database,
  Monitor,
  PanelLeft,
  PanelLeftClose,
  Menu,
  ShieldCheck,
  LogOut,
  Eye,
  EyeOff,
  LockKeyhole,
  HardDrive,
  CalendarDays,
  SlidersHorizontal,
  Ellipsis,
  TrendingUp,
  CircleDollarSign,
  ArrowDownLeft,
  TriangleAlert,
  CircleCheck,
  ClipboardList,
  FileText,
  FileDown,
  Upload,
  RotateCcw,
  LoaderCircle,
  Download,
  Scale,
  Pencil,
  Archive,
  Printer,
  BookOpen,
  Box,
  Coins,
  CheckCircle2,
  ScanLine,
  CornerDownLeft,
  ArrowLeft,
  KeyRound,
  CircleHelp,
  Activity,
  ArrowUpDown,
  RefreshCw,
  ListFilter,
  Dot,
  Minus,
  Command,
  Landmark,
  BoxIcon,
  History,
  Building2,
  Folder,
  ArrowLeftRight,
  Mail,
  Phone,
  Hash,
  Clock3,
  FolderOpen,
  ChartColumn,
  CloudOff,
  WifiOff,
  PanelTop,
  LayoutGrid,
  SquareArrowOutUpRight,
  ArrowDown,
  Bookmark,
  Save,
  BriefcaseBusiness,
  MoveRight,
  CirclePlus,
} from 'lucide-react';
import { moneyFormat, Q, today } from '../core/model.js';
const ICONS = {
  dashboard: LayoutDashboard,
  raw: Boxes,
  finished: PackageCheck,
  categories: Tags,
  recipes: Workflow,
  production: Factory,
  purchases: ShoppingCart,
  suppliers: Truck,
  inventory: Layers3,
  sales: ReceiptText,
  customers: Users,
  wastage: Trash2,
  reports: ChartNoAxesCombined,
  notifications: Bell,
  settings: Settings2,
  profile: UserRound,
  about: Info,
  package: Package,
  receive: ArrowDownToLine,
  external: ArrowUpRight,
  right: ArrowRight,
  prev: ChevronLeft,
  next: ChevronRight,
  down: ChevronDown,
  up: ChevronUp,
  select: ChevronsUpDown,
  plus: Plus,
  close: X,
  search: Search,
  check: Check,
  checks: CheckCheck,
  database: Database,
  monitor: Monitor,
  panel: PanelLeft,
  collapse: PanelLeftClose,
  menu: Menu,
  shield: ShieldCheck,
  logout: LogOut,
  eye: Eye,
  eyeoff: EyeOff,
  lock: LockKeyhole,
  drive: HardDrive,
  calendar: CalendarDays,
  filter: SlidersHorizontal,
  more: Ellipsis,
  trend: TrendingUp,
  money: CircleDollarSign,
  in: ArrowDownLeft,
  alert: TriangleAlert,
  okay: CircleCheck,
  list: ClipboardList,
  file: FileText,
  export: FileDown,
  upload: Upload,
  undo: RotateCcw,
  loading: LoaderCircle,
  download: Download,
  scale: Scale,
  edit: Pencil,
  archive: Archive,
  print: Printer,
  book: BookOpen,
  box: Box,
  coins: Coins,
  scan: ScanLine,
  enter: CornerDownLeft,
  back: ArrowLeft,
  key: KeyRound,
  help: CircleHelp,
  activity: Activity,
  sort: ArrowUpDown,
  refresh: RefreshCw,
  listfilter: ListFilter,
  minus: Minus,
  command: Command,
  bank: Landmark,
  history: History,
  business: Building2,
  folder: Folder,
  exchange: ArrowLeftRight,
  mail: Mail,
  phone: Phone,
  hash: Hash,
  time: Clock3,
  open: FolderOpen,
  bars: ChartColumn,
  offline: WifiOff,
  top: PanelTop,
  grid: LayoutGrid,
  link: SquareArrowOutUpRight,
  lower: ArrowDown,
  bookmark: Bookmark,
  save: Save,
  briefcase: BriefcaseBusiness,
  flow: MoveRight,
  circleplus: CirclePlus,
};
export function Icon({ name, size = 18, stroke = 1.7, ...props }) {
  const C = ICONS[name] || Package;
  return <C size={size} strokeWidth={stroke} aria-hidden="true" {...props} />;
}
export const NAV = [
  [
    'Workspace',
    [
      ['dashboard', 'Dashboard'],
      ['raw', 'Raw Materials'],
      ['finished', 'Finished Products'],
      ['categories', 'Categories'],
    ],
  ],
  [
    'Operations',
    [
      ['recipes', 'Recipes / BOM'],
      ['production', 'Production'],
      ['purchases', 'Purchases'],
      ['suppliers', 'Suppliers'],
      ['inventory', 'Inventory'],
      ['sales', 'Sales'],
      ['customers', 'Customers'],
      ['wastage', 'Wastage'],
    ],
  ],
  [
    'Management',
    [
      ['reports', 'Reports'],
      ['notifications', 'Notifications'],
      ['settings', 'Settings'],
      ['profile', 'Profile'],
      ['about', 'About Servixa'],
    ],
  ],
];
export const PAGES = Object.fromEntries(NAV.flatMap((g) => g[1]));
export const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);
export function Mark({ size = 34 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
      <rect width="40" height="40" rx="9" fill="#a7c9a1" />
      <path d="M10 12.6 24.4 7l7.3 4.3-15.3 6.1z" fill="#f4faed" />
      <path d="m10 12.6 6.4 4.8 13.7 6.1-6.4 4.5L10 21.2z" fill="#447759" />
      <path d="m9 27.6 15.4-6.1 6.6 4.7L16.2 33z" fill="#f7fbef" />
      <path d="m10 12.6 6.4 4.8L31.7 11.3v4.3L18.1 21z" fill="#dbead1" />
    </svg>
  );
}
export function Brand() {
  return (
    <div className="brand">
      <Mark />
      <div>
        <strong>Servixa</strong>
        <span>Raw Materials ERP</span>
      </div>
    </div>
  );
}
export function Button({
  children,
  icon,
  end,
  variant = 'secondary',
  size = '',
  className = '',
  ...props
}) {
  return (
    <button type="button" className={`btn ${variant} ${size} ${className}`} {...props}>
      {icon && <Icon name={icon} size={16} />} {children}
      {end && <Icon name={end} size={15} />}
    </button>
  );
}
export function IconButton({ icon, label, ...p }) {
  return (
    <button type="button" className="icon-btn" title={label} aria-label={label} {...p}>
      <Icon name={icon} />
    </button>
  );
}
export const Badge = ({ children, tone = 'green', dot = false }) => (
  <span className={`badge ${tone}`}>
    {dot && <i />}
    {children}
  </span>
);
export function Field({ label, hint, children, wide = false }) {
  const fieldId = useId(),
    labelId = fieldId + '-label',
    hintId = fieldId + '-hint';
  function bind(child) {
    if (!React.isValidElement(child)) return child;
    if (['input', 'textarea', 'select'].includes(child.type) || child.type === Select)
      return React.cloneElement(child, {
        id: fieldId,
        'aria-labelledby': child.props['aria-label'] ? undefined : labelId,
        'aria-describedby': hint ? hintId : undefined,
      });
    if (child.type === 'span')
      return React.cloneElement(child, {}, React.Children.map(child.props.children, bind));
    return child;
  }
  return (
    <div className={`field ${wide ? 'wide' : ''}`}>
      <label id={labelId} htmlFor={fieldId}>
        {label}
      </label>
      {React.Children.map(children, bind)}
      {hint && <small id={hintId}>{hint}</small>}
    </div>
  );
}
export function Empty({ icon = 'open', title, detail, children, compact = false }) {
  return (
    <div className={`empty ${compact ? 'small' : ''}`}>
      <div className="empty-icon">
        <Icon name={icon} size={compact ? 20 : 25} />
      </div>
      <strong>{title}</strong>
      {detail && <p>{detail}</p>}
      {children}
    </div>
  );
}
export function Modal({ title, subtitle, children, onClose, wide = false, className = '' }) {
  const ref = useRef(null),
    id = useId(),
    closing = useRef(onClose);
  closing.current = onClose;
  React.useLayoutEffect(() => {
    const old = document.activeElement,
      prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const node = ref.current;
    const background = document.querySelector('.app');
    if (background) background.inert = true;
    (
      node.querySelector('[data-autofocus]') ||
      node.querySelector('input:not([type="file"]),select,textarea') ||
      node
    ).focus();
    const key = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closing.current();
      }
      if (e.key === 'Tab') {
        const list = [
          ...node.querySelectorAll(
            'button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href],[tabindex="0"]',
          ),
        ].filter((n) => n.offsetParent !== null);
        if (!list.length) {
          e.preventDefault();
          return;
        }
        if (e.shiftKey && document.activeElement === list[0]) {
          e.preventDefault();
          list.at(-1).focus();
        } else if (!e.shiftKey && document.activeElement === list.at(-1)) {
          e.preventDefault();
          list[0].focus();
        }
      }
    };
    node.addEventListener('keydown', key);
    return () => {
      if (background) background.inert = false;
      node.removeEventListener('keydown', key);
      document.body.style.overflow = prev;
      old?.focus?.();
    };
  }, []);
  return (
    <div
      className="scrim"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        className={`modal ${wide ? 'wide-modal' : ''} ${className}`}
      >
        <header className="modal-head">
          <div>
            <h2 id={id}>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <IconButton icon="close" label="Close dialog" onClick={onClose} />
        </header>
        {children}
      </section>
    </div>
  );
}
export function Form({
  onSave,
  onClose,
  submit = 'Save changes',
  children,
  footer,
  destructive = false,
}) {
  const [err, setErr] = useState(''),
    [busy, setBusy] = useState(false),
    lock = useRef(false);
  return (
    <form
      className="dialog-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (lock.current) return;
        lock.current = true;
        setBusy(true);
        setErr('');
        try {
          await onSave(Object.fromEntries(new FormData(e.currentTarget)));
        } catch (ex) {
          setErr(ex.message || 'Could not save the record.');
        } finally {
          lock.current = false;
          setBusy(false);
        }
      }}
    >
      <div className="form-body">
        {children}
        {err && (
          <div className="form-error" role="alert">
            <Icon name="alert" size={16} />
            {err}
          </div>
        )}
      </div>
      <footer className="modal-foot">
        {footer}
        <div className="spacer" />
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button
          type="submit"
          variant={destructive ? 'danger' : 'primary'}
          disabled={busy}
          icon={busy ? 'loading' : undefined}
        >
          {busy ? 'Saving…' : submit}
        </Button>
      </footer>
    </form>
  );
}
export function PageHead({ title, description, children }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      <div className="head-actions">{children}</div>
    </div>
  );
}
export function PanelHead({ title, children, caption }) {
  return (
    <div className="panel-head">
      <div>
        <h2>{title}</h2>
        {caption && <p>{caption}</p>}
      </div>
      <div className="panel-actions">{children}</div>
    </div>
  );
}
export function SearchBox({ value, onChange, placeholder = 'Search records…' }) {
  return (
    <div className="searchbox">
      <Icon name="search" size={16} />
      <input
        aria-label={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
      {value && <IconButton icon="close" label="Clear search" onClick={() => onChange('')} />}
    </div>
  );
}
export function Tabs({ values, active, onChange }) {
  return (
    <div className="tabs" aria-label="Section tabs">
      {values.map((v) => (
        <button
          key={v}
          className={active === v ? 'active' : ''}
          aria-pressed={active === v}
          onClick={() => onChange(v)}
        >
          {v}
        </button>
      ))}
    </div>
  );
}
export function Table({
  columns,
  rows,
  onRow,
  empty,
  compact = false,
  perPage = 12,
  initialSort,
  footer = true,
}) {
  const [page, setPage] = useState(0),
    [sort, setSort] = useState(initialSort || null);
  const sorted = React.useMemo(() => {
    if (!sort) return rows;
    const c = columns.find((c) => c.key === sort.key);
    if (!c) return rows;
    const val = (r) => (c.value ? c.value(r) : r[c.key]);
    return [...rows].sort((a, b) => {
      const x = val(a),
        y = val(b);
      return (
        (typeof x === 'number' && typeof y === 'number'
          ? x - y
          : String(x ?? '').localeCompare(String(y ?? ''), undefined, { numeric: true })) * sort.dir
      );
    });
  }, [rows, sort, columns]);
  // Read-only document details and printed invoices must show every line.
  const pageSize = footer ? perPage : Math.max(1, rows.length);
  const last = Math.max(0, Math.ceil(rows.length / pageSize) - 1),
    p = Math.min(page, last);
  useEffect(() => setPage(0), [rows.length]);
  return (
    <>
      <div className="table-scroll">
        <table className={compact ? 'compact-table' : ''}>
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c.key} className={c.align === 'right' ? 'num' : ''}>
                  {c.sortable ? (
                    <button
                      className="th-sort"
                      onClick={() =>
                        setSort({ key: c.key, dir: sort?.key === c.key ? -sort.dir : 1 })
                      }
                    >
                      {c.label}
                      <Icon
                        name={sort?.key === c.key ? (sort.dir === 1 ? 'up' : 'down') : 'select'}
                        size={12}
                      />
                    </button>
                  ) : (
                    c.label
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.slice(p * pageSize, (p + 1) * pageSize).map((r, j) => (
              <tr
                key={r.id || j}
                className={onRow ? 'clickable' : ''}
                onClick={onRow ? () => onRow(r) : undefined}
                tabIndex={onRow ? 0 : undefined}
                onKeyDown={
                  onRow
                    ? (e) => {
                        if (e.target === e.currentTarget && ['Enter', ' '].includes(e.key)) {
                          e.preventDefault();
                          onRow(r);
                        }
                      }
                    : undefined
                }
              >
                {columns.map((c) => (
                  <td key={c.key} className={c.align === 'right' ? 'num' : ''}>
                    {c.render ? c.render(r) : r[c.key]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length &&
        (empty || (
          <Empty
            icon="search"
            title="No matching records"
            detail="Try a different search or filter."
            compact
          />
        ))}
      {footer && rows.length > 0 && (
        <div className="table-foot">
          <span>
            {p * perPage + 1}–{Math.min((p + 1) * perPage, rows.length)} of{' '}
            {rows.length.toLocaleString()} records
          </span>
          <div>
            <IconButton
              icon="prev"
              label="Previous page"
              disabled={p === 0}
              onClick={() => setPage(p - 1)}
            />
            <span>
              {p + 1} / {last + 1}
            </span>
            <IconButton
              icon="next"
              label="Next page"
              disabled={p === last}
              onClick={() => setPage(p + 1)}
            />
          </div>
        </div>
      )}
    </>
  );
}
export function Select({ children, ...props }) {
  return (
    <span className="select-wrap">
      <select {...props}>{children}</select>
      <Icon name="down" size={14} />
    </span>
  );
}
export const Num = ({ value, code }) => <span className="numeric">{moneyFormat(value, code)}</span>;
export const fmtQ = (v) =>
  new Intl.NumberFormat('en-US', { maximumFractionDigits: 6 }).format(v / Q);
export const fmtDate = (v) =>
  new Date(v.length === 10 ? v + 'T12:00:00' : v).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
export function download(name, content, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([content], { type })),
    a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
export function Meter({ label, value, icon, tone = 'green', detail, onClick }) {
  return (
    <button className={`metric ${tone}`} onClick={onClick}>
      <div className="metric-label">
        <span className="metric-icon">
          <Icon name={icon} size={17} />
        </span>
        {label}
        <Icon name="external" className="metric-arrow" size={15} />
      </div>
      <strong>{value}</strong>
      <span className="metric-foot">{detail}</span>
    </button>
  );
}
export function InlineNote({ children, icon = 'info', tone = '' }) {
  return (
    <div className={`inline-note ${tone}`}>
      <Icon name={icon} size={17} />
      <div>{children}</div>
    </div>
  );
}

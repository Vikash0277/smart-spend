const moneyFormatters = new Map();
const roundFormatters = new Map();

function moneyFormatter(currency) {
  let formatter = moneyFormatters.get(currency);
  if (!formatter) {
    formatter = new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    moneyFormatters.set(currency, formatter);
  }
  return formatter;
}

function roundFormatter(currency) {
  let formatter = roundFormatters.get(currency);
  if (!formatter) {
    formatter = new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency,
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    });
    roundFormatters.set(currency, formatter);
  }
  return formatter;
}

/** Exact money, always two decimals (ledger rows). */
export function fmtMoney(n, currency = 'INR') {
  return moneyFormatter(currency).format(Number(n || 0));
}

/** Aggregate money for KPI and dashboard cards. */
export function fmtMoneyRound(n, currency = 'INR') {
  return roundFormatter(currency).format(Number(n || 0));
}

/** Compact amount for chart labels: 62.4k, 6.1L, 1.2Cr. */
export function fmtCompactAmount(n) {
  const value = Number(n || 0);
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 10000000) return `${sign}${(abs / 10000000).toFixed(abs >= 100000000 ? 0 : 1)}Cr`;
  if (abs >= 100000) return `${sign}${(abs / 100000).toFixed(abs >= 1000000 ? 0 : 1)}L`;
  if (abs >= 1000) return `${sign}${(abs / 1000).toFixed(abs >= 10000 ? 0 : 1)}k`;
  return `${sign}${Math.round(abs)}`;
}

export function fmtDate(d) {
  if (!d) return '—';
  return d;
}

function parseDateParts(d) {
  if (!d) return null;
  const value = String(d).slice(0, 10);
  const [y, m, day] = value.split('-').map(Number);
  if (!y || !m || !day) return null;
  return { y, m, day, date: new Date(y, m - 1, day) };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function fmtShortDate(d) {
  const parts = parseDateParts(d);
  if (!parts) return d || '—';
  return `${String(parts.day).padStart(2, '0')} ${MONTHS[parts.m - 1]}`;
}

export function fmtDateNumeric(d) {
  const parts = parseDateParts(d);
  if (!parts) return d || '—';
  return `${String(parts.day).padStart(2, '0')}/${String(parts.m).padStart(2, '0')}/${String(parts.y).slice(-2)}`;
}

export function fmtMonthLabel(month) {
  if (!month) return '—';
  const [y, m] = month.split('-').map(Number);
  if (!y || !m) return month;
  return `${MONTHS[m - 1]} ${String(y).slice(-2)}`;
}

export function fmtDocType(type) {
  const labels = {
    bank_statement: 'Bank statement',
    credit_card_statement: 'Credit-card statement',
    payment_export: 'Payment export',
    unknown: '—',
  };
  return labels[type] || type || '—';
}

export function fmtStatus(status) {
  const labels = {
    parsed: 'Ready for review',
    processing: 'Parsing',
    uploaded: 'Uploaded',
    committed: 'Committed',
    failed: 'Failed',
    approved: 'Approved',
    pending: 'Pending',
    rejected: 'Rejected',
    suggested: 'Suggested',
    accepted: 'Accepted',
  };
  return labels[status] || status;
}

export function fmtTxType(type) {
  if (!type) return '—';
  return type.charAt(0).toUpperCase() + type.slice(1);
}

export function isoDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function datePresetRange(preset) {
  const now = new Date();
  const startOfMonth = (date) => new Date(date.getFullYear(), date.getMonth(), 1);
  const endOfMonth = (date) => new Date(date.getFullYear(), date.getMonth() + 1, 0);
  if (preset === 'this_month') {
    return { from: isoDate(startOfMonth(now)), to: isoDate(endOfMonth(now)) };
  }
  if (preset === 'last_month') {
    const last = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    return { from: isoDate(startOfMonth(last)), to: isoDate(endOfMonth(last)) };
  }
  if (preset === 'last_30') {
    const from = new Date(now);
    from.setDate(from.getDate() - 29);
    return { from: isoDate(from), to: isoDate(now) };
  }
  if (preset === 'last_90') {
    const from = new Date(now);
    from.setDate(from.getDate() - 89);
    return { from: isoDate(from), to: isoDate(now) };
  }
  if (preset === 'this_year') {
    return { from: `${now.getFullYear()}-01-01`, to: isoDate(now) };
  }
  return { from: '', to: '' };
}

export const DATE_PRESETS = [
  { value: 'all', label: 'All dates' },
  { value: 'this_month', label: 'This month' },
  { value: 'last_month', label: 'Last month' },
  { value: 'last_30', label: 'Last 30 days' },
  { value: 'last_90', label: 'Last 90 days' },
  { value: 'this_year', label: 'This year' },
  { value: 'custom', label: 'Custom range' },
];

export function dateRangeLabel(from, to) {
  if (!from && !to) return 'All dates';
  if (from && !to) return `From ${fmtDateNumeric(from)}`;
  if (!from && to) return `Until ${fmtDateNumeric(to)}`;
  return `${fmtDateNumeric(from)} – ${fmtDateNumeric(to)}`;
}

export function merchantLabel(rows) {
  if (!rows?.length) return '';
  const names = new Set(
    rows
      .map((r) => (r.merchant_normalized || '').trim().toUpperCase())
      .filter(Boolean),
  );
  if (names.size !== 1) return '';
  return [...names][0];
}

const BADGE_COLORS = {
  approved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  pending: 'bg-amber-50 text-amber-800 border-amber-200',
  rejected: 'bg-rose-50 text-rose-700 border-rose-200',
  parsed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  committed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  failed: 'bg-rose-50 text-rose-700 border-rose-200',
  uploaded: 'bg-slate-50 text-slate-600 border-slate-200',
  processing: 'bg-sky-50 text-sky-700 border-sky-200',
  suggested: 'bg-amber-50 text-amber-800 border-amber-200',
  accepted: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  valid: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  warning: 'bg-amber-50 text-amber-800 border-amber-200',
  info: 'bg-sky-50 text-sky-700 border-sky-200',
  neutral: 'bg-stone-100 text-stone-600 border-stone-200',
};

export function badgeColor(status) {
  return BADGE_COLORS[status] || 'bg-stone-100 text-stone-600 border-stone-200';
}

export function confidenceColor(confidence) {
  const pct = Math.round(Number(confidence || 0) * 100);
  if (pct >= 75) return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (pct >= 50) return 'bg-amber-50 text-amber-800 border-amber-200';
  return 'bg-rose-50 text-rose-700 border-rose-200';
}

export function short(s, n = 48) {
  if (!s) return '';
  return s.length > n ? s.slice(0, n) + '…' : s;
}

export function getErrorMessage(e, fallback = 'Something went wrong') {
  return e?.data?.error || e?.error || e?.message || fallback;
}

const moneyFormatters = new Map();

function moneyFormatter(currency) {
  let formatter = moneyFormatters.get(currency);
  if (!formatter) {
    formatter = new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    });
    moneyFormatters.set(currency, formatter);
  }
  return formatter;
}

export function fmtMoney(n, currency = 'INR') {
  return moneyFormatter(currency).format(Number(n || 0));
}

export function fmtDate(d) {
  if (!d) return '—';
  return d;
}

const BADGE_COLORS = {
  approved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  pending: 'bg-amber-50 text-amber-700 border-amber-200',
  rejected: 'bg-rose-50 text-rose-700 border-rose-200',
  parsed: 'bg-sky-50 text-sky-700 border-sky-200',
  committed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  failed: 'bg-rose-50 text-rose-700 border-rose-200',
  uploaded: 'bg-slate-50 text-slate-700 border-slate-200',
  processing: 'bg-amber-50 text-amber-700 border-amber-200',
  suggested: 'bg-amber-50 text-amber-700 border-amber-200',
  accepted: 'bg-emerald-50 text-emerald-700 border-emerald-200',
};

export function badgeColor(status) {
  return BADGE_COLORS[status] || 'bg-slate-50 text-slate-700 border-slate-200';
}

export function short(s, n = 48) {
  if (!s) return '';
  return s.length > n ? s.slice(0, n) + '…' : s;
}

export function getErrorMessage(e, fallback = 'Something went wrong') {
  return e?.data?.error || e?.error || e?.message || fallback;
}

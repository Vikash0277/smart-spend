export function fmtMoney(n, currency = 'INR') {
  const num = Number(n || 0);
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: currency === 'INR' ? 'INR' : currency,
    maximumFractionDigits: 2,
  }).format(num);
}

export function fmtDate(d) {
  if (!d) return '—';
  return d;
}

export function badgeColor(status) {
  const map = {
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
  return map[status] || 'bg-slate-50 text-slate-700 border-slate-200';
}

export function short(s, n = 48) {
  if (!s) return '';
  return s.length > n ? s.slice(0, n) + '…' : s;
}

export function getErrorMessage(e, fallback = 'Something went wrong') {
  return e?.data?.error || e?.error || e?.message || fallback;
}

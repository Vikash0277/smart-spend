import { useRef, useState } from 'react';
import { X, AlertCircle, CheckCircle2, Info, LoaderCircle } from 'lucide-react';
import { badgeColor, fmtStatus } from '../utils';

export function AsyncButton({ onClick, disabled = false, busy = false, loadingText, children, type = 'button', ...props }) {
  const [pending, setPending] = useState(false);
  const pendingRef = useRef(false);
  const isBusy = pending || busy;

  const handleClick = async (event) => {
    if (disabled || busy || pendingRef.current) {
      event.preventDefault();
      return;
    }
    if (!onClick) return;
    pendingRef.current = true;
    setPending(true);
    try {
      await onClick(event);
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  };

  return (
    <button
      {...props}
      type={type}
      onClick={handleClick}
      disabled={disabled || isBusy}
      aria-busy={isBusy || undefined}
    >
      {isBusy && <LoaderCircle size={14} className="shrink-0 animate-spin" />}
      {isBusy && loadingText ? loadingText : children}
    </button>
  );
}

export function PageHeader({ title, subtitle, actions, updating }) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.02em] text-[var(--text)] sm:text-[28px]">{title}</h1>
          {updating && (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--brand)] bg-[var(--brand-soft)] border border-[var(--brand-2)] px-2 py-0.5 rounded-full">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--brand)] animate-pulse" />
              Updating
            </span>
          )}
        </div>
        {subtitle && <p className="mt-1 text-sm text-[var(--muted)]">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5 sm:shrink-0">{actions}</div>}
    </div>
  );
}

export function Card({ title, subtitle, actions, children, className = '', bodyClassName = '' }) {
  return (
    <section className={`card-surface ${className}`}>
      {(title || subtitle || actions) && (
        <div className="flex flex-col gap-2 border-b border-[var(--border)] px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="min-w-0">
            {title && <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--text)]">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-xs text-[var(--muted)]">{subtitle}</p>}
          </div>
          {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={`p-4 sm:p-5 ${bodyClassName}`}>{children}</div>
    </section>
  );
}

export function StatCard({ label, value, sub, tone, icon: Icon, className = '', featured = false }) {
  const toneMap = {
    good: 'text-[var(--text)]',
    bad: 'text-[var(--text)]',
    warn: 'text-[#b45309]',
  };
  const valueClass = toneMap[tone] || 'text-[var(--text)]';

  return (
    <div
      className={`card-surface flex min-h-[120px] flex-col justify-center px-5 py-4 ${
        featured ? 'border-amber-400/80 shadow-[0_0_0_1px_rgba(245,158,11,0.08)]' : ''
      } ${className}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--muted)]">{label}</span>
        {Icon && <Icon size={15} className="text-[var(--muted)]" />}
      </div>
      <div className={`mt-2 text-[27px] font-semibold leading-none tracking-[-0.02em] tabular-nums sm:text-[30px] ${valueClass}`}>
        {value}
      </div>
      {sub && <div className={`mt-2 text-xs leading-snug ${featured ? 'text-[#9a6708]' : 'text-[var(--muted)]'}`}>{sub}</div>}
    </div>
  );
}

export function StatusBadge({ status, children, tone }) {
  const key = tone || status;
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium leading-5 ${badgeColor(key)}`}>
      {children ?? fmtStatus(status)}
    </span>
  );
}

export function AlertBanner({ type = 'ok', message, onClose }) {
  if (!message) return null;
  const styles = {
    err: 'bg-rose-50 text-rose-800 border-rose-200',
    ok: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    info: 'bg-sky-50 text-sky-800 border-sky-200',
  };
  const Icon = type === 'err' ? AlertCircle : type === 'info' ? Info : CheckCircle2;

  return (
    <div className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${styles[type] || styles.info}`}>
      <div className="flex items-start gap-2.5">
        <Icon size={17} className="mt-0.5 shrink-0" />
        <span>{message}</span>
      </div>
      {onClose && (
        <button type="button" onClick={onClose} className="p-0.5 opacity-60 hover:opacity-100" aria-label="Dismiss message">
          <X size={15} />
        </button>
      )}
    </div>
  );
}

export function Field({ label, children, className = '' }) {
  return (
    <label className={`block ${className}`}>
      <div className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.05em] text-[var(--muted)]">{label}</div>
      {children}
    </label>
  );
}

export function EmptyState({ icon: Icon, title, description, action }) {
  return (
    <div className="flex flex-col items-center justify-center px-4 py-10 text-center">
      {Icon && (
        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-stone-100 text-stone-400">
          <Icon size={20} />
        </div>
      )}
      <p className="text-sm font-medium text-[var(--text)]">{title}</p>
      {description && <p className="mt-1 max-w-sm text-xs leading-relaxed text-[var(--muted)]">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function BarRow({ label, amount, max, sub }) {
  const pct = max > 0 ? Math.max(2, Math.round((Number(amount || 0) / max) * 100)) : 0;
  return (
    <div className="space-y-1.5 sm:grid sm:grid-cols-[minmax(110px,150px)_1fr_auto] sm:items-center sm:gap-3 sm:space-y-0">
      <div className="flex min-w-0 items-baseline justify-between gap-2 sm:block">
        <span className="block min-w-0 truncate text-[13px] font-medium text-[var(--text)]" title={label}>{label}</span>
        <span className="shrink-0 text-[13px] font-semibold tabular-nums text-[var(--text)] sm:hidden">{amount}</span>
        {sub && <span className="block truncate text-[11px] text-[var(--muted)]">{sub}</span>}
      </div>
      <div className="bar-track">
        <div className="bar-fill" style={{ width: `${pct}%` }} />
      </div>
      <span className="hidden min-w-[88px] text-right text-[13px] font-semibold tabular-nums text-[var(--text)] sm:block">{amount}</span>
    </div>
  );
}

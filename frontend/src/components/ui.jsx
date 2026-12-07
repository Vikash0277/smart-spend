import { X, AlertCircle, CheckCircle2, Info } from 'lucide-react';
import { badgeColor } from '../utils';

export function PageHeader({ title, subtitle, actions, updating }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
      <div>
        <div className="flex items-center gap-2.5">
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text)]">{title}</h1>
          {updating && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--brand)] bg-[var(--brand-soft)] border border-[var(--brand-2)] px-2 py-0.5 rounded-full">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--brand)] animate-pulse" />
              Updating
            </span>
          )}
        </div>
        {subtitle && <p className="text-sm text-[var(--muted)] mt-1">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2.5 shrink-0">{actions}</div>}
    </div>
  );
}

export function Card({ title, subtitle, actions, children, className = '', bodyClassName = '' }) {
  return (
    <section className={`bg-white border border-[var(--border)] rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] ${className}`}>
      {(title || subtitle || actions) && (
        <div className="px-5 py-4 border-b border-[var(--border)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            {title && <h2 className="text-[15px] font-semibold text-[var(--text)]">{title}</h2>}
            {subtitle && <p className="text-xs text-[var(--muted)] mt-0.5">{subtitle}</p>}
          </div>
          {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
        </div>
      )}
      <div className={`p-5 ${bodyClassName}`}>{children}</div>
    </section>
  );
}

export function StatCard({ label, value, sub, tone, icon: Icon }) {
  const toneMap = {
    good: 'text-emerald-700',
    bad: 'text-rose-600',
    warn: 'text-amber-600',
  };
  const iconBgMap = {
    good: 'bg-emerald-50 text-emerald-700 border-emerald-100',
    bad: 'bg-rose-50 text-rose-600 border-rose-100',
    warn: 'bg-amber-50 text-amber-600 border-amber-100',
  };
  const valueClass = toneMap[tone] || 'text-[var(--text)]';
  const iconClass = iconBgMap[tone] || 'bg-slate-50 text-slate-600 border-slate-200';

  return (
    <div className="bg-white border border-[var(--border)] rounded-xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] flex flex-col justify-between">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium uppercase tracking-wider text-[var(--muted)]">{label}</span>
        {Icon && (
          <span className={`h-8 w-8 rounded-lg border flex items-center justify-center ${iconClass}`}>
            <Icon size={16} />
          </span>
        )}
      </div>
      <div className={`text-2xl font-semibold mt-2 tabular-nums tracking-tight ${valueClass}`}>{value}</div>
      {sub && <div className="text-xs text-[var(--muted)] mt-1">{sub}</div>}
    </div>
  );
}

export function StatusBadge({ status, children }) {
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full border text-xs font-medium capitalize ${badgeColor(status)}`}>
      {children ?? status}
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
    <div className={`flex items-start justify-between gap-3 px-4 py-3 rounded-xl text-sm border ${styles[type] || styles.info}`}>
      <div className="flex items-start gap-2.5">
        <Icon size={17} className="shrink-0 mt-0.5" />
        <span>{message}</span>
      </div>
      {onClose && (
        <button type="button" onClick={onClose} className="opacity-60 hover:opacity-100 p-0.5" aria-label="Dismiss message">
          <X size={15} />
        </button>
      )}
    </div>
  );
}

export function Field({ label, children, className = '' }) {
  return (
    <label className={`block ${className}`}>
      <div className="text-xs font-medium text-[var(--muted)] mb-1.5">{label}</div>
      {children}
    </label>
  );
}

export function EmptyState({ icon: Icon, title, description, action }) {
  return (
    <div className="py-10 px-4 flex flex-col items-center justify-center text-center">
      {Icon && (
        <div className="h-11 w-11 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mb-3">
          <Icon size={20} />
        </div>
      )}
      <p className="text-sm font-medium text-[var(--text)]">{title}</p>
      {description && <p className="text-xs text-[var(--muted)] mt-1 max-w-sm">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

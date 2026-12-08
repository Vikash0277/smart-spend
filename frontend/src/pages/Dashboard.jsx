import { useMemo, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { useGetSummaryQuery } from '../features/api/apiSlice';
import {
  fmtMoneyRound,
  fmtCompactAmount,
  fmtMonthLabel,
  datePresetRange,
  DATE_PRESETS,
  getErrorMessage,
} from '../utils';
import { AsyncButton, PageHeader, Card, StatCard, BarRow, AlertBanner, EmptyState, Field } from '../components/ui';

const EMPTY_FILTERS = { date_from: '', date_to: '', account: '', payment_method: '', category: '' };

function DashboardSkeleton() {
  return (
    <div className="space-y-5">
      <div className="h-9 w-48 animate-pulse rounded-lg bg-stone-200/80" />
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-[120px] animate-pulse rounded-xl border border-[var(--border)] bg-white" />
        ))}
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <div className="h-80 animate-pulse rounded-xl border border-[var(--border)] bg-white" />
        <div className="h-80 animate-pulse rounded-xl border border-[var(--border)] bg-white" />
      </div>
    </div>
  );
}

export default function Dashboard() {
  const [preset, setPreset] = useState('all');
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [applied, setApplied] = useState(EMPTY_FILTERS);
  const { data, isLoading, isFetching, error, refetch } = useGetSummaryQuery(applied);

  const hasActiveFilters = Object.values(applied).some(Boolean);

  const applyPreset = (value) => {
    setPreset(value);
    if (value === 'custom') return;
    const range = datePresetRange(value);
    const next = { ...filters, ...range };
    setFilters(next);
    setApplied(next);
  };

  const applyFilter = (key, value) => {
    const next = { ...filters, [key]: value };
    setFilters(next);
    setApplied(next);
  };

  const applyCustom = (e) => {
    e.preventDefault();
    setApplied(filters);
  };

  const reset = () => {
    setPreset('all');
    setFilters(EMPTY_FILTERS);
    setApplied(EMPTY_FILTERS);
  };

  const chartData = useMemo(() => {
    if (!data) return null;
    const spentCategories = (data.byCategory || [])
      .filter((r) => Number(r.spent) > 0)
      .slice(0, 8);
    const months = data.byMonth || [];
    const maxMonth = Math.max(0, ...months.map((m) => Number(m.expenses) || 0));

    const accountMap = new Map();
    (data.byAccount || []).forEach((row) => {
      const key = row.account || 'Unknown';
      const current = accountMap.get(key) || { account: key, spent: 0, inflow: 0 };
      current.spent += Number(row.spent) || 0;
      current.inflow += Number(row.inflow) || 0;
      accountMap.set(key, current);
    });
    const accounts = [...accountMap.values()].sort((a, b) => b.spent - a.spent).slice(0, 6);
    const merchants = (data.byMerchant || []).filter((m) => Number(m.spent) > 0).slice(0, 6);

    return {
      spentCategories,
      months,
      maxMonth,
      accounts,
      maxAccount: Math.max(0, ...accounts.map((a) => a.spent)),
      merchants,
      maxMerchant: Math.max(0, ...merchants.map((m) => Number(m.spent) || 0)),
    };
  }, [data]);

  if (isLoading) return <DashboardSkeleton />;

  if (error) {
    return (
      <div className="space-y-4">
        <PageHeader title="Dashboard" />
        <AlertBanner type="err" message={getErrorMessage(error, 'Failed to load dashboard summary')} />
        <AsyncButton onClick={refetch} loadingText="Loading…" className="btn-secondary">
          <RotateCcw size={15} /> Retry
        </AsyncButton>
      </div>
    );
  }

  if (!data || !chartData) return null;

  const { totals, pending, filters: filterOpts } = data;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Dashboard"
        updating={isFetching}
        actions={
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
            <select
              value={preset}
              onChange={(e) => applyPreset(e.target.value)}
              className="inp inp-sm col-span-2 w-full sm:col-span-1 sm:w-auto"
              aria-label="Date range"
            >
              {DATE_PRESETS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
            </select>
            <select
              value={filters.account}
              onChange={(e) => applyFilter('account', e.target.value)}
              className="inp inp-sm w-full sm:w-auto"
              aria-label="Account"
            >
              <option value="">All accounts</option>
              {(filterOpts?.accounts || []).map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
            <select
              value={filters.payment_method}
              onChange={(e) => applyFilter('payment_method', e.target.value)}
              className="inp inp-sm w-full sm:w-auto"
              aria-label="Payment method"
            >
              <option value="">All methods</option>
              {(filterOpts?.paymentMethods || []).map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
            <select
              value={filters.category}
              onChange={(e) => applyFilter('category', e.target.value)}
              className="inp inp-sm w-full sm:w-auto"
              aria-label="Category"
            >
              <option value="">All categories</option>
              {(filterOpts?.categories || []).map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
            {hasActiveFilters && (
              <AsyncButton type="button" onClick={reset} busy={isFetching} loadingText="Updating…" className="btn-quiet col-span-2 sm:col-span-1">
                Reset
              </AsyncButton>
            )}
          </div>
        }
      />

      {preset === 'custom' && (
        <form onSubmit={applyCustom} className="card-surface flex flex-wrap items-end gap-3 p-4">
          <Field label="From">
            <input type="date" value={filters.date_from} onChange={(e) => setFilters((f) => ({ ...f, date_from: e.target.value }))} className="inp w-full" />
          </Field>
          <Field label="To">
            <input type="date" value={filters.date_to} onChange={(e) => setFilters((f) => ({ ...f, date_to: e.target.value }))} className="inp w-full" />
          </Field>
          <AsyncButton type="submit" busy={isFetching} loadingText="Applying…" className="btn-primary">Apply range</AsyncButton>
          <AsyncButton type="button" onClick={reset} busy={isFetching} loadingText="Clearing…" className="btn-secondary">Clear</AsyncButton>
        </form>
      )}

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard
          label="Total income"
          value={fmtMoneyRound(totals.total_income)}
          sub="Approved credits, excl. transfers and refunds"
        />
        <StatCard
          label="Total expenses"
          value={fmtMoneyRound(totals.total_expenses)}
          sub="Approved debits, excl. transfers and card bills"
        />
        <StatCard
          label="Net savings"
          value={fmtMoneyRound(totals.net)}
          sub={`${Number(totals.transaction_count || 0).toLocaleString('en-IN')} approved transactions`}
        />
        <StatCard
          label="Awaiting review"
          value={pending.count}
          sub={`${fmtMoneyRound(pending.value)} not included in any total yet`}
          tone={pending.count > 0 ? 'warn' : undefined}
          featured={pending.count > 0}
        />
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card title="Spend by category">
          {chartData.spentCategories.length === 0 ? (
            <EmptyState title="No spend yet" description="Approve parsed transactions to see category totals." />
          ) : (
            <div className="space-y-3.5">
              {chartData.spentCategories.map((row) => (
                <BarRow
                  key={row.category}
                  label={row.category}
                  amount={fmtMoneyRound(row.spent)}
                  max={Math.max(...chartData.spentCategories.map((r) => Number(r.spent) || 0))}
                />
              ))}
            </div>
          )}
        </Card>

        <Card title="Monthly expenditure">
          {chartData.months.length === 0 ? (
            <EmptyState title="No monthly trend" description="Upload and approve statements to visualize cashflow." />
          ) : (
            <div className="scroll-thin overflow-x-auto pb-1">
              <div className="flex min-w-[420px] items-end gap-4 px-1 pt-7">
                {chartData.months.map((month) => {
                  const value = Number(month.expenses) || 0;
                  const height = chartData.maxMonth > 0 ? Math.max(6, Math.round((value / chartData.maxMonth) * 132)) : 6;
                  return (
                    <div key={month.month} className="flex min-w-[42px] flex-1 flex-col items-center gap-2">
                      <span className="text-[11px] font-medium tabular-nums text-[var(--muted)]">
                        {fmtCompactAmount(value)}
                      </span>
                      <div
                        className="w-full max-w-[54px] rounded-t-[4px] bg-[var(--brand)]"
                        style={{ height: `${height}px` }}
                        title={`${fmtMonthLabel(month.month)} · ${fmtMoneyRound(value)}`}
                      />
                      <span className="text-[11px] text-[var(--muted)]">{fmtMonthLabel(month.month)}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </Card>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card title="By account and payment method">
          {chartData.accounts.length === 0 ? (
            <EmptyState title="No account data" description="Account names appear once statements are parsed." />
          ) : (
            <div className="space-y-3.5">
              {chartData.accounts.map((row) => (
                <BarRow
                  key={row.account}
                  label={row.account}
                  amount={fmtMoneyRound(row.spent)}
                  max={chartData.maxAccount}
                />
              ))}
            </div>
          )}
        </Card>

        <Card title="Top merchants">
          {chartData.merchants.length === 0 ? (
            <EmptyState title="No merchant data" description="Merchant totals appear after categorization." />
          ) : (
            <div className="space-y-3.5">
              {chartData.merchants.map((row) => (
                <BarRow
                  key={row.merchant}
                  label={row.merchant}
                  amount={fmtMoneyRound(row.spent)}
                  max={chartData.maxMerchant}
                />
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  TrendingUp,
  TrendingDown,
  Scale,
  Receipt,
  Clock,
  SlidersHorizontal,
  Info,
  RotateCcw,
} from 'lucide-react';
import {
  ResponsiveContainer,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
  Legend,
  AreaChart,
  Area,
} from 'recharts';
import { useGetSummaryQuery } from '../features/api/apiSlice';
import { fmtMoney, getErrorMessage } from '../utils';
import { PageHeader, Card, StatCard, Field, EmptyState, AlertBanner } from '../components/ui';

const COLORS = [
  '#15803d',
  '#2563eb',
  '#d97706',
  '#dc2626',
  '#7c3aed',
  '#0d9488',
  '#db2777',
  '#65a30d',
  '#ca8a04',
  '#475569',
];

const EMPTY_FILTERS = { date_from: '', date_to: '', account: '', payment_method: '', category: '' };

export default function Dashboard() {
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [applied, setApplied] = useState(EMPTY_FILTERS);
  const { data, isLoading, isFetching, error, refetch } = useGetSummaryQuery(applied);

  const onApply = (e) => {
    e.preventDefault();
    setApplied(filters);
  };
  const onReset = () => {
    setFilters(EMPTY_FILTERS);
    setApplied(EMPTY_FILTERS);
  };

  const hasActiveFilters = Object.values(applied).some(Boolean);

  if (isLoading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Dashboard" subtitle="Loading consolidated ledger analytics…" />
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-28 rounded-xl bg-white border border-[var(--border)] animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          <div className="h-80 rounded-xl bg-white border border-[var(--border)] animate-pulse" />
          <div className="h-80 rounded-xl bg-white border border-[var(--border)] animate-pulse" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-4">
        <PageHeader title="Dashboard" />
        <AlertBanner
          type="err"
          message={getErrorMessage(error, 'Failed to load dashboard summary')}
        />
        <button onClick={refetch} className="btn-secondary">
          <RotateCcw size={15} /> Retry
        </button>
      </div>
    );
  }

  if (!data) return null;

  const { totals, pending, byCategory, byMonth, byAccount, byMerchant, filters: filterOpts, rules } = data;
  const spentCategories = byCategory.filter((c) => c.spent > 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        subtitle="Consolidated view of approved, non-excluded transactions across all statements."
        updating={isFetching}
        actions={
          pending.count > 0 && (
            <Link to="/review" className="btn-secondary text-amber-700 border-amber-200 bg-amber-50 hover:bg-amber-100">
              <Clock size={15} />
              Review {pending.count} pending
            </Link>
          )
        }
      />

      {/* Filter Bar */}
      <form
        onSubmit={onApply}
        className="bg-white border border-[var(--border)] rounded-xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
      >
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--muted)] mb-3">
          <SlidersHorizontal size={13} />
          Filters
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
          <Field label="From">
            <input
              type="date"
              value={filters.date_from}
              onChange={(e) => setFilters((f) => ({ ...f, date_from: e.target.value }))}
              className="inp w-full"
            />
          </Field>
          <Field label="To">
            <input
              type="date"
              value={filters.date_to}
              onChange={(e) => setFilters((f) => ({ ...f, date_to: e.target.value }))}
              className="inp w-full"
            />
          </Field>
          <Field label="Account">
            <select
              value={filters.account}
              onChange={(e) => setFilters((f) => ({ ...f, account: e.target.value }))}
              className="inp w-full"
            >
              <option value="">All accounts</option>
              {filterOpts.accounts.map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
          </Field>
          <Field label="Payment method">
            <select
              value={filters.payment_method}
              onChange={(e) => setFilters((f) => ({ ...f, payment_method: e.target.value }))}
              className="inp w-full"
            >
              <option value="">All methods</option>
              {filterOpts.paymentMethods.map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
          </Field>
          <Field label="Category">
            <select
              value={filters.category}
              onChange={(e) => setFilters((f) => ({ ...f, category: e.target.value }))}
              className="inp w-full"
            >
              <option value="">All categories</option>
              {filterOpts.categories.map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
          </Field>
          <div className="flex gap-2">
            <button type="submit" className="btn-primary flex-1">Apply</button>
            {hasActiveFilters && (
              <button type="button" onClick={onReset} className="btn-secondary">Reset</button>
            )}
          </div>
        </div>
      </form>

      {/* KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
        <StatCard
          label="Total income"
          value={fmtMoney(totals.total_income)}
          tone="good"
          sub="Approved, non-excluded inflows"
          icon={TrendingUp}
        />
        <StatCard
          label="Total expenses"
          value={fmtMoney(totals.total_expenses)}
          tone="bad"
          sub="Approved, non-excluded outflows"
          icon={TrendingDown}
        />
        <StatCard
          label="Net cashflow"
          value={fmtMoney(totals.net)}
          tone={totals.net >= 0 ? 'good' : 'bad'}
          sub="Income minus expenses"
          icon={Scale}
        />
        <StatCard
          label="Transactions"
          value={totals.transaction_count}
          sub="Counted in totals"
          icon={Receipt}
        />
        <StatCard
          label="Awaiting review"
          value={pending.count}
          sub={`${fmtMoney(pending.value)} by value`}
          tone={pending.count > 0 ? 'warn' : undefined}
          icon={Clock}
        />
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <Card title="Monthly trend" subtitle="Income vs expenses (approved, non-excluded)">
          {byMonth.length === 0 ? (
            <EmptyState title="No monthly trend data" description="Upload and approve statements to visualize cashflow over time." />
          ) : (
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={byMonth} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="incomeGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#15803d" stopOpacity={0.2} />
                      <stop offset="95%" stopColor="#15803d" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="expenseGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#dc2626" stopOpacity={0.18} />
                      <stop offset="95%" stopColor="#dc2626" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    formatter={(v) => fmtMoney(v)}
                    contentStyle={{ borderRadius: '10px', border: '1px solid #e2e8f0', fontSize: '12px' }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Area type="monotone" dataKey="income" stroke="#15803d" fill="url(#incomeGrad)" strokeWidth={2} name="Income" />
                  <Area type="monotone" dataKey="expenses" stroke="#dc2626" fill="url(#expenseGrad)" strokeWidth={2} name="Expenses" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card title="Spend by category" subtitle="Expense share across approved categories">
          {spentCategories.length === 0 ? (
            <EmptyState title="No category spend data" description="No approved expense transactions match the current filters." />
          ) : (
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={spentCategories}
                    dataKey="spent"
                    nameKey="category"
                    innerRadius={58}
                    outerRadius={96}
                    paddingAngle={2}
                  >
                    {spentCategories.map((_, i) => (
                      <Cell key={i} fill={COLORS[i % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(v) => fmtMoney(v)}
                    contentStyle={{ borderRadius: '10px', border: '1px solid #e2e8f0', fontSize: '12px' }}
                  />
                  <Legend layout="vertical" align="right" verticalAlign="middle" wrapperStyle={{ fontSize: '12px' }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
      </div>

      {/* Breakdown Tables */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <Card title="By account / payment method" subtitle="Where money moved" bodyClassName="p-0">
          <div className="overflow-auto">
            <table className="text-sm">
              <thead className="bg-slate-50/80">
                <tr className="text-left text-xs uppercase tracking-wider text-[var(--muted)] border-b border-[var(--border)]">
                  <th className="py-3 px-5">Account</th>
                  <th className="py-3 px-3">Method</th>
                  <th className="py-3 px-3 text-right">Spent</th>
                  <th className="py-3 px-3 text-right">Inflow</th>
                  <th className="py-3 px-5 text-right">Txns</th>
                </tr>
              </thead>
              <tbody>
                {byAccount.map((r, i) => (
                  <tr key={i} className="border-b border-[var(--border)] last:border-0 hover:bg-slate-50/60">
                    <td className="py-3 px-5 font-medium">{r.account}</td>
                    <td className="py-3 px-3 text-[var(--muted)]">{r.payment_method}</td>
                    <td className="py-3 px-3 text-right tabular-nums text-rose-600">{fmtMoney(r.spent)}</td>
                    <td className="py-3 px-3 text-right tabular-nums text-emerald-700">{fmtMoney(r.inflow)}</td>
                    <td className="py-3 px-5 text-right tabular-nums text-[var(--muted)]">{r.count}</td>
                  </tr>
                ))}
                {byAccount.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-[var(--muted)]">No account data</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <Card title="Top merchants" subtitle="Highest spend by normalized merchant" bodyClassName="p-0">
          <div className="overflow-auto">
            <table className="text-sm">
              <thead className="bg-slate-50/80">
                <tr className="text-left text-xs uppercase tracking-wider text-[var(--muted)] border-b border-[var(--border)]">
                  <th className="py-3 px-5">Merchant</th>
                  <th className="py-3 px-3 text-right">Spent</th>
                  <th className="py-3 px-5 text-right">Txns</th>
                </tr>
              </thead>
              <tbody>
                {byMerchant.map((r, i) => (
                  <tr key={i} className="border-b border-[var(--border)] last:border-0 hover:bg-slate-50/60">
                    <td className="py-3 px-5 font-medium">{r.merchant}</td>
                    <td className="py-3 px-3 text-right tabular-nums text-rose-600">{fmtMoney(r.spent)}</td>
                    <td className="py-3 px-5 text-right tabular-nums text-[var(--muted)]">{r.count}</td>
                  </tr>
                ))}
                {byMerchant.length === 0 && (
                  <tr>
                    <td colSpan={3} className="py-8 text-center text-[var(--muted)]">No merchant data</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      {/* Calculation Rules */}
      <div className="bg-[var(--brand-soft)] border border-[var(--brand-2)] rounded-xl p-4 text-sm text-emerald-900">
        <div className="flex items-center gap-2 font-semibold mb-2">
          <Info size={16} className="text-[var(--brand)]" />
          Calculation rules (audit transparency)
        </div>
        <ul className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1.5 text-xs text-emerald-800/90 leading-relaxed">
          <li><span className="font-semibold">Income:</span> {rules.income}</li>
          <li><span className="font-semibold">Expenses:</span> {rules.expenses}</li>
          <li><span className="font-semibold">Excluded:</span> {rules.excluded}</li>
          <li><span className="font-semibold">Scope:</span> {rules.scope}</li>
        </ul>
      </div>
    </div>
  );
}

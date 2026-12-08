import { useEffect, useMemo, useState } from 'react';
import {
  Download,
  Search,
  X,
  Receipt,
  SlidersHorizontal,
  FileSpreadsheet,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import {
  useGetTransactionsQuery,
  useGetCategoriesQuery,
  useGetSummaryQuery,
  useUpdateTransactionMutation,
  useBulkCategorizeMutation,
  useCorrectCategoryMutation,
  downloadTransactionsCsv,
  downloadTransactionsExcel,
} from '../features/api/apiSlice';
import {
  fmtMoney,
  fmtShortDate,
  fmtTxType,
  merchantLabel,
  DATE_PRESETS,
  datePresetRange,
  getErrorMessage,
  short,
} from '../utils';
import { AsyncButton, PageHeader, Card, StatusBadge, AlertBanner, Field, EmptyState } from '../components/ui';

const PAGE_SIZE = 25;

const EMPTY = {
  q: '',
  category: '',
  account: '',
  type: '',
  review_status: '',
  date_from: '',
  date_to: '',
  excluded: '',
};

function categoryPillClass(tx) {
  if (tx.transaction_type === 'transfer' || /credit card payment|transfer/i.test(tx.category || '')) {
    return 'bg-sky-50 text-sky-700 border-sky-200';
  }
  if (tx.transaction_type === 'refund' || /refund/i.test(tx.category || '')) {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  }
  if (tx.review_status === 'pending') return 'bg-amber-50 text-amber-800 border-amber-200';
  return 'bg-emerald-50 text-emerald-700 border-emerald-200';
}

function CategoryPill({ tx }) {
  const pct = Math.round(Number(tx.confidence_score || 0) * 100);
  const showConfidence = pct > 0 && pct < 75 && tx.review_status === 'pending';
  return (
    <span className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium ${categoryPillClass(tx)}`}>
      {tx.category || 'Uncategorized'}
      {showConfidence && <span className="opacity-70">· {pct}%</span>}
    </span>
  );
}

export default function TransactionsPage() {
  const [filters, setFilters] = useState(EMPTY);
  const [applied, setApplied] = useState(EMPTY);
  const [preset, setPreset] = useState('all');
  const [showMore, setShowMore] = useState(false);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState({});
  const [bulkCategory, setBulkCategory] = useState('');
  const [editing, setEditing] = useState(null);
  const [msg, setMsg] = useState(null);

  const { data, isLoading, isFetching, error } = useGetTransactionsQuery({
    ...applied,
    limit: PAGE_SIZE,
    offset: (page - 1) * PAGE_SIZE,
  });
  const { data: categories = [] } = useGetCategoriesQuery();
  const { data: summary } = useGetSummaryQuery();
  const [updateTransaction, { isLoading: savingEdit }] = useUpdateTransactionMutation();
  const [bulkCategorize, { isLoading: bulkSaving }] = useBulkCategorizeMutation();
  const [correctCategory, { isLoading: savingCategory }] = useCorrectCategoryMutation();

  const rows = useMemo(() => data?.transactions || [], [data?.transactions]);
  const total = Number(data?.total || 0);
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const start = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const end = Math.min(page * PAGE_SIZE, total);
  const accounts = summary?.filters?.accounts || [];

  const selectedRows = useMemo(() => rows.filter((r) => selected[r.id]), [rows, selected]);
  const selectedIds = selectedRows.map((r) => r.id);
  const selectedMerchant = merchantLabel(selectedRows);
  const allSelected = rows.length > 0 && selectedIds.length === rows.length;
  const hasFilters = Object.values(applied).some(Boolean);

  useEffect(() => {
    const timer = setTimeout(() => {
      setApplied((current) => (current.q === filters.q ? current : { ...current, q: filters.q }));
      setPage(1);
    }, 320);
    return () => clearTimeout(timer);
  }, [filters.q]);

  const updateFilter = (key, value) => {
    const next = { ...filters, [key]: value };
    setFilters(next);
    setApplied(next);
    setPage(1);
    setSelected({});
  };

  const applyPreset = (value) => {
    setPreset(value);
    if (value === 'custom') {
      setFilters((f) => ({ ...f, date_from: '', date_to: '' }));
      return;
    }
    const range = datePresetRange(value);
    const next = { ...filters, ...range };
    setFilters(next);
    setApplied(next);
    setPage(1);
    setSelected({});
  };

  const applyCustomDates = (e) => {
    e.preventDefault();
    setApplied(filters);
    setPage(1);
    setSelected({});
  };

  const reset = () => {
    setFilters(EMPTY);
    setApplied(EMPTY);
    setPreset('all');
    setPage(1);
    setSelected({});
  };

  const toggleAll = () => {
    if (allSelected) {
      setSelected({});
      return;
    }
    const next = {};
    rows.forEach((r) => { next[r.id] = true; });
    setSelected(next);
  };

  const goPage = (nextPage) => {
    setPage(Math.min(Math.max(1, nextPage), pageCount));
    setSelected({});
  };

  const saveEdit = async () => {
    try {
      await updateTransaction({
        id: editing.id,
        description: editing.description,
        merchant_normalized: editing.merchant_normalized,
        category: editing.category,
        transaction_type: editing.transaction_type,
        review_status: editing.review_status,
        transaction_date: editing.transaction_date,
        amount: Number(editing.amount),
        notes: editing.notes,
      }).unwrap();
      setMsg({ type: 'ok', text: 'Transaction updated.' });
      setEditing(null);
    } catch (e) {
      setMsg({ type: 'err', text: getErrorMessage(e) });
    }
  };

  const saveCategoryWithRule = async () => {
    try {
      await correctCategory({ id: editing.id, category: editing.category, learn_rule: true }).unwrap();
      setMsg({ type: 'ok', text: 'Category updated and a rule was learned.' });
      setEditing(null);
    } catch (e) {
      setMsg({ type: 'err', text: getErrorMessage(e) });
    }
  };

  const bulkApply = async (learnRule) => {
    if (!bulkCategory || selectedIds.length === 0) return;
    try {
      await bulkCategorize({ ids: selectedIds, category: bulkCategory, learn_rule: learnRule }).unwrap();
      setMsg({ type: 'ok', text: `Updated ${selectedIds.length} transaction${selectedIds.length === 1 ? '' : 's'}${learnRule && selectedMerchant ? ` and saved a rule for ${selectedMerchant}` : ''}.` });
      setSelected({});
      setBulkCategory('');
    } catch (e) {
      setMsg({ type: 'err', text: getErrorMessage(e) });
    }
  };

  const exportFile = async (format) => {
    try {
      if (format === 'xlsx') await downloadTransactionsExcel(applied);
      else await downloadTransactionsCsv(applied);
    } catch (e) {
      setMsg({ type: 'err', text: `Export failed: ${getErrorMessage(e)}` });
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Transactions"
        updating={isFetching && !isLoading}
        actions={
          <>
            <AsyncButton onClick={() => exportFile('csv')} loadingText="Exporting…" className="btn-secondary flex-1 sm:flex-none">
              <Download size={15} /> Export CSV
            </AsyncButton>
            <AsyncButton onClick={() => exportFile('xlsx')} loadingText="Exporting…" className="btn-secondary flex-1 sm:flex-none">
              <FileSpreadsheet size={15} /> Export Excel
            </AsyncButton>
          </>
        }
      />

      <AlertBanner type={msg?.type} message={msg?.text} onClose={() => setMsg(null)} />
      {error && <AlertBanner type="err" message={getErrorMessage(error, 'Failed to load transactions')} />}

      <div className="card-surface space-y-3 p-4">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
            <input
              value={filters.q}
              onChange={(e) => setFilters((f) => ({ ...f, q: e.target.value }))}
              placeholder="Search merchant or description"
              className="inp w-full pl-9"
              aria-label="Search merchant or description"
            />
          </div>
          <select value={preset} onChange={(e) => applyPreset(e.target.value)} className="inp w-full" aria-label="Date range">
            {DATE_PRESETS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
          <select value={filters.category} onChange={(e) => updateFilter('category', e.target.value)} className="inp w-full" aria-label="Category">
            <option value="">All categories</option>
            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <select value={filters.account} onChange={(e) => updateFilter('account', e.target.value)} className="inp w-full" aria-label="Account">
            <option value="">All accounts</option>
            {accounts.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
          <select value={filters.type} onChange={(e) => updateFilter('type', e.target.value)} className="inp w-full" aria-label="Transaction type">
            <option value="">All types</option>
            {['debit', 'credit', 'refund', 'transfer', 'fee', 'other'].map((t) => <option key={t} value={t}>{fmtTxType(t)}</option>)}
          </select>
        </div>

        {preset === 'custom' && (
          <form onSubmit={applyCustomDates} className="flex flex-wrap items-end gap-2 border-t border-[var(--border)] pt-3">
            <Field label="From">
              <input type="date" value={filters.date_from} onChange={(e) => setFilters((f) => ({ ...f, date_from: e.target.value }))} className="inp" />
            </Field>
            <Field label="To">
              <input type="date" value={filters.date_to} onChange={(e) => setFilters((f) => ({ ...f, date_to: e.target.value }))} className="inp" />
            </Field>
            <button type="submit" className="btn-primary">Apply dates</button>
          </form>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <button type="button" onClick={() => setShowMore((v) => !v)} className="btn-quiet px-2">
            <SlidersHorizontal size={14} /> {showMore ? 'Hide filters' : 'More filters'}
          </button>
          <div className="text-[11px] text-[var(--muted)] tabular-nums">
            Showing {start}–{end} of {total.toLocaleString('en-IN')}
          </div>
        </div>

        {showMore && (
          <div className="grid grid-cols-1 gap-2.5 border-t border-[var(--border)] pt-3 sm:grid-cols-3">
            <Field label="Review status">
              <select value={filters.review_status} onChange={(e) => updateFilter('review_status', e.target.value)} className="inp w-full">
                <option value="">All statuses</option>
                <option value="pending">Pending</option>
                <option value="approved">Approved</option>
                <option value="rejected">Rejected</option>
              </select>
            </Field>
            <Field label="Spend scope">
              <select value={filters.excluded} onChange={(e) => updateFilter('excluded', e.target.value)} className="inp w-full">
                <option value="">All transactions</option>
                <option value="false">Counted in spend only</option>
                <option value="true">Excluded only</option>
              </select>
            </Field>
            <div className="flex items-end">
              {hasFilters && <button type="button" onClick={reset} className="btn-secondary w-full">Reset all filters</button>}
            </div>
          </div>
        )}
      </div>

      {selectedIds.length > 0 && (
        <div className="rounded-xl border border-[var(--brand-2)] bg-[var(--brand-soft)] px-4 py-3">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-col gap-2 text-sm sm:flex-row sm:items-center sm:gap-2">
              <span className="font-semibold">{selectedIds.length} selected.</span>
              <span className="text-[13px] text-[#295e55]">Recategorize as</span>
              <select value={bulkCategory} onChange={(e) => setBulkCategory(e.target.value)} className="inp h-9 text-xs">
                <option value="">Choose category…</option>
                {categories.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              {selectedMerchant && (
                <span className="text-[13px] text-[#295e55]">
                  and save a rule for <span className="font-semibold">“{selectedMerchant}”</span>?
                </span>
              )}
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <AsyncButton
                onClick={() => bulkApply(true)}
                disabled={!bulkCategory || !selectedMerchant || bulkSaving}
                loadingText="Applying…"
                className="btn-primary h-9 px-3.5 text-xs"
                title={selectedMerchant ? 'Apply and learn a rule from this merchant' : 'Select rows from one merchant to learn a rule'}
              >
                Apply and save rule
              </AsyncButton>
              <AsyncButton
                onClick={() => bulkApply(false)}
                disabled={!bulkCategory || bulkSaving}
                loadingText="Applying…"
                className="btn-secondary h-9 px-3.5 text-xs"
              >
                Apply only to selected
              </AsyncButton>
              <button type="button" onClick={() => setSelected({})} className="btn-quiet h-9 justify-center">
                Clear
              </button>
            </div>
          </div>
        </div>
      )}

      <Card bodyClassName="p-0" className="overflow-hidden">
        {/* Desktop ledger */}
        <div className="hidden overflow-x-auto lg:block">
          <table className="min-w-[1080px] text-sm">
            <thead className="table-head">
              <tr>
                <th className="w-10 px-4 py-3 text-left font-medium">
                  <input type="checkbox" checked={allSelected} onChange={toggleAll} aria-label="Select all rows on this page" />
                </th>
                <th className="px-3 py-3 text-left font-medium">Date</th>
                <th className="px-3 py-3 text-left font-medium">Description and merchant</th>
                <th className="px-3 py-3 text-left font-medium">Category</th>
                <th className="px-3 py-3 text-left font-medium">Account</th>
                <th className="px-3 py-3 text-left font-medium">Type</th>
                <th className="px-3 py-3 text-right font-medium">Amount</th>
                <th className="px-3 py-3 text-left font-medium">Status</th>
                <th className="px-5 py-3 text-left font-medium">Source</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && (
                <tr><td colSpan={9} className="py-12 text-center text-[var(--muted)]">Loading transactions…</td></tr>
              )}
              {!isLoading && rows.map((t) => (
                <tr
                  key={t.id}
                  onClick={() => setEditing({ ...t })}
                  className={`table-row cursor-pointer align-top ${t.is_excluded_from_spend ? 'bg-stone-50/50' : ''}`}
                >
                  <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      checked={!!selected[t.id]}
                      onChange={(e) => setSelected((s) => ({ ...s, [t.id]: e.target.checked }))}
                      aria-label={`Select ${t.description}`}
                    />
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-[12.5px] tabular-nums">{fmtShortDate(t.transaction_date)}</td>
                  <td className="min-w-[280px] px-3 py-3">
                    <div className="text-[13px] font-medium text-[var(--text)]">{short(t.description, 58)}</div>
                    <div className="mt-0.5 text-[11px] text-[var(--muted)]">
                      {t.merchant_normalized || 'Merchant not identified'}
                    </div>
                    {t.exclude_reason && (
                      <div className="mt-1 inline-block rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] text-amber-800">
                        {short(t.exclude_reason, 64)}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-3"><CategoryPill tx={t} /></td>
                  <td className="whitespace-nowrap px-3 py-3 text-[12px] text-[var(--muted)]">
                    <div>{t.account_name_masked || '—'}</div>
                    <div className="text-[11px]">{t.payment_method || ''}</div>
                  </td>
                  <td className="px-3 py-3 text-[12px]">{fmtTxType(t.transaction_type)}</td>
                  <td className={`whitespace-nowrap px-3 py-3 text-right text-[12.5px] font-semibold tabular-nums ${t.amount < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                    {t.amount > 0 ? '+' : ''}{fmtMoney(t.amount, t.currency)}
                  </td>
                  <td className="px-3 py-3"><StatusBadge status={t.review_status} /></td>
                  <td className="max-w-[200px] px-5 py-3 text-[11px] text-[var(--muted)]">
                    <div className="truncate" title={t.source_document_name}>{t.source_document_name}</div>
                    <div>{t.source_row_ref || ''}</div>
                  </td>
                </tr>
              ))}
              {!isLoading && rows.length === 0 && (
                <tr>
                  <td colSpan={9}>
                    <EmptyState icon={Receipt} title="No transactions found" description="Try clearing your filters or upload a new statement." />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Phone ledger cards */}
        <div className="divide-y divide-[var(--border)] lg:hidden">
          {isLoading && <div className="py-12 text-center text-sm text-[var(--muted)]">Loading transactions…</div>}
          {!isLoading && rows.map((t) => (
            <div key={t.id} className={`p-4 ${t.is_excluded_from_spend ? 'bg-stone-50/50' : ''}`}>
              <div className="flex items-start gap-3">
                <input
                  type="checkbox"
                  checked={!!selected[t.id]}
                  onChange={(e) => setSelected((s) => ({ ...s, [t.id]: e.target.checked }))}
                  className="mt-0.5"
                  aria-label={`Select ${t.description}`}
                />
                <button type="button" onClick={() => setEditing({ ...t })} className="min-w-0 flex-1 text-left">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--muted)]">
                        <span className="tabular-nums">{fmtShortDate(t.transaction_date)}</span>
                        <StatusBadge status={t.review_status} />
                      </div>
                      <div className="mt-1.5 text-[13px] font-medium leading-snug text-[var(--text)]">{short(t.description, 74)}</div>
                      <div className="mt-0.5 text-[11px] text-[var(--muted)]">{t.merchant_normalized || 'Merchant not identified'}</div>
                    </div>
                    <div className={`shrink-0 text-right text-[14px] font-semibold tabular-nums ${t.amount < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                      {t.amount > 0 ? '+' : ''}{fmtMoney(t.amount, t.currency)}
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <CategoryPill tx={t} />
                    <span className="rounded border border-[var(--border)] bg-white px-2 py-0.5 text-[11px] text-[var(--muted)]">
                      {fmtTxType(t.transaction_type)}
                    </span>
                  </div>
                  <div className="mt-2 text-[11px] text-[var(--muted)]">
                    {t.account_name_masked || 'Unknown account'} · {t.source_document_name}{t.source_row_ref ? ` · ${t.source_row_ref}` : ''}
                  </div>
                  {t.exclude_reason && <div className="mt-2 text-[11px] text-amber-700">{short(t.exclude_reason, 90)}</div>}
                </button>
              </div>
            </div>
          ))}
          {!isLoading && rows.length === 0 && (
            <EmptyState icon={Receipt} title="No transactions found" description="Try clearing your filters or upload a new statement." />
          )}
        </div>

        <div className="flex flex-col gap-3 border-t border-[var(--border)] px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="text-[11px] text-[var(--muted)] tabular-nums">
            Showing {start}–{end} of {total.toLocaleString('en-IN')} · Page {page} of {pageCount}
          </div>
          <div className="flex gap-2">
            <AsyncButton onClick={() => goPage(page - 1)} disabled={page <= 1 || isFetching} busy={isFetching} loadingText="Loading…" className="btn-secondary h-9 flex-1 px-3 text-xs sm:flex-none">
              <ChevronLeft size={14} /> Previous
            </AsyncButton>
            <AsyncButton onClick={() => goPage(page + 1)} disabled={page >= pageCount || isFetching} busy={isFetching} loadingText="Loading…" className="btn-secondary h-9 flex-1 px-3 text-xs sm:flex-none">
              Next <ChevronRight size={14} />
            </AsyncButton>
          </div>
        </div>
      </Card>

      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-0 backdrop-blur-[1px] sm:items-center sm:p-4"
          onClick={(e) => { if (e.target === e.currentTarget) setEditing(null); }}
        >
          <div className="max-h-[92vh] w-full overflow-auto rounded-t-2xl border border-[var(--border)] bg-white shadow-2xl sm:max-w-2xl sm:rounded-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-[var(--border)] bg-white px-5 py-4">
              <div>
                <h3 className="text-lg font-semibold">Edit transaction</h3>
                <p className="mt-0.5 text-[11px] text-[var(--muted)]">Original narration and source values are preserved.</p>
              </div>
              <button onClick={() => setEditing(null)} className="rounded-lg p-1.5 text-[var(--muted)] hover:bg-stone-100" aria-label="Close">
                <X size={18} />
              </button>
            </div>
            <div className="space-y-4 p-5">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <Field label="Date (ISO)">
                  <input className="inp w-full" value={editing.transaction_date || ''} onChange={(e) => setEditing((s) => ({ ...s, transaction_date: e.target.value }))} />
                </Field>
                <Field label="Amount (signed)">
                  <input className="inp w-full tabular-nums" type="number" step="0.01" value={editing.amount} onChange={(e) => setEditing((s) => ({ ...s, amount: e.target.value }))} />
                </Field>
                <Field label="Description" className="md:col-span-2">
                  <input className="inp w-full" value={editing.description || ''} onChange={(e) => setEditing((s) => ({ ...s, description: e.target.value }))} />
                </Field>
                <Field label="Merchant (normalized)">
                  <input className="inp w-full" value={editing.merchant_normalized || ''} onChange={(e) => setEditing((s) => ({ ...s, merchant_normalized: e.target.value }))} />
                </Field>
                <Field label="Category">
                  <select className="inp w-full" value={editing.category || ''} onChange={(e) => setEditing((s) => ({ ...s, category: e.target.value }))}>
                    <option value="">Uncategorized</option>
                    {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </Field>
                <Field label="Type">
                  <select className="inp w-full" value={editing.transaction_type || 'other'} onChange={(e) => setEditing((s) => ({ ...s, transaction_type: e.target.value }))}>
                    {['debit', 'credit', 'refund', 'transfer', 'fee', 'other'].map((t) => <option key={t} value={t}>{fmtTxType(t)}</option>)}
                  </select>
                </Field>
                <Field label="Review status">
                  <select className="inp w-full" value={editing.review_status || 'pending'} onChange={(e) => setEditing((s) => ({ ...s, review_status: e.target.value }))}>
                    {['pending', 'approved', 'rejected'].map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </Field>
                <Field label="Notes" className="md:col-span-2">
                  <textarea className="inp w-full min-h-[76px]" value={editing.notes || ''} onChange={(e) => setEditing((s) => ({ ...s, notes: e.target.value }))} />
                </Field>
              </div>
              <div className="space-y-1 rounded-xl border border-[var(--border)] bg-[#fbfaf7] p-3 text-[11px] text-[var(--muted)]">
                <div><span className="font-semibold text-[var(--text)]">Source:</span> {editing.source_document_name} · {editing.source_row_ref}</div>
                <div><span className="font-semibold text-[var(--text)]">Original date:</span> {editing.original_date_text || '—'} · <span className="font-semibold text-[var(--text)]">Reference:</span> {editing.reference_number || '—'}</div>
                <div><span className="font-semibold text-[var(--text)]">Confidence:</span> {Math.round((editing.confidence_score || 0) * 100)}% · <span className="font-semibold text-[var(--text)]">Excluded:</span> {editing.is_excluded_from_spend ? 'yes' : 'no'} {editing.exclude_reason ? `(${editing.exclude_reason})` : ''}</div>
              </div>
            </div>
            <div className="sticky bottom-0 flex flex-col-reverse gap-2 border-t border-[var(--border)] bg-white px-5 py-4 sm:flex-row sm:justify-end">
              <AsyncButton onClick={() => setEditing(null)} disabled={savingEdit || savingCategory} className="btn-secondary">Cancel</AsyncButton>
              <AsyncButton onClick={saveCategoryWithRule} disabled={savingEdit || savingCategory} loadingText="Saving…" className="btn-secondary text-[var(--brand)] border-[var(--brand-2)] bg-[var(--brand-soft)]">
                Save category + rule
              </AsyncButton>
              <AsyncButton onClick={saveEdit} disabled={savingEdit || savingCategory} loadingText="Saving…" className="btn-primary">Save changes</AsyncButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

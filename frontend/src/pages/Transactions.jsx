import { useMemo, useState } from 'react';
import { Download, Search, Pencil, X, Receipt } from 'lucide-react';
import {
  useGetTransactionsQuery,
  useGetCategoriesQuery,
  useGetSummaryQuery,
  useUpdateTransactionMutation,
  useBulkCategorizeMutation,
  useCorrectCategoryMutation,
  downloadTransactionsCsv,
} from '../features/api/apiSlice';
import { fmtMoney, getErrorMessage } from '../utils';
import { PageHeader, Card, StatusBadge, AlertBanner, Field, EmptyState } from '../components/ui';

const EMPTY = { q: '', category: '', account: '', type: '', review_status: '', date_from: '', date_to: '', excluded: '' };

export default function TransactionsPage() {
  const [filters, setFilters] = useState(EMPTY);
  const [applied, setApplied] = useState(EMPTY);
  const { data, isLoading, isFetching, error } = useGetTransactionsQuery({ ...applied, limit: 500 });
  const { data: categories = [] } = useGetCategoriesQuery();
  const { data: summary } = useGetSummaryQuery();
  const [updateTransaction] = useUpdateTransactionMutation();
  const [bulkCategorize] = useBulkCategorizeMutation();
  const [correctCategory] = useCorrectCategoryMutation();

  const rows = data?.transactions || [];
  const total = data?.total || 0;
  const accounts = summary?.filters?.accounts || [];

  const [selected, setSelected] = useState({});
  const [bulkCategory, setBulkCategory] = useState('');
  const [learnRule, setLearnRule] = useState(true);
  const [editing, setEditing] = useState(null);
  const [msg, setMsg] = useState(null);

  const selectedIds = useMemo(() => Object.keys(selected).filter((k) => selected[k]), [selected]);
  const allSelected = rows.length > 0 && selectedIds.length === rows.length;
  const hasFilters = Object.values(applied).some(Boolean);

  const toggleAll = () => {
    if (allSelected) setSelected({});
    else {
      const n = {};
      rows.forEach((r) => { n[r.id] = true; });
      setSelected(n);
    }
  };

  const apply = (e) => {
    e?.preventDefault();
    setApplied(filters);
    setSelected({});
  };
  const reset = () => {
    setFilters(EMPTY);
    setApplied(EMPTY);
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
      await correctCategory({ id: editing.id, category: editing.category, learn_rule: learnRule }).unwrap();
      setMsg({ type: 'ok', text: `Category updated${learnRule ? ' and rule learned' : ''}.` });
      setEditing(null);
    } catch (e) {
      setMsg({ type: 'err', text: getErrorMessage(e) });
    }
  };

  const bulkApply = async () => {
    if (!bulkCategory || selectedIds.length === 0) return;
    try {
      await bulkCategorize({ ids: selectedIds, category: bulkCategory, learn_rule: learnRule }).unwrap();
      setMsg({ type: 'ok', text: `Updated ${selectedIds.length} transaction(s).` });
      setSelected({});
    } catch (e) {
      setMsg({ type: 'err', text: getErrorMessage(e) });
    }
  };

  const exportCsv = async () => {
    try {
      await downloadTransactionsCsv(applied);
    } catch (e) {
      setMsg({ type: 'err', text: `Export failed: ${getErrorMessage(e)}` });
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Transactions"
        subtitle="Search, filter, edit, bulk-recategorize, and export the normalized ledger."
        updating={isFetching && !isLoading}
        actions={
          <button onClick={exportCsv} className="btn-secondary">
            <Download size={15} /> Export CSV
          </button>
        }
      />

      <AlertBanner type={msg?.type} message={msg?.text} onClose={() => setMsg(null)} />
      {error && <AlertBanner type="err" message={getErrorMessage(error, 'Failed to load transactions')} />}

      {/* Filter Bar */}
      <form
        onSubmit={apply}
        className="bg-white border border-[var(--border)] rounded-xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8 gap-3 items-end">
          <Field label="Search merchant / description" className="xl:col-span-2">
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
              <input
                value={filters.q}
                onChange={(e) => setFilters((f) => ({ ...f, q: e.target.value }))}
                placeholder="e.g. Swiggy, UPI, rent"
                className="inp w-full pl-8"
              />
            </div>
          </Field>
          <Field label="Category">
            <select value={filters.category} onChange={(e) => setFilters((f) => ({ ...f, category: e.target.value }))} className="inp w-full">
              <option value="">All</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="Account">
            <select value={filters.account} onChange={(e) => setFilters((f) => ({ ...f, account: e.target.value }))} className="inp w-full">
              <option value="">All</option>
              {accounts.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </Field>
          <Field label="Type">
            <select value={filters.type} onChange={(e) => setFilters((f) => ({ ...f, type: e.target.value }))} className="inp w-full">
              <option value="">All</option>
              {['debit', 'credit', 'refund', 'transfer', 'fee', 'other'].map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </Field>
          <Field label="Review">
            <select value={filters.review_status} onChange={(e) => setFilters((f) => ({ ...f, review_status: e.target.value }))} className="inp w-full">
              <option value="">All</option>
              <option value="pending">pending</option>
              <option value="approved">approved</option>
              <option value="rejected">rejected</option>
            </select>
          </Field>
          <Field label="From">
            <input type="date" value={filters.date_from} onChange={(e) => setFilters((f) => ({ ...f, date_from: e.target.value }))} className="inp w-full" />
          </Field>
          <Field label="To">
            <input type="date" value={filters.date_to} onChange={(e) => setFilters((f) => ({ ...f, date_to: e.target.value }))} className="inp w-full" />
          </Field>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Spend scope">
              <select value={filters.excluded} onChange={(e) => setFilters((f) => ({ ...f, excluded: e.target.value }))} className="inp">
                <option value="">All transactions</option>
                <option value="false">Counted in spend only</option>
                <option value="true">Excluded only</option>
              </select>
            </Field>
            <button type="submit" className="btn-primary">Apply filters</button>
            {hasFilters && <button type="button" onClick={reset} className="btn-secondary">Reset</button>}
          </div>
          <div className="text-xs text-[var(--muted)] tabular-nums">
            Showing <span className="font-semibold text-[var(--text)]">{rows.length}</span> of {total} total
          </div>
        </div>
      </form>

      {/* Bulk Action Bar */}
      <div
        className={`border rounded-xl px-4 py-3 flex flex-wrap gap-3 items-center transition-colors ${
          selectedIds.length > 0
            ? 'bg-[var(--brand-soft)] border-[var(--brand-2)]'
            : 'bg-white border-[var(--border)]'
        }`}
      >
        <div className="text-sm font-medium text-[var(--text)] tabular-nums">
          {selectedIds.length} selected
        </div>
        <select value={bulkCategory} onChange={(e) => setBulkCategory(e.target.value)} className="inp">
          <option value="">Bulk category…</option>
          {categories.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <label className="flex items-center gap-2 text-xs text-[var(--muted)] cursor-pointer">
          <input type="checkbox" checked={learnRule} onChange={(e) => setLearnRule(e.target.checked)} className="rounded" />
          Learn rule from correction
        </label>
        <button onClick={bulkApply} disabled={!bulkCategory || selectedIds.length === 0} className="btn-primary h-9 px-3.5 text-xs">
          Apply to selected
        </button>
      </div>

      {/* Ledger Table */}
      <Card bodyClassName="p-0" className="overflow-hidden">
        <div className="overflow-auto">
          <table className="text-sm min-w-[1160px]">
            <thead className="bg-slate-50/90 border-b border-[var(--border)]">
              <tr className="text-left text-xs uppercase tracking-wider text-[var(--muted)]">
                <th className="py-3 px-4 w-10"><input type="checkbox" checked={allSelected} onChange={toggleAll} /></th>
                <th className="py-3 px-3">Date</th>
                <th className="py-3 px-3">Description</th>
                <th className="py-3 px-3">Merchant</th>
                <th className="py-3 px-3">Category</th>
                <th className="py-3 px-3">Account</th>
                <th className="py-3 px-3">Type</th>
                <th className="py-3 px-3 text-right">Amount</th>
                <th className="py-3 px-3">Review</th>
                <th className="py-3 px-3">Source</th>
                <th className="py-3 px-4 text-right">Edit</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && (
                <tr>
                  <td colSpan={11} className="py-12 text-center text-[var(--muted)]">Loading transactions…</td>
                </tr>
              )}
              {!isLoading && rows.map((t) => (
                <tr
                  key={t.id}
                  className={`border-b border-[var(--border)] last:border-0 align-top transition-colors hover:bg-slate-50/70 ${
                    t.is_excluded_from_spend ? 'bg-slate-50/50' : ''
                  }`}
                >
                  <td className="py-3 px-4">
                    <input
                      type="checkbox"
                      checked={!!selected[t.id]}
                      onChange={(e) => setSelected((s) => ({ ...s, [t.id]: e.target.checked }))}
                    />
                  </td>
                  <td className="py-3 px-3 whitespace-nowrap tabular-nums">
                    <div>{t.transaction_date || '—'}</div>
                    {t.original_date_text && t.original_date_text !== t.transaction_date && (
                      <div className="text-[11px] text-[var(--muted)]">src: {t.original_date_text}</div>
                    )}
                  </td>
                  <td className="py-3 px-3 min-w-[260px]">
                    <div className="font-medium text-[13px] text-[var(--text)]">{t.description}</div>
                    <div className="text-[11px] text-[var(--muted)] mt-0.5">{t.source_row_ref}</div>
                    {t.exclude_reason && (
                      <div className="inline-block text-[11px] bg-amber-50 text-amber-800 border border-amber-200 rounded px-1.5 py-0.5 mt-1">
                        Excluded: {t.exclude_reason}
                      </div>
                    )}
                    {t.notes && <div className="text-[11px] text-amber-700 mt-1">{t.notes}</div>}
                  </td>
                  <td className="py-3 px-3 text-xs text-[var(--muted)]">{t.merchant_normalized || '—'}</td>
                  <td className="py-3 px-3 text-xs font-medium">
                    {t.category || <span className="text-amber-700">Uncategorized</span>}
                  </td>
                  <td className="py-3 px-3 text-xs text-[var(--muted)] whitespace-nowrap">
                    <div>{t.account_name_masked || '—'}</div>
                    <div className="text-[11px]">{t.payment_method}</div>
                  </td>
                  <td className="py-3 px-3 text-xs capitalize">{t.transaction_type}</td>
                  <td className={`py-3 px-3 text-right whitespace-nowrap font-semibold tabular-nums ${t.amount < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                    {fmtMoney(t.amount, t.currency)}
                  </td>
                  <td className="py-3 px-3">
                    <StatusBadge status={t.review_status} />
                    <div className="text-[11px] text-[var(--muted)] mt-1 tabular-nums">
                      {Math.round((t.confidence_score || 0) * 100)}% conf.
                    </div>
                  </td>
                  <td className="py-3 px-3 text-xs text-[var(--muted)] max-w-[180px]">
                    <div className="truncate" title={t.source_document_name}>{t.source_document_name}</div>
                    <div className="text-[11px]">{t.doc_type}</div>
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      onClick={() => setEditing({ ...t })}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[var(--brand)] hover:underline"
                    >
                      <Pencil size={12} /> Edit
                    </button>
                  </td>
                </tr>
              ))}
              {!isLoading && rows.length === 0 && (
                <tr>
                  <td colSpan={11}>
                    <EmptyState
                      icon={Receipt}
                      title="No transactions found"
                      description="Try clearing your filters or upload a new statement."
                    />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Edit Modal */}
      {editing && (
        <div
          className="fixed inset-0 bg-slate-900/40 backdrop-blur-[1px] flex items-center justify-center p-4 z-50"
          onClick={(e) => { if (e.target === e.currentTarget) setEditing(null); }}
        >
          <div className="bg-white rounded-2xl border border-[var(--border)] shadow-2xl w-full max-w-2xl p-6 space-y-5 max-h-[90vh] overflow-auto">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <h3 className="text-lg font-semibold">Edit transaction</h3>
              <button onClick={() => setEditing(null)} className="p-1 rounded-lg text-[var(--muted)] hover:bg-slate-100">
                <X size={18} />
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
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
                  {['debit', 'credit', 'refund', 'transfer', 'fee', 'other'].map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </Field>
              <Field label="Review status">
                <select className="inp w-full" value={editing.review_status || 'pending'} onChange={(e) => setEditing((s) => ({ ...s, review_status: e.target.value }))}>
                  {['pending', 'approved', 'rejected'].map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </Field>
              <Field label="Notes" className="md:col-span-2">
                <textarea className="w-full border border-[var(--border)] rounded-lg p-2.5 text-sm min-h-[72px] focus:outline-none focus:border-[var(--brand)]" value={editing.notes || ''} onChange={(e) => setEditing((s) => ({ ...s, notes: e.target.value }))} />
              </Field>
            </div>
            <div className="text-xs text-[var(--muted)] bg-slate-50 border border-[var(--border)] rounded-xl p-3 space-y-1">
              <div><span className="font-semibold text-[var(--text)]">Source:</span> {editing.source_row_ref}</div>
              <div><span className="font-semibold text-[var(--text)]">Original date:</span> {editing.original_date_text || '—'} · <span className="font-semibold text-[var(--text)]">Reference:</span> {editing.reference_number || '—'}</div>
              <div><span className="font-semibold text-[var(--text)]">Confidence:</span> {Math.round((editing.confidence_score || 0) * 100)}% · <span className="font-semibold text-[var(--text)]">Excluded:</span> {editing.is_excluded_from_spend ? 'yes' : 'no'} {editing.exclude_reason ? `(${editing.exclude_reason})` : ''}</div>
            </div>
            <label className="flex items-center gap-2 text-xs text-[var(--muted)] cursor-pointer">
              <input type="checkbox" checked={learnRule} onChange={(e) => setLearnRule(e.target.checked)} />
              Learn a categorization rule from this correction
            </label>
            <div className="flex flex-wrap gap-2 justify-end pt-2 border-t border-[var(--border)]">
              <button onClick={() => setEditing(null)} className="btn-secondary">Cancel</button>
              <button onClick={saveCategoryWithRule} className="btn-secondary text-[var(--brand)] border-[var(--brand-2)] bg-[var(--brand-soft)]">
                Save category (+rule)
              </button>
              <button onClick={saveEdit} className="btn-primary">Save changes</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

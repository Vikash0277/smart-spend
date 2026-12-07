import { useState } from 'react';
import { RefreshCw, Check, X, GitCompare, CheckCircle2 } from 'lucide-react';
import {
  useGetReviewQuery,
  useGetCategoriesQuery,
  useUpdateTransactionMutation,
  useCorrectCategoryMutation,
  useAcceptMatchMutation,
  useRejectMatchMutation,
  useRunReconciliationMutation,
} from '../features/api/apiSlice';
import { fmtMoney, getErrorMessage } from '../utils';
import { PageHeader, Card, StatusBadge, AlertBanner, EmptyState } from '../components/ui';

export default function ReviewPage() {
  const { data = { pendingTransactions: [], suggestedMatches: [] }, isLoading, isFetching } = useGetReviewQuery();
  const { data: categories = [] } = useGetCategoriesQuery();
  const [updateTransaction] = useUpdateTransactionMutation();
  const [correctCategory] = useCorrectCategoryMutation();
  const [acceptMatch] = useAcceptMatchMutation();
  const [rejectMatch] = useRejectMatchMutation();
  const [runReconciliation, { isLoading: reconciling }] = useRunReconciliationMutation();
  const [msg, setMsg] = useState(null);

  const act = async (fn, okMsg) => {
    try {
      await fn();
      setMsg({ type: 'ok', text: okMsg });
    } catch (e) {
      setMsg({ type: 'err', text: getErrorMessage(e) });
    }
  };

  const approveTx = (id) => act(() => updateTransaction({ id, review_status: 'approved' }).unwrap(), 'Transaction approved.');
  const rejectTx = (id) => act(() => updateTransaction({ id, review_status: 'rejected' }).unwrap(), 'Transaction rejected.');
  const setCat = (id, category) => act(() => correctCategory({ id, category, learn_rule: false }).unwrap(), 'Category updated.');
  const accept = (id) => act(() => acceptMatch(id).unwrap(), 'Match accepted (transactions updated; both sides preserved).');
  const reject = (id) => act(() => rejectMatch(id).unwrap(), 'Match rejected.');
  const rerun = () => act(() => runReconciliation().unwrap(), 'Reconciliation re-run complete.');

  return (
    <div className="space-y-6">
      <PageHeader
        title="Review queue"
        subtitle="Resolve uncertain parses, duplicates, transfers, and low-confidence categorizations. Nothing is silently deleted."
        updating={isFetching && !isLoading}
        actions={
          <button onClick={rerun} disabled={reconciling} className="btn-secondary">
            <RefreshCw size={15} className={reconciling ? 'animate-spin' : ''} />
            {reconciling ? 'Running…' : 'Re-run reconciliation'}
          </button>
        }
      />

      <AlertBanner type={msg?.type} message={msg?.text} onClose={() => setMsg(null)} />

      {isLoading && <div className="text-sm text-[var(--muted)]">Loading review queue…</div>}

      <Card
        title={`Suggested matches (${data.suggestedMatches.length})`}
        subtitle="Accepting a transfer or CC-bill match excludes both sides from spend totals while preserving both records. Accepting a duplicate excludes the duplicate only."
      >
        <div className="space-y-4">
          {data.suggestedMatches.map((m) => (
            <div key={m.id} className="border border-[var(--border)] rounded-xl p-4 bg-slate-50/40">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={m.status} />
                  <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200">
                    {m.match_type}
                  </span>
                  <span className="text-xs text-[var(--muted)] tabular-nums">
                    Confidence {Math.round(m.score * 100)}%
                  </span>
                </div>
                <div className="flex gap-2">
                  <button onClick={() => accept(m.id)} className="btn-primary h-8 px-3 text-xs">
                    <Check size={14} /> Accept match
                  </button>
                  <button onClick={() => reject(m.id)} className="btn-secondary h-8 px-3 text-xs">
                    <X size={14} /> Reject
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
                <Side label="Side A" doc={m.a_doc} date={m.a_date} desc={m.a_description} amount={m.a_amount} source={m.a_source} cat={m.a_category} />
                <Side label="Side B" doc={m.b_doc} date={m.b_date} desc={m.b_description} amount={m.b_amount} source={m.b_source} cat={m.b_category} />
              </div>

              <p className="text-xs text-[var(--muted)] mt-3 leading-relaxed">{m.reason}</p>
            </div>
          ))}

          {!isLoading && data.suggestedMatches.length === 0 && (
            <EmptyState
              icon={GitCompare}
              title="No suggested matches"
              description="Upload bank and credit card statements to detect CC bill payments, internal transfers, duplicates, and refunds."
            />
          )}
        </div>
      </Card>

      <Card
        title={`Pending transactions (${data.pendingTransactions.length})`}
        subtitle="Low-confidence, unparsed, or flagged items. Approve after verifying, or edit fields from Transactions."
        bodyClassName="p-0"
      >
        <div className="overflow-auto">
          <table className="text-sm min-w-[1000px]">
            <thead className="bg-slate-50/80 border-b border-[var(--border)]">
              <tr className="text-left text-xs uppercase tracking-wider text-[var(--muted)]">
                <th className="py-3 px-5">Date</th>
                <th className="py-3 px-3">Description</th>
                <th className="py-3 px-3 text-right">Amount</th>
                <th className="py-3 px-3">Category</th>
                <th className="py-3 px-3">Conf.</th>
                <th className="py-3 px-3">Source</th>
                <th className="py-3 px-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {data.pendingTransactions.map((t) => (
                <tr key={t.id} className="border-b border-[var(--border)] last:border-0 align-top hover:bg-slate-50/60">
                  <td className="py-3 px-5 whitespace-nowrap tabular-nums">
                    {t.transaction_date || <span className="text-amber-700">{t.original_date_text || 'no date'}</span>}
                  </td>
                  <td className="py-3 px-3 min-w-[280px]">
                    <div className="font-medium text-[13px]">{t.description}</div>
                    <div className="text-[11px] text-[var(--muted)] mt-0.5">{t.source_row_ref}</div>
                    {t.notes && <div className="text-[11px] text-amber-700 mt-1">{t.notes}</div>}
                    {t.exclude_reason && <div className="text-[11px] text-amber-700 mt-1">Excluded: {t.exclude_reason}</div>}
                  </td>
                  <td className={`py-3 px-3 text-right whitespace-nowrap font-semibold tabular-nums ${t.amount < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                    {fmtMoney(t.amount, t.currency)}
                  </td>
                  <td className="py-3 px-3">
                    <select
                      value={t.category || ''}
                      onChange={(e) => setCat(t.id, e.target.value)}
                      className="h-8 px-2 border border-[var(--border)] rounded-lg text-xs bg-white"
                    >
                      <option value="">Uncategorized</option>
                      {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </td>
                  <td className="py-3 px-3 tabular-nums text-xs">{Math.round((t.confidence_score || 0) * 100)}%</td>
                  <td className="py-3 px-3 text-xs text-[var(--muted)]">
                    <div>{t.source_document_name}</div>
                    <div className="text-[11px]">{t.doc_type}</div>
                  </td>
                  <td className="py-3 px-5 whitespace-nowrap text-right">
                    <div className="inline-flex items-center gap-2 text-xs font-medium">
                      <button onClick={() => approveTx(t.id)} className="inline-flex items-center gap-1 text-emerald-700 hover:underline">
                        <Check size={13} /> Approve
                      </button>
                      <button onClick={() => rejectTx(t.id)} className="inline-flex items-center gap-1 text-rose-600 hover:underline">
                        <X size={13} /> Reject
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {!isLoading && data.pendingTransactions.length === 0 && (
                <tr>
                  <td colSpan={7}>
                    <EmptyState
                      icon={CheckCircle2}
                      title="All caught up"
                      description="No pending transactions require manual review."
                    />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

function Side({ label, doc, date, desc, amount, source, cat }) {
  return (
    <div className="bg-white border border-[var(--border)] rounded-lg p-3.5">
      <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)] mb-1">
        {label} · {doc}
      </div>
      <div className="font-medium text-[var(--text)] text-[13px]">{desc}</div>
      <div className="mt-2 flex justify-between items-center gap-3 text-xs">
        <span className="text-[var(--muted)]">{date || '—'} · {cat || 'Uncategorized'}</span>
        <span className={`font-semibold tabular-nums ${amount < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
          {fmtMoney(amount)}
        </span>
      </div>
      <div className="text-[11px] text-[var(--muted)] mt-1 truncate" title={source}>{source}</div>
    </div>
  );
}

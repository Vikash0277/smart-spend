import { useMemo, useState } from 'react';
import { RefreshCw, Check, X, GitCompare, CheckCircle2, ArrowLeftRight } from 'lucide-react';
import {
  useGetReviewQuery,
  useGetCategoriesQuery,
  useUpdateTransactionMutation,
  useCorrectCategoryMutation,
  useAcceptMatchMutation,
  useRejectMatchMutation,
  useKeepAsIncomeMutation,
  useRunReconciliationMutation,
} from '../features/api/apiSlice';
import { fmtMoney, fmtShortDate, fmtTxType, confidenceColor, getErrorMessage, short } from '../utils';
import { AsyncButton, PageHeader, Card, StatusBadge, AlertBanner, EmptyState } from '../components/ui';

function clusterMatches(matches) {
  const remaining = [...matches];
  const groups = [];
  while (remaining.length > 0) {
    const base = remaining.shift();
    const group = [base];
    const ids = new Set([base.transaction_id_a, base.transaction_id_b]);
    let changed = true;
    while (changed) {
      changed = false;
      for (let i = remaining.length - 1; i >= 0; i -= 1) {
        const match = remaining[i];
        if (ids.has(match.transaction_id_a) || ids.has(match.transaction_id_b)) {
          ids.add(match.transaction_id_a);
          ids.add(match.transaction_id_b);
          group.push(match);
          remaining.splice(i, 1);
          changed = true;
        }
      }
    }
    groups.push({ key: group.map((m) => m.id).sort().join('-'), group });
  }
  return groups;
}

function matchTitle(type) {
  if (type === 'duplicate') return 'Possible duplicate';
  if (type === 'refund') return 'Refund and reversal';
  return 'Suggested match';
}

function matchNote(type) {
  if (type === 'duplicate') {
    return 'If confirmed, one side stays counted and the other is excluded as a confirmed duplicate. Both records remain visible in the ledger.';
  }
  if (type === 'refund') {
    return 'If linked, the credit is treated as a refund and the original purchase stays in the ledger. Both sides are preserved for audit.';
  }
  return 'If confirmed, both rows stay in the ledger as one transfer pair, marked “Credit Card Payment”, and neither counts as expense or income. The card purchases remain the expense.';
}

function sideSource(side) {
  return side.account || side.doc || 'Unknown source';
}

function SideRow({ side, label }) {
  return (
    <div className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,1.4fr)_auto] items-start gap-3 border-t border-[var(--border)] py-2.5">
      <div className="min-w-0">
        <div className="truncate text-[12px] font-medium text-[var(--text)]" title={sideSource(side)}>{sideSource(side)}</div>
        <div className="mt-0.5 truncate text-[10.5px] text-[var(--muted)]">
          {side.date ? fmtShortDate(side.date) : '—'}{side.source ? ` · ${short(side.source, 28)}` : ''}
        </div>
      </div>
      <div className="min-w-0">
        <div className="text-[11px] text-[var(--muted)]">{label}</div>
        <div className="truncate text-[12px] font-medium text-[var(--text)]" title={side.description}>{side.description}</div>
        <div className="mt-0.5 truncate text-[10.5px] text-[var(--muted)]">{side.category || fmtTxType(side.type)}</div>
      </div>
      <div className={`whitespace-nowrap pt-4 text-right text-[12.5px] font-semibold tabular-nums ${side.amount < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
        {side.amount > 0 ? '+' : ''}{fmtMoney(side.amount)}
      </div>
    </div>
  );
}

export default function ReviewPage() {
  const { data = { pendingTransactions: [], suggestedMatches: [] }, isLoading, isFetching } = useGetReviewQuery();
  const { data: categories = [] } = useGetCategoriesQuery();
  const [updateTransaction] = useUpdateTransactionMutation();
  const [correctCategory] = useCorrectCategoryMutation();
  const [acceptMatch] = useAcceptMatchMutation();
  const [rejectMatch] = useRejectMatchMutation();
  const [keepAsIncome] = useKeepAsIncomeMutation();
  const [runReconciliation, { isLoading: reconciling }] = useRunReconciliationMutation();
  const [msg, setMsg] = useState(null);
  const [activeIndex, setActiveIndex] = useState({});
  const [highlightKey, setHighlightKey] = useState(null);

  const matches = useMemo(() => data.suggestedMatches || [], [data.suggestedMatches]);
  const pending = useMemo(() => data.pendingTransactions || [], [data.pendingTransactions]);
  const clusters = useMemo(() => clusterMatches(matches), [matches]);
  const clusterByTx = useMemo(() => {
    const map = new Map();
    clusters.forEach((cluster) => {
      const group = cluster.group;
      group.forEach((match) => {
        [match.transaction_id_a, match.transaction_id_b].forEach((id) => {
          if (!map.has(id)) map.set(id, cluster);
        });
      });
    });
    return map;
  }, [clusters]);

  const duplicateByTx = useMemo(() => {
    const map = new Map();
    matches.forEach((m) => {
      if (m.match_type !== 'duplicate') return;
      map.set(m.transaction_id_a, m);
      map.set(m.transaction_id_b, m);
    });
    return map;
  }, [matches]);

  const counts = data.counts || {
    lowConfidence: pending.length,
    possibleMatches: matches.filter((m) => m.match_type !== 'duplicate').length,
    duplicates: matches.filter((m) => m.match_type === 'duplicate').length,
  };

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
  const accept = (id) => act(() => acceptMatch(id).unwrap(), 'Match accepted. Both sides were preserved.');
  const reject = (id) => act(() => rejectMatch(id).unwrap(), 'Match rejected. The rows stay in the ledger.');
  const keepIncome = (id) => act(() => keepAsIncome(id).unwrap(), 'Refund kept as income and removed from the match queue.');
  const rerun = () => act(() => runReconciliation().unwrap(), 'Reconciliation re-run complete.');

  const pickAnother = (cluster) => {
    setActiveIndex((current) => {
      const index = current[cluster.key] || 0;
      return { ...current, [cluster.key]: (index + 1) % cluster.group.length };
    });
  };

  const compare = (transactionId) => {
    const cluster = clusterByTx.get(transactionId);
    if (!cluster) return;
    const index = cluster.group.findIndex((m) => m.transaction_id_a === transactionId || m.transaction_id_b === transactionId);
    setActiveIndex((current) => ({ ...current, [cluster.key]: index >= 0 ? index : 0 }));
    setHighlightKey(cluster.key);
    window.setTimeout(() => setHighlightKey(null), 2400);
    requestAnimationFrame(() => {
      document.getElementById(`review-match-${cluster.key}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  };

  const renderMatchCard = (cluster) => {
    const index = Math.min(activeIndex[cluster.key] || 0, cluster.group.length - 1);
    const match = cluster.group[index];
    const type = match.match_type;
    const sideA = {
      account: match.a_account,
      doc: match.a_doc,
      docType: match.a_doc_type,
      date: match.a_date,
      description: match.a_description,
      amount: Number(match.a_amount || 0),
      source: match.a_source,
      category: match.a_category,
    };
    const sideB = {
      account: match.b_account,
      doc: match.b_doc,
      docType: match.b_doc_type,
      date: match.b_date,
      description: match.b_description,
      amount: Number(match.b_amount || 0),
      source: match.b_source,
      category: match.b_category,
    };
    const sides = [sideA, sideB].sort((a, b) => a.amount - b.amount);
    const primaryLabel = type === 'duplicate' ? 'Accept duplicate' : type === 'refund' ? 'Link as refund' : 'Confirm link';
    const isRefund = type === 'refund';
    const highlight = highlightKey === cluster.key;

    return (
      <div
        key={cluster.key}
        id={`review-match-${cluster.key}`}
        className={`card-surface p-4 transition-shadow sm:p-5 ${highlight ? 'ring-2 ring-[var(--brand)] ring-offset-2 ring-offset-[var(--bg)]' : ''}`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[15px] font-semibold text-[var(--text)]">{matchTitle(type)}</h3>
          <div className="flex items-center gap-2 text-[11px] text-[var(--muted)]">
            <StatusBadge status={match.status} />
            {cluster.group.length > 1 && (
              <span className="tabular-nums">Candidate {index + 1} of {cluster.group.length}</span>
            )}
          </div>
        </div>

        <div className="mt-3 grid grid-cols-[minmax(0,1.2fr)_minmax(0,1.4fr)_auto] gap-3 text-[10px] uppercase tracking-[0.07em] text-[var(--muted)]">
          <span>Source</span>
          <span>Entry</span>
          <span className="text-right">Amount</span>
        </div>

        {sides.map((side, i) => (
          <SideRow key={`${side.description}-${i}`} side={side} label={i === 0 ? (type === 'duplicate' ? 'Entry' : 'Outflow') : (type === 'duplicate' ? 'Entry' : 'Inflow')} />
        ))}

        <p className="mt-3 text-[11.5px] leading-relaxed text-[var(--muted)]">
          <span className="font-semibold text-[var(--text)]">Match confidence {Math.round(Number(match.score || 0) * 100)}%</span>
          {match.reason ? `: ${match.reason}` : ''}
        </p>

        <div className="mt-3 flex flex-wrap gap-2">
          <AsyncButton onClick={() => accept(match.id)} loadingText="Saving…" className="btn-primary h-9 px-3.5 text-xs">
            <Check size={14} /> {primaryLabel}
          </AsyncButton>
          {isRefund ? (
            <AsyncButton onClick={() => keepIncome(match.id)} loadingText="Saving…" className="btn-secondary h-9 px-3.5 text-xs">
              Keep as income
            </AsyncButton>
          ) : (
            <AsyncButton onClick={() => reject(match.id)} loadingText="Saving…" className="btn-secondary h-9 px-3.5 text-xs">
              <X size={14} /> {type === 'duplicate' ? 'Not a duplicate' : 'Not a match'}
            </AsyncButton>
          )}
          {!isRefund && cluster.group.length > 1 && (
            <button onClick={() => pickAnother(cluster)} className="btn-secondary h-9 px-3.5 text-xs">
              <ArrowLeftRight size={14} /> Pick another
            </button>
          )}
        </div>

        <div className="mt-3 rounded-lg border border-[var(--brand-2)] bg-[var(--brand-soft)] px-3 py-2.5 text-[11px] leading-relaxed text-[#295e55]">
          {matchNote(type)}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Review queue"
        updating={isFetching && !isLoading}
        actions={
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-800">
              Low confidence {counts.lowConfidence}
            </span>
            <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-medium text-sky-700">
              Possible matches {counts.possibleMatches}
            </span>
            <span className="rounded-full border border-stone-200 bg-stone-100 px-2.5 py-1 text-[11px] font-medium text-stone-600">
              Duplicates {counts.duplicates}
            </span>
            <AsyncButton onClick={rerun} disabled={reconciling} loadingText="Running…" className="btn-secondary h-9 px-3 text-xs">
              <RefreshCw size={13} className={reconciling ? 'animate-spin' : ''} />
              {reconciling ? 'Running…' : 'Re-run'}
            </AsyncButton>
          </div>
        }
      />

      <AlertBanner type={msg?.type} message={msg?.text} onClose={() => setMsg(null)} />
      {isLoading && <div className="text-sm text-[var(--muted)]">Loading review queue…</div>}

      <div className="grid gap-5 xl:grid-cols-2">
        {clusters.map(renderMatchCard)}
        {!isLoading && clusters.length === 0 && (
          <div className="card-surface xl:col-span-2">
            <EmptyState
              icon={GitCompare}
              title="No suggested matches"
              description="Upload bank and credit card statements to detect CC bill payments, internal transfers, duplicates, and refunds."
            />
          </div>
        )}
      </div>

      <Card title="Low-confidence categories" bodyClassName="p-0">
        <div className="hidden overflow-x-auto md:block">
          <table className="min-w-[920px] text-sm">
            <thead className="table-head">
              <tr>
                <th className="px-5 py-3 text-left font-medium">Description</th>
                <th className="px-3 py-3 text-left font-medium">Suggested category</th>
                <th className="px-3 py-3 text-left font-medium">Confidence</th>
                <th className="px-3 py-3 text-left font-medium">Why</th>
                <th className="px-5 py-3 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody>
              {pending.map((t) => {
                const duplicate = duplicateByTx.get(t.id);
                const pct = Math.round(Number(t.confidence_score || 0) * 100);
                const why = t.categorization_reason
                  || (duplicate ? 'Possible duplicate of another entry' : t.category ? (pct >= 60 ? 'Partial alias match' : 'Low confidence match') : 'No rule matched');
                return (
                  <ReviewRow
                    key={t.id}
                    tx={t}
                    pct={pct}
                    why={why}
                    categories={categories}
                    duplicate={duplicate}
                    onApprove={() => approveTx(t.id)}
                    onReject={() => rejectTx(t.id)}
                    onCategory={(value) => setCat(t.id, value)}
                    onCompare={() => compare(t.id)}
                  />
                );
              })}
              {!isLoading && pending.length === 0 && (
                <tr>
                  <td colSpan={5}>
                    <EmptyState icon={CheckCircle2} title="All caught up" description="No pending transactions require manual review." />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="divide-y divide-[var(--border)] md:hidden">
          {pending.map((t) => {
            const duplicate = duplicateByTx.get(t.id);
            const pct = Math.round(Number(t.confidence_score || 0) * 100);
            const why = t.categorization_reason
              || (duplicate ? 'Possible duplicate of another entry' : t.category ? (pct >= 60 ? 'Partial alias match' : 'Low confidence match') : 'No rule matched');
            return (
              <div key={t.id} className="space-y-3 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium">{short(t.description, 72)}</div>
                    <div className="mt-0.5 text-[11px] text-[var(--muted)]">
                      {t.merchant_normalized || 'Merchant not identified'} · {fmtShortDate(t.transaction_date)}
                    </div>
                  </div>
                  <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium ${confidenceColor(t.confidence_score)}`}>{pct}%</span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div>
                    <div className="uppercase tracking-wider text-[var(--muted)]">Suggested</div>
                    <div className="mt-0.5 font-medium">{t.category || 'Uncategorized'}</div>
                  </div>
                  <div>
                    <div className="uppercase tracking-wider text-[var(--muted)]">Why</div>
                    <div className="mt-0.5">{why}</div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {duplicate ? (
                    <button onClick={() => compare(t.id)} className="btn-secondary h-9 flex-1 px-3 text-xs">Compare</button>
                  ) : t.category ? (
                    <AsyncButton onClick={() => approveTx(t.id)} loadingText="Saving…" className="btn-primary h-9 flex-1 px-3 text-xs">Accept</AsyncButton>
                  ) : (
                    <select onChange={(e) => e.target.value && setCat(t.id, e.target.value)} defaultValue="" className="inp h-9 flex-1 text-xs">
                      <option value="">Choose category…</option>
                      {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  )}
                  <AsyncButton onClick={() => rejectTx(t.id)} loadingText="Saving…" className="btn-quiet px-2 text-rose-600">Reject</AsyncButton>
                </div>
              </div>
            );
          })}
          {!isLoading && pending.length === 0 && (
            <EmptyState icon={CheckCircle2} title="All caught up" description="No pending transactions require manual review." />
          )}
        </div>
      </Card>
    </div>
  );
}

function ReviewRow({ tx, pct, why, categories, duplicate, onApprove, onReject, onCategory, onCompare }) {
  return (
    <tr className="table-row align-top">
      <td className="min-w-[260px] px-5 py-3">
        <div className="text-[13px] font-medium">{short(tx.description, 68)}</div>
        <div className="mt-0.5 text-[11px] text-[var(--muted)]">{tx.merchant_normalized || 'Merchant not identified'}</div>
        {tx.notes && <div className="mt-1 text-[10.5px] text-amber-700">{short(tx.notes, 80)}</div>}
      </td>
      <td className="px-3 py-3 text-[12px]">{tx.category || <span className="text-amber-700">Uncategorized</span>}</td>
      <td className="px-3 py-3">
        <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium ${confidenceColor(tx.confidence_score)}`}>{pct}%</span>
      </td>
      <td className="max-w-[220px] px-3 py-3 text-[11.5px] text-[var(--muted)]">{why}</td>
      <td className="whitespace-nowrap px-5 py-3 text-right">
        <div className="inline-flex flex-wrap items-center justify-end gap-2">
          {duplicate ? (
            <button onClick={onCompare} className="btn-secondary h-8 px-3 text-xs">Compare</button>
          ) : tx.category ? (
            <AsyncButton onClick={onApprove} loadingText="Saving…" className="btn-primary h-8 px-3 text-xs">Accept</AsyncButton>
          ) : (
            <select onChange={(e) => e.target.value && onCategory(e.target.value)} defaultValue="" className="inp h-8 text-xs">
              <option value="">Choose category…</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          )}
          <AsyncButton onClick={onReject} loadingText="Saving…" className="btn-quiet px-2 text-rose-600">
            <X size={12} /> Reject
          </AsyncButton>
        </div>
      </td>
    </tr>
  );
}

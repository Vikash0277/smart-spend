import { useState } from 'react';
import { Plus, Trash2, Info, SlidersHorizontal } from 'lucide-react';
import {
  useGetRulesQuery,
  useGetCategoriesQuery,
  useCreateRuleMutation,
  useUpdateRuleMutation,
  useDeleteRuleMutation,
} from '../features/api/apiSlice';
import { getErrorMessage } from '../utils';
import { PageHeader, Card, AlertBanner, Field, EmptyState } from '../components/ui';

export default function RulesPage() {
  const { data: rules = [], isLoading, isFetching } = useGetRulesQuery();
  const { data: categories = [] } = useGetCategoriesQuery();
  const [createRule] = useCreateRuleMutation();
  const [updateRule] = useUpdateRuleMutation();
  const [deleteRule] = useDeleteRuleMutation();
  const [form, setForm] = useState({ pattern: '', match_field: 'any', category: '', priority: 100 });
  const [msg, setMsg] = useState(null);

  const add = async (e) => {
    e.preventDefault();
    try {
      await createRule(form).unwrap();
      setForm({ pattern: '', match_field: 'any', category: form.category, priority: 100 });
      setMsg({ type: 'ok', text: 'Categorization rule added.' });
    } catch (e) {
      setMsg({ type: 'err', text: getErrorMessage(e) });
    }
  };

  const toggle = async (r) => {
    try {
      await updateRule({ id: r.id, enabled: !r.enabled }).unwrap();
    } catch (e) {
      setMsg({ type: 'err', text: getErrorMessage(e) });
    }
  };

  const remove = async (id) => {
    try {
      await deleteRule(id).unwrap();
      setMsg({ type: 'ok', text: 'Rule deleted.' });
    } catch (e) {
      setMsg({ type: 'err', text: getErrorMessage(e) });
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Categorization rules"
        subtitle="Deterministic regex rules that auto-categorize transactions. Rules learned from corrections can be toggled or removed here."
        updating={isFetching && !isLoading}
      />

      <AlertBanner type={msg?.type} message={msg?.text} onClose={() => setMsg(null)} />

      <Card title="Create rule" subtitle="Lower priority numbers run first (e.g. 80 runs before 100).">
        <form onSubmit={add} className="grid grid-cols-1 md:grid-cols-6 gap-3 items-end">
          <Field label="Pattern (regex, case-insensitive)" className="md:col-span-2">
            <input
              className="inp w-full mono"
              value={form.pattern}
              onChange={(e) => setForm((f) => ({ ...f, pattern: e.target.value }))}
              placeholder="e.g. SWIGGY|ZOMATO"
              required
            />
          </Field>
          <Field label="Match field">
            <select className="inp w-full" value={form.match_field} onChange={(e) => setForm((f) => ({ ...f, match_field: e.target.value }))}>
              <option value="any">any</option>
              <option value="description">description</option>
              <option value="merchant">merchant</option>
            </select>
          </Field>
          <Field label="Category">
            <select className="inp w-full" value={form.category} onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))} required>
              <option value="">Select…</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="Priority">
            <input
              className="inp w-full tabular-nums"
              type="number"
              value={form.priority}
              onChange={(e) => setForm((f) => ({ ...f, priority: Number(e.target.value) }))}
            />
          </Field>
          <button className="btn-primary w-full">
            <Plus size={15} /> Add rule
          </button>
        </form>
      </Card>

      <Card title={`Active & disabled rules (${rules.length})`} bodyClassName="p-0">
        <div className="overflow-auto">
          <table className="text-sm min-w-[900px]">
            <thead className="bg-slate-50/80 border-b border-[var(--border)]">
              <tr className="text-left text-xs uppercase tracking-wider text-[var(--muted)]">
                <th className="py-3 px-5">Pattern</th>
                <th className="py-3 px-3">Field</th>
                <th className="py-3 px-3">Category</th>
                <th className="py-3 px-3">Priority</th>
                <th className="py-3 px-3">Source</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rules.map((r) => (
                <tr key={r.id} className={`border-b border-[var(--border)] last:border-0 hover:bg-slate-50/60 ${!r.enabled ? 'opacity-60' : ''}`}>
                  <td className="py-3 px-5 mono text-[var(--text)]">{r.pattern}</td>
                  <td className="py-3 px-3 text-xs text-[var(--muted)]">{r.match_field}</td>
                  <td className="py-3 px-3 font-medium">{r.category}</td>
                  <td className="py-3 px-3 tabular-nums text-xs">{r.priority}</td>
                  <td className="py-3 px-3">
                    <span className={`inline-flex px-2 py-0.5 rounded-full text-xs border ${
                      r.created_from_correction
                        ? 'bg-sky-50 text-sky-700 border-sky-200'
                        : 'bg-slate-50 text-slate-600 border-slate-200'
                    }`}>
                      {r.created_from_correction ? 'learned' : 'seed'}
                    </span>
                  </td>
                  <td className="py-3 px-3">
                    <button
                      type="button"
                      onClick={() => toggle(r)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${
                        r.enabled
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                          : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                      }`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${r.enabled ? 'bg-emerald-600' : 'bg-slate-400'}`} />
                      {r.enabled ? 'Enabled' : 'Disabled'}
                    </button>
                  </td>
                  <td className="py-3 px-5 text-right">
                    <button
                      onClick={() => remove(r.id)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-rose-600 hover:underline"
                    >
                      <Trash2 size={13} /> Delete
                    </button>
                  </td>
                </tr>
              ))}
              {!isLoading && rules.length === 0 && (
                <tr>
                  <td colSpan={7}>
                    <EmptyState icon={SlidersHorizontal} title="No rules configured" description="Add a pattern rule above to start auto-categorizing." />
                  </td>
                </tr>
              )}
              {isLoading && (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-[var(--muted)]">Loading rules…</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="bg-[var(--brand-soft)] border border-[var(--brand-2)] rounded-xl p-4 text-sm text-emerald-900">
        <div className="flex items-center gap-2 font-semibold mb-2">
          <Info size={16} className="text-[var(--brand)]" />
          How categorization works
        </div>
        <ul className="list-disc pl-5 space-y-1 text-xs text-emerald-800/90 leading-relaxed">
          <li>Deterministic, priority-ordered regex rules run against description and normalized merchant.</li>
          <li>Built-in seeds cover common Indian merchants (Swiggy, Uber, Amazon, Netflix, Indian Oil, etc.) and required categories.</li>
          <li>Manual corrections can learn a rule so future similar transactions auto-categorize.</li>
          <li>Low-confidence or ambiguous items are marked <span className="mono">pending</span> for review; nothing is silently misclassified as final.</li>
          <li>Credit-card bill payments are detected and categorized as <span className="mono">Credit Card Payment</span> and excluded from spend totals to avoid double-counting.</li>
        </ul>
      </div>
    </div>
  );
}

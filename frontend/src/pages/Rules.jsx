import { useRef, useState } from 'react';
import { Plus, Trash2, SlidersHorizontal } from 'lucide-react';
import {
  useGetRulesQuery,
  useGetCategoriesQuery,
  useCreateRuleMutation,
  useUpdateRuleMutation,
  useDeleteRuleMutation,
} from '../features/api/apiSlice';
import { getErrorMessage } from '../utils';
import { AsyncButton, PageHeader, Card, AlertBanner, Field, EmptyState, StatusBadge } from '../components/ui';

export default function RulesPage() {
  const { data: rules = [], isLoading, isFetching } = useGetRulesQuery();
  const { data: categories = [] } = useGetCategoriesQuery();
  const [createRule, { isLoading: creatingRule }] = useCreateRuleMutation();
  const [updateRule] = useUpdateRuleMutation();
  const [deleteRule] = useDeleteRuleMutation();
  const [form, setForm] = useState({ pattern: '', match_field: 'any', category: '', priority: 100 });
  const [msg, setMsg] = useState(null);
  const creatingRef = useRef(false);

  const add = async (e) => {
    e.preventDefault();
    if (creatingRef.current) return;
    creatingRef.current = true;
    try {
      await createRule(form).unwrap();
      setForm({ pattern: '', match_field: 'any', category: form.category, priority: 100 });
      setMsg({ type: 'ok', text: 'Categorization rule added.' });
    } catch (e) {
      setMsg({ type: 'err', text: getErrorMessage(e) });
    } finally {
      creatingRef.current = false;
    }
  };

  const toggle = async (rule) => {
    try {
      await updateRule({ id: rule.id, enabled: !rule.enabled }).unwrap();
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
    <div className="space-y-5">
      <PageHeader
        title="Categorization rules"
        updating={isFetching && !isLoading}
      />

      <AlertBanner type={msg?.type} message={msg?.text} onClose={() => setMsg(null)} />

      <Card title="Create rule" subtitle="Lower priority numbers run first (e.g. 80 runs before 100).">
        <form onSubmit={add} className="grid grid-cols-1 gap-3 md:grid-cols-6 md:items-end">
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
              <option value="any">Any</option>
              <option value="description">Description</option>
              <option value="merchant">Merchant</option>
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
          <AsyncButton type="submit" busy={creatingRule} loadingText="Adding rule…" className="btn-primary w-full">
            <Plus size={15} /> Add rule
          </AsyncButton>
        </form>
      </Card>

      <Card title={`Active and disabled rules (${rules.length})`} bodyClassName="p-0">
        <div className="hidden overflow-x-auto md:block">
          <table className="min-w-[820px] text-sm">
            <thead className="table-head">
              <tr>
                <th className="px-5 py-3 text-left font-medium">Pattern</th>
                <th className="px-3 py-3 text-left font-medium">Field</th>
                <th className="px-3 py-3 text-left font-medium">Category</th>
                <th className="px-3 py-3 text-left font-medium">Priority</th>
                <th className="px-3 py-3 text-left font-medium">Source</th>
                <th className="px-3 py-3 text-left font-medium">Status</th>
                <th className="px-5 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rules.map((rule) => (
                <tr key={rule.id} className={`table-row ${!rule.enabled ? 'opacity-60' : ''}`}>
                  <td className="px-5 py-3 mono text-[12px] text-[var(--text)]">{rule.pattern}</td>
                  <td className="px-3 py-3 text-xs text-[var(--muted)]">{rule.match_field}</td>
                  <td className="px-3 py-3 text-[12.5px] font-medium">{rule.category}</td>
                  <td className="px-3 py-3 text-xs tabular-nums">{rule.priority}</td>
                  <td className="px-3 py-3">
                    <StatusBadge status={rule.created_from_correction ? 'info' : 'neutral'} tone={rule.created_from_correction ? 'info' : 'neutral'}>
                      {rule.created_from_correction ? 'Learned' : 'Seed'}
                    </StatusBadge>
                  </td>
                  <td className="px-3 py-3">
                    <AsyncButton
                      type="button"
                      onClick={() => toggle(rule)}
                      loadingText="Saving…"
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        rule.enabled
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                          : 'border-stone-200 bg-stone-100 text-stone-600 hover:bg-stone-200'
                      }`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${rule.enabled ? 'bg-emerald-600' : 'bg-stone-400'}`} />
                      {rule.enabled ? 'Enabled' : 'Disabled'}
                    </AsyncButton>
                  </td>
                  <td className="px-5 py-3 text-right">
                    <AsyncButton onClick={() => remove(rule.id)} loadingText="Deleting…" className="btn-quiet text-rose-600">
                      <Trash2 size={13} /> Delete
                    </AsyncButton>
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
                <tr><td colSpan={7} className="py-10 text-center text-[var(--muted)]">Loading rules…</td></tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="divide-y divide-[var(--border)] md:hidden">
          {rules.map((rule) => (
            <div key={rule.id} className={`space-y-2 p-4 ${!rule.enabled ? 'opacity-60' : ''}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="mono truncate text-[12px] font-medium">{rule.pattern}</div>
                  <div className="mt-1 text-[11px] text-[var(--muted)]">
                    {rule.match_field} · priority {rule.priority} · {rule.created_from_correction ? 'learned' : 'seed'}
                  </div>
                </div>
                <StatusBadge status={rule.enabled ? 'approved' : 'neutral'} tone={rule.enabled ? 'approved' : 'neutral'}>
                  {rule.enabled ? 'Enabled' : 'Disabled'}
                </StatusBadge>
              </div>
              <div className="text-[12px] font-medium">{rule.category}</div>
              <div className="flex items-center justify-between pt-1">
                <AsyncButton
                  type="button"
                  onClick={() => toggle(rule)}
                  loadingText="Saving…"
                  className="btn-secondary h-8 px-3 text-xs"
                >
                  {rule.enabled ? 'Disable' : 'Enable'}
                </AsyncButton>
                <AsyncButton onClick={() => remove(rule.id)} loadingText="Deleting…" className="btn-quiet text-rose-600">
                  <Trash2 size={13} /> Delete
                </AsyncButton>
              </div>
            </div>
          ))}
          {!isLoading && rules.length === 0 && (
            <EmptyState icon={SlidersHorizontal} title="No rules configured" description="Add a pattern rule above to start auto-categorizing." />
          )}
        </div>
      </Card>
    </div>
  );
}

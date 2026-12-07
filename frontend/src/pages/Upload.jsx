import { useState } from 'react';
import {
  UploadCloud,
  FileSpreadsheet,
  RefreshCw,
  Eye,
  Check,
  Trash2,
  AlertTriangle,
  X,
} from 'lucide-react';
import {
  useGetDocumentsQuery,
  useGetPreviewQuery,
  useUploadDocumentMutation,
  useCommitDocumentMutation,
  useReprocessDocumentMutation,
  useDeleteDocumentMutation,
} from '../features/api/apiSlice';
import { fmtMoney, short, getErrorMessage } from '../utils';
import { PageHeader, Card, StatusBadge, AlertBanner, Field, EmptyState } from '../components/ui';

export default function UploadPage() {
  const { data: docs = [], isLoading, isFetching, refetch } = useGetDocumentsQuery();
  const [uploadDocument, { isLoading: uploading }] = useUploadDocumentMutation();
  const [commitDocument] = useCommitDocumentMutation();
  const [reprocessDocument] = useReprocessDocumentMutation();
  const [deleteDocument] = useDeleteDocumentMutation();

  const [files, setFiles] = useState([]);
  const [dragActive, setDragActive] = useState(false);
  const [docType, setDocType] = useState('unknown');
  const [accountName, setAccountName] = useState('');
  const [msg, setMsg] = useState(null);
  const [previewId, setPreviewId] = useState(null);
  const [previewTab, setPreviewTab] = useState('normalized');

  const activePreviewId = previewId ?? docs[0]?.id ?? null;
  const previewState = useGetPreviewQuery(activePreviewId, { skip: !activePreviewId });
  const preview = previewState.data;
  const loadingPreview = previewState.isFetching;

  const addFiles = (fileList) => {
    const incoming = Array.from(fileList || []);
    if (incoming.length === 0) return;
    setFiles((prev) => {
      const seen = new Set(prev.map((f) => `${f.name}:${f.size}`));
      const next = [...prev];
      for (const f of incoming) {
        if (!seen.has(`${f.name}:${f.size}`)) next.push(f);
      }
      return next;
    });
  };

  const removeSelectedFile = (idx) => {
    setFiles((prev) => prev.filter((_, i) => i !== idx));
  };

  const onUpload = async (e) => {
    e.preventDefault();
    if (files.length === 0) return;
    setMsg(null);
    let totalInserted = 0;
    let totalSkipped = 0;
    let totalMatches = 0;
    let duplicates = 0;
    let lastDocId = null;
    const errors = [];

    for (const f of files) {
      try {
        const res = await uploadDocument({ file: f, docType, accountName }).unwrap();
        if (res.duplicateUpload) {
          duplicates++;
        } else {
          totalInserted += res.normalization?.inserted ?? 0;
          totalSkipped += res.normalization?.skipped ?? 0;
          totalMatches += res.reconciliation?.matchesCreated ?? 0;
        }
        if (res.document?.id) lastDocId = res.document.id;
      } catch (err) {
        errors.push(`${f.name}: ${getErrorMessage(err)}`);
      }
    }

    if (lastDocId) {
      setPreviewId(lastDocId);
      setPreviewTab('normalized');
    }

    if (errors.length > 0) {
      setMsg({ type: 'err', text: `Some files failed: ${errors.join(' | ')}` });
    } else if (files.length === 1 && duplicates === 1) {
      setMsg({ type: 'info', text: 'This exact file was already uploaded (same SHA-256). Existing document returned.' });
    } else {
      setMsg({
        type: 'ok',
        text: `Processed ${files.length} file(s): ${totalInserted} transactions normalized, ${totalSkipped} skipped, ${duplicates} duplicate file(s) skipped, ${totalMatches} reconciliation match(es) suggested.`,
      });
    }

    setFiles([]);
    setAccountName('');
    setDocType('unknown');
    e.target.reset();
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragActive(false);
    if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files);
  };

  const openPreview = (id) => {
    setPreviewId(id);
    setPreviewTab('normalized');
  };

  const commit = async (id) => {
    try {
      await commitDocument(id).unwrap();
      setMsg({ type: 'ok', text: 'Document committed to ledger. Pending items remain in Review Queue.' });
    } catch (e) {
      setMsg({ type: 'err', text: getErrorMessage(e) });
    }
  };

  const remove = async (id) => {
    if (!confirm('Delete this document and its extracted transactions? This cannot be undone.')) return;
    try {
      await deleteDocument(id).unwrap();
      if (activePreviewId === id) setPreviewId(null);
      setMsg({ type: 'ok', text: 'Document deleted.' });
    } catch (e) {
      setMsg({ type: 'err', text: getErrorMessage(e) });
    }
  };

  const reprocess = async (id) => {
    try {
      setMsg({ type: 'info', text: 'Reprocessing document…' });
      await reprocessDocument(id).unwrap();
      setMsg({ type: 'ok', text: 'Document reprocessed successfully.' });
    } catch (e) {
      setMsg({ type: 'err', text: getErrorMessage(e) });
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Upload statements"
        subtitle="Ingest CSV, Excel (XLS/XLSX), or PDF statements. Files are fingerprinted (SHA-256) for idempotent uploads."
        updating={isFetching && !isLoading}
      />

      <AlertBanner type={msg?.type} message={msg?.text} onClose={() => setMsg(null)} />

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <Card title="New upload" subtitle="Supported: .csv, .xlsx, .xls, .pdf">
          <form onSubmit={onUpload} className="space-y-4">
            <label
              onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
              onDragLeave={() => setDragActive(false)}
              onDrop={handleDrop}
              className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-6 text-center cursor-pointer transition-colors ${
                dragActive
                  ? 'border-[var(--brand)] bg-[var(--brand-soft)]'
                  : 'border-[var(--border)] bg-slate-50/60 hover:bg-slate-50'
              }`}
            >
              <UploadCloud size={26} className="text-[var(--brand)] mb-2" />
              <div className="text-sm font-medium text-[var(--text)]">
                {files.length > 0
                  ? `${files.length} file(s) selected`
                  : 'Drop statements here or click to browse'}
              </div>
              <div className="text-xs text-[var(--muted)] mt-1">
                Select one or multiple files · Max 15 MB each
              </div>
              <input
                type="file"
                multiple
                accept=".csv,.xlsx,.xls,.pdf"
                onChange={(e) => addFiles(e.target.files)}
                className="sr-only"
              />
            </label>

            {files.length > 0 && (
              <ul className="space-y-1.5 max-h-36 overflow-auto border border-[var(--border)] rounded-lg p-2 bg-slate-50/50">
                {files.map((f, idx) => (
                  <li key={`${f.name}-${f.size}`} className="flex items-center justify-between gap-2 text-xs px-2 py-1 rounded bg-white border border-[var(--border)]">
                    <span className="truncate font-medium text-[var(--text)]" title={f.name}>{f.name}</span>
                    <button
                      type="button"
                      onClick={() => removeSelectedFile(idx)}
                      className="text-[var(--muted)] hover:text-rose-600 shrink-0"
                      aria-label={`Remove ${f.name}`}
                    >
                      <X size={13} />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <Field label="Document type (optional override)">
              <select value={docType} onChange={(e) => setDocType(e.target.value)} className="inp w-full">
                <option value="unknown">Auto-detect</option>
                <option value="bank_statement">Bank statement</option>
                <option value="credit_card_statement">Credit card statement</option>
                <option value="payment_export">Payment export</option>
              </select>
            </Field>

            <Field label="Account / card name (optional, will be masked)">
              <input
                value={accountName}
                onChange={(e) => setAccountName(e.target.value)}
                placeholder="e.g. HDFC Savings XXXX1234"
                className="inp w-full"
              />
            </Field>

            <button disabled={uploading || files.length === 0} className="btn-primary w-full">
              {uploading ? 'Uploading & parsing…' : `Upload & parse${files.length > 1 ? ` (${files.length} files)` : ''}`}
            </button>
          </form>
        </Card>

        <Card
          title="Uploaded documents"
          subtitle={`${docs.length} statement(s) in workspace`}
          className="xl:col-span-2"
          bodyClassName="p-0"
          actions={
            <button onClick={() => refetch()} className="btn-secondary h-8 px-3 text-xs">
              <RefreshCw size={13} /> Refresh
            </button>
          }
        >
          <div className="overflow-auto">
            <table className="text-sm">
              <thead className="bg-slate-50/80">
                <tr className="text-left text-xs uppercase tracking-wider text-[var(--muted)] border-b border-[var(--border)]">
                  <th className="py-3 px-5">File</th>
                  <th className="py-3 px-3">Type</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3 text-right">Rows</th>
                  <th className="py-3 px-3 text-right">Pending</th>
                  <th className="py-3 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {docs.map((d) => (
                  <tr
                    key={d.id}
                    className={`border-b border-[var(--border)] last:border-0 align-top transition-colors ${
                      activePreviewId === d.id ? 'bg-[var(--brand-soft)]/50' : 'hover:bg-slate-50/60'
                    }`}
                  >
                    <td className="py-3 px-5">
                      <div className="font-medium text-[var(--text)]">{d.original_name}</div>
                      <div className="text-[11px] text-[var(--muted)] mono mt-0.5">{d.sha256?.slice(0, 12)}…</div>
                      {d.error && <div className="text-xs text-amber-700 mt-1">{short(d.error, 120)}</div>}
                    </td>
                    <td className="py-3 px-3 text-xs text-[var(--muted)]">{d.doc_type}</td>
                    <td className="py-3 px-3"><StatusBadge status={d.status} /></td>
                    <td className="py-3 px-3 text-right tabular-nums">{d.transaction_count ?? d.row_count}</td>
                    <td className="py-3 px-3 text-right tabular-nums">{d.pending_count ?? 0}</td>
                    <td className="py-3 px-5">
                      <div className="flex items-center justify-end gap-2 whitespace-nowrap text-xs font-medium">
                        <button onClick={() => openPreview(d.id)} className="inline-flex items-center gap-1 text-[var(--brand)] hover:underline">
                          <Eye size={13} /> Preview
                        </button>
                        <button onClick={() => commit(d.id)} className="inline-flex items-center gap-1 text-emerald-700 hover:underline">
                          <Check size={13} /> Commit
                        </button>
                        <button onClick={() => reprocess(d.id)} className="inline-flex items-center gap-1 text-[var(--muted)] hover:text-[var(--text)] hover:underline">
                          <RefreshCw size={12} /> Reprocess
                        </button>
                        <button onClick={() => remove(d.id)} className="inline-flex items-center gap-1 text-rose-600 hover:underline">
                          <Trash2 size={12} /> Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {!isLoading && docs.length === 0 && (
                  <tr>
                    <td colSpan={6}>
                      <EmptyState
                        icon={FileSpreadsheet}
                        title="No documents uploaded yet"
                        description="Upload a CSV, Excel, or PDF statement on the left to begin extracting transactions."
                      />
                    </td>
                  </tr>
                )}
                {isLoading && (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-[var(--muted)]">Loading documents…</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      {/* Preview Section */}
      <Card
        title="Extracted transaction preview"
        subtitle={
          preview?.document
            ? `${preview.document.original_name} · ${preview.transactions?.length || 0} normalized / ${preview.rawExtractions?.length || 0} raw rows`
            : 'Inspect normalized rows and raw parser extractions before committing.'
        }
        actions={
          preview && (
            <div className="inline-flex rounded-lg border border-[var(--border)] p-0.5 bg-slate-50 text-xs font-medium">
              <button
                type="button"
                onClick={() => setPreviewTab('normalized')}
                className={`px-3 py-1.5 rounded-md transition-colors ${
                  previewTab === 'normalized' ? 'bg-white text-[var(--text)] shadow-xs' : 'text-[var(--muted)]'
                }`}
              >
                Normalized ({preview.transactions?.length || 0})
              </button>
              <button
                type="button"
                onClick={() => setPreviewTab('raw')}
                className={`px-3 py-1.5 rounded-md transition-colors ${
                  previewTab === 'raw' ? 'bg-white text-[var(--text)] shadow-xs' : 'text-[var(--muted)]'
                }`}
              >
                Raw extractions ({preview.rawExtractions?.length || 0})
              </button>
            </div>
          )
        }
      >
        {loadingPreview && <div className="text-[var(--muted)] text-sm py-6 text-center">Loading preview…</div>}
        {!loadingPreview && !preview && (
          <EmptyState
            icon={Eye}
            title="No document selected"
            description="Click Preview on any uploaded document above to inspect its normalized and raw rows."
          />
        )}
        {!loadingPreview && preview && (
          <div className="space-y-4">
            {preview.transactions.length === 0 && (preview.rawExtractions?.length || 0) > 0 && (
              <div className="flex items-start gap-2.5 p-3.5 rounded-xl text-sm border bg-amber-50 text-amber-800 border-amber-200">
                <AlertTriangle size={17} className="shrink-0 mt-0.5" />
                <span>
                  Rows were extracted from the file, but none could be normalized into transactions. Switch to{' '}
                  <span className="font-semibold">Raw extractions</span> to inspect parse warnings, then click{' '}
                  <span className="font-semibold">Reprocess</span>.
                </span>
              </div>
            )}

            {previewTab === 'normalized' ? (
              <div className="overflow-auto max-h-[480px] border border-[var(--border)] rounded-xl">
                <table className="text-xs">
                  <thead className="sticky top-0 bg-slate-50 border-b border-[var(--border)]">
                    <tr className="text-left text-[var(--muted)] uppercase tracking-wider">
                      <th className="py-2.5 px-3">Row</th>
                      <th className="py-2.5 px-3">Date</th>
                      <th className="py-2.5 px-3">Orig. Date</th>
                      <th className="py-2.5 px-3">Description</th>
                      <th className="py-2.5 px-3 text-right">Amount</th>
                      <th className="py-2.5 px-3">Type</th>
                      <th className="py-2.5 px-3">Category</th>
                      <th className="py-2.5 px-3">Conf.</th>
                      <th className="py-2.5 px-3">Review</th>
                      <th className="py-2.5 px-3">Flags</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.transactions.map((t) => (
                      <tr key={t.id} className="border-b border-[var(--border)] last:border-0 hover:bg-slate-50/60">
                        <td className="py-2.5 px-3 mono text-[var(--muted)]">{t.row_index}</td>
                        <td className="py-2.5 px-3 whitespace-nowrap">{t.transaction_date || '—'}</td>
                        <td className="py-2.5 px-3 whitespace-nowrap text-[var(--muted)]">{t.original_date_text || '—'}</td>
                        <td className="py-2.5 px-3 min-w-[260px]">
                          <div className="font-medium text-[var(--text)]">{short(t.description, 80)}</div>
                          <div className="text-[var(--muted)]">{short(t.source_row_ref, 50)}</div>
                        </td>
                        <td className={`py-2.5 px-3 text-right whitespace-nowrap font-semibold tabular-nums ${t.amount < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                          {fmtMoney(t.amount, t.currency)}
                        </td>
                        <td className="py-2.5 px-3">{t.transaction_type}</td>
                        <td className="py-2.5 px-3">{t.category || '—'}</td>
                        <td className="py-2.5 px-3 tabular-nums">{Math.round((t.confidence_score || 0) * 100)}%</td>
                        <td className="py-2.5 px-3"><StatusBadge status={t.review_status} /></td>
                        <td className="py-2.5 px-3 text-[var(--muted)]">
                          {t.is_excluded_from_spend ? 'excluded' : ''} {t.notes ? 'warn' : ''}
                        </td>
                      </tr>
                    ))}
                    {preview.transactions.length === 0 && (
                      <tr>
                        <td colSpan={10} className="py-8 text-center text-[var(--muted)]">No normalized transactions.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="overflow-auto max-h-[480px] border border-[var(--border)] rounded-xl">
                <table className="text-xs">
                  <thead className="sticky top-0 bg-slate-50 border-b border-[var(--border)]">
                    <tr className="text-left text-[var(--muted)] uppercase tracking-wider">
                      <th className="py-2.5 px-3">Row</th>
                      <th className="py-2.5 px-3">Original date</th>
                      <th className="py-2.5 px-3">Original amount</th>
                      <th className="py-2.5 px-3">Description</th>
                      <th className="py-2.5 px-3">Reference</th>
                      <th className="py-2.5 px-3">Warnings</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(preview.rawExtractions || []).map((r) => (
                      <tr key={r.id} className="border-b border-[var(--border)] last:border-0 align-top hover:bg-slate-50/60">
                        <td className="py-2.5 px-3 mono text-[var(--muted)]">{r.row_index}</td>
                        <td className="py-2.5 px-3 whitespace-nowrap">{r.original_date_text || '—'}</td>
                        <td className="py-2.5 px-3 whitespace-nowrap">{r.original_amount_text || '—'}</td>
                        <td className="py-2.5 px-3 min-w-[260px]">{short(r.description || '—', 100)}</td>
                        <td className="py-2.5 px-3 whitespace-nowrap text-[var(--muted)]">{r.reference_number || '—'}</td>
                        <td className="py-2.5 px-3 text-amber-700 min-w-[220px]">{(r.parse_warnings || []).join('; ') || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}

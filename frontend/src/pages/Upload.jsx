import { useMemo, useRef, useState } from 'react';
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
  useBulkCommitDocumentsMutation,
  useReprocessDocumentMutation,
  useDeleteDocumentMutation,
} from '../features/api/apiSlice';
import { fmtMoney, fmtDocType, fmtShortDate, short, getErrorMessage } from '../utils';
import { AsyncButton, PageHeader, Card, StatusBadge, AlertBanner, Field, EmptyState } from '../components/ui';
import axisSampleUrl from '../../../sample-data/Axis_Bank_Statement_Oct-Nov_2026.csv?url';
import hdfcSampleUrl from '../../../sample-data/HDFC_Bank_Statement_Oct-Nov_2026.pdf?url';
import iciciSampleUrl from '../../../sample-data/ICICI_Savings_Statement_Oct-Nov_2026.xlsx?url';

const sampleStatements = [
  { name: 'Axis Bank statement', filename: 'Axis_Bank_Statement_Oct-Nov_2026.csv', format: 'CSV', url: axisSampleUrl },
  { name: 'HDFC Bank statement', filename: 'HDFC_Bank_Statement_Oct-Nov_2026.pdf', format: 'PDF', url: hdfcSampleUrl },
  { name: 'ICICI Savings statement', filename: 'ICICI_Savings_Statement_Oct-Nov_2026.xlsx', format: 'Excel', url: iciciSampleUrl },
];

function docIssues(doc) {
  if (doc.status === 'failed' && doc.error) return short(doc.error, 72);
  if (doc.error) return short(doc.error, 72);
  const warnings = Number(doc.warnings_count || 0);
  if (warnings > 0) return `${warnings} warning${warnings === 1 ? '' : 's'}`;
  return 'None';
}

function sourceLabel(raw, tx) {
  const rowIndex = raw?.row_index ?? tx?.row_index;
  const page = raw?.page_or_sheet;
  if (page && /^\d+$/.test(String(page))) return `p.${page} · row ${rowIndex ?? '—'}`;
  if (page) return `${page} · row ${rowIndex ?? '—'}`;
  return rowIndex !== undefined && rowIndex !== null ? `row ${rowIndex}` : '—';
}

function validationFor(raw, tx) {
  if (!tx) {
    if ((raw?.parse_warnings || []).length > 0) return { label: 'Needs attention', tone: 'warning' };
    return { label: 'Skipped, not a transaction', tone: 'neutral' };
  }
  const description = `${tx.description || ''} ${tx.category || ''}`;
  if (/credit card payment|card bill/i.test(description)) {
    return { label: 'Likely card bill payment', tone: 'info' };
  }
  if (tx.linked_transaction_id && tx.transaction_type === 'transfer') {
    return { label: 'Transfer pair', tone: 'info' };
  }
  if (tx.transaction_type === 'refund') return { label: 'Refund / reversal', tone: 'info' };
  const warnings = raw?.parse_warnings || [];
  if (warnings.length > 0) return { label: `${warnings.length} warning${warnings.length === 1 ? '' : 's'}`, tone: 'warning' };
  if (tx.notes) return { label: short(tx.notes, 38), tone: 'warning' };
  if (Number(tx.confidence_score || 0) < 0.5) return { label: 'Low confidence', tone: 'warning' };
  return { label: 'Valid', tone: 'valid' };
}

export default function UploadPage() {
  const { data: docs = [], isLoading, isFetching, refetch } = useGetDocumentsQuery();
  const [uploadDocument, { isLoading: uploading }] = useUploadDocumentMutation();
  const [commitDocument] = useCommitDocumentMutation();
  const [bulkCommit, { isLoading: committingAll }] = useBulkCommitDocumentsMutation();
  const [reprocessDocument] = useReprocessDocumentMutation();
  const [deleteDocument] = useDeleteDocumentMutation();

  const fileInputRef = useRef(null);
  const [files, setFiles] = useState([]);
  const [dragActive, setDragActive] = useState(false);
  const [docType, setDocType] = useState('unknown');
  const [accountName, setAccountName] = useState('');
  const [msg, setMsg] = useState(null);
  const [previewId, setPreviewId] = useState(null);
  const [expandedRow, setExpandedRow] = useState(null);
  const [recentUploads, setRecentUploads] = useState([]);

  const activePreviewId = previewId ?? docs[0]?.id ?? null;
  const previewState = useGetPreviewQuery(activePreviewId, { skip: !activePreviewId });
  const preview = previewState.data;
  const loadingPreview = previewState.isFetching;

  const readyDocs = docs.filter((d) => d.status === 'parsed');
  const activeDoc = docs.find((d) => d.id === activePreviewId);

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

  const addSampleFile = async (sample) => {
    try {
      const response = await fetch(sample.url);
      if (!response.ok) throw new Error('Could not load this sample file.');
      const blob = await response.blob();
      addFiles([new File([blob], sample.filename, { type: blob.type })]);
      setMsg({ type: 'ok', text: `${sample.name} added. Select Upload & parse when ready.` });
    } catch (error) {
      setMsg({ type: 'err', text: getErrorMessage(error) });
    }
  };

  const removeSelectedFile = (idx) => {
    setFiles((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragActive(false);
    if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files);
  };

  const onUpload = async () => {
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
          setRecentUploads((prev) => [
            {
              key: `${f.name}-${Date.now()}-${Math.random()}`,
              name: f.name,
              status: 'duplicate',
              message: 'Identical to an existing file (hash match). Skipped.',
            },
            ...prev,
          ]);
        } else {
          totalInserted += res.normalization?.inserted ?? 0;
          totalSkipped += res.normalization?.skipped ?? 0;
          totalMatches += res.reconciliation?.matchesCreated ?? 0;
        }
        if (res.document?.id) lastDocId = res.document.id;
      } catch (err) {
        const text = getErrorMessage(err);
        errors.push(`${f.name}: ${text}`);
        setRecentUploads((prev) => [
          {
            key: `${f.name}-${Date.now()}-${Math.random()}`,
            name: f.name,
            status: 'failed',
            message: text,
          },
          ...prev,
        ]);
      }
    }

    if (lastDocId) setPreviewId(lastDocId);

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
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const openPreview = (id) => {
    setPreviewId(id);
    setExpandedRow(null);
  };

  const commit = async (id) => {
    try {
      await commitDocument(id).unwrap();
      setMsg({ type: 'ok', text: 'Document committed. Pending items remain in the review queue.' });
    } catch (e) {
      setMsg({ type: 'err', text: getErrorMessage(e) });
    }
  };

  const commitAll = async () => {
    if (readyDocs.length === 0) return;
    try {
      const res = await bulkCommit({ ids: readyDocs.map((d) => d.id) }).unwrap();
      setMsg({
        type: 'ok',
        text: `${res.committed} file${res.committed === 1 ? '' : 's'} committed to the ledger${res.failed?.length ? `; ${res.failed.length} failed` : ''}.`,
      });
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

  const mergedRows = useMemo(() => {
    if (!preview) return [];
    const transactions = preview.transactions || [];
    const txByRaw = new Map(
      transactions.filter((t) => t.raw_extraction_id).map((t) => [t.raw_extraction_id, t]),
    );
    const txByRow = new Map(
      transactions.filter((t) => t.row_index !== undefined && t.row_index !== null).map((t) => [String(t.row_index), t]),
    );
    const seen = new Set();
    const rows = (preview.rawExtractions || []).map((raw) => {
      const tx = txByRaw.get(raw.id) || txByRow.get(String(raw.row_index));
      if (tx) seen.add(tx.id);
      return { key: `raw-${raw.id}`, raw, tx };
    });
    transactions.forEach((tx) => {
      if (!seen.has(tx.id)) rows.push({ key: `tx-${tx.id}`, raw: null, tx });
    });
    return rows.sort((a, b) => {
      const ai = Number(a.raw?.row_index ?? a.tx?.row_index ?? 0);
      const bi = Number(b.raw?.row_index ?? b.tx?.row_index ?? 0);
      return ai - bi;
    });
  }, [preview]);

  const renderActions = (doc) => (
    <div className="flex flex-nowrap items-center justify-end gap-1 whitespace-nowrap">
      <AsyncButton onClick={(e) => { e.stopPropagation(); openPreview(doc.id); }} busy={previewId === doc.id && loadingPreview} loadingText="Loading…" className="btn-quiet" title="Preview rows">
        <Eye size={13} /> Preview
      </AsyncButton>
      {doc.status === 'parsed' && (
        <AsyncButton onClick={(e) => { e.stopPropagation(); return commit(doc.id); }} loadingText="Committing…" className="btn-quiet text-[var(--brand)]" title="Commit to ledger">
          <Check size={13} /> Commit
        </AsyncButton>
      )}
      <AsyncButton onClick={(e) => { e.stopPropagation(); return reprocess(doc.id); }} loadingText="Reprocessing…" className="btn-quiet" title="Reprocess">
        <RefreshCw size={13} />
      </AsyncButton>
      <AsyncButton onClick={(e) => { e.stopPropagation(); return remove(doc.id); }} loadingText="Deleting…" className="btn-quiet hover:!text-rose-700" title="Delete document">
        <Trash2 size={13} />
      </AsyncButton>
    </div>
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Upload statements"
        updating={isFetching && !isLoading}
        actions={
          <AsyncButton
            onClick={commitAll}
            disabled={committingAll || readyDocs.length === 0}
            loadingText="Committing…"
            className="btn-primary w-full sm:w-auto"
          >
            <Check size={15} />
            {committingAll ? 'Committing…' : `Commit ${readyDocs.length} ready file${readyDocs.length === 1 ? '' : 's'} to review`}
          </AsyncButton>
        }
      />

      <AlertBanner type={msg?.type} message={msg?.text} onClose={() => setMsg(null)} />

      <div
        onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
        onDragLeave={() => setDragActive(false)}
        onDrop={handleDrop}
        className={`rounded-xl border-2 border-dashed p-4 transition-colors sm:p-5 ${
          dragActive ? 'border-[var(--brand)] bg-[var(--brand-soft)]' : 'border-[#cfc9bc] bg-[#f9f8f4]'
        }`}
      >
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="min-w-0">
            <div className="text-[17px] font-semibold text-[var(--text)]">Drop CSV, XLS/XLSX or PDF files here</div>
            <div className="mt-1 text-[12.5px] leading-relaxed text-[var(--muted)]">
              Multiple files allowed. Originals are kept and every row stays traceable to its file and page.
            </div>
          </div>
          <div className="flex w-full flex-col gap-2 sm:flex-row md:w-auto">
            <select value={docType} onChange={(e) => setDocType(e.target.value)} className="inp w-full sm:w-auto" aria-label="Document type">
              <option value="unknown">Type: auto-detect</option>
              <option value="bank_statement">Bank statement</option>
              <option value="credit_card_statement">Credit card statement</option>
              <option value="payment_export">Payment export</option>
            </select>
            <button type="button" onClick={() => fileInputRef.current?.click()} className="btn-secondary w-full sm:w-auto">
              Browse files
            </button>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".csv,.xlsx,.xls,.pdf"
              onChange={(e) => addFiles(e.target.files)}
              className="sr-only"
            />
          </div>
        </div>

        <div className="mt-4 border-t border-[#ddd7ca] pt-4">
          <div className="mb-2 text-xs font-semibold text-[var(--text)]">Try a sample statement</div>
          <div className="grid gap-2 sm:grid-cols-3">
            {sampleStatements.map((sample) => (
              <div key={sample.filename} className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-white px-3 py-2">
                <div className="min-w-0">
                  <div className="truncate text-xs font-medium text-[var(--text)]">{sample.name}</div>
                  <div className="text-[11px] text-[var(--muted)]">{sample.format} sample</div>
                </div>
                <AsyncButton onClick={() => addSampleFile(sample)} loadingText="Adding…" className="btn-quiet shrink-0 text-xs text-[var(--brand)]">
                  Add
                </AsyncButton>
              </div>
            ))}
          </div>
        </div>

        {files.length > 0 && (
          <div className="mt-4 space-y-3 border-t border-[#ddd7ca] pt-4">
            <ul className="flex flex-wrap gap-2">
              {files.map((f, idx) => (
                <li key={`${f.name}-${f.size}`} className="flex max-w-full items-center gap-2 rounded-lg border border-[var(--border)] bg-white px-3 py-1.5 text-xs">
                  <FileSpreadsheet size={13} className="shrink-0 text-[var(--brand)]" />
                  <span className="truncate font-medium" title={f.name}>{f.name}</span>
                  <button
                    type="button"
                    onClick={() => removeSelectedFile(idx)}
                    className="shrink-0 text-[var(--muted)] hover:text-rose-600"
                    aria-label={`Remove ${f.name}`}
                  >
                    <X size={13} />
                  </button>
                </li>
              ))}
            </ul>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <Field label="Account / card label (optional)" className="w-full sm:max-w-sm">
                <input
                  value={accountName}
                  onChange={(e) => setAccountName(e.target.value)}
                  placeholder="e.g. HDFC Savings XXXX1234"
                  className="inp w-full"
                />
              </Field>
              <AsyncButton onClick={onUpload} disabled={uploading} loadingText="Uploading & parsing…" className="btn-primary">
                <UploadCloud size={15} />
                {uploading ? 'Uploading & parsing…' : `Upload & parse ${files.length} file${files.length === 1 ? '' : 's'}`}
              </AsyncButton>
            </div>
          </div>
        )}
      </div>

      <Card
        title="Files"
        actions={
          <AsyncButton onClick={() => refetch()} loadingText="Refreshing…" className="btn-secondary h-9 px-3 text-xs">
            <RefreshCw size={13} /> Refresh
          </AsyncButton>
        }
        bodyClassName="p-0"
      >
        {/* Desktop file table */}
        <div className="hidden overflow-x-auto md:block">
          <table className="min-w-[900px] text-sm">
            <thead className="table-head">
              <tr>
                <th className="px-5 py-3 text-left font-medium">File</th>
                <th className="px-3 py-3 text-left font-medium">Detected type</th>
                <th className="px-3 py-3 text-left font-medium">Parser</th>
                <th className="px-3 py-3 text-left font-medium">Status</th>
                <th className="px-3 py-3 text-right font-medium">Rows</th>
                <th className="px-3 py-3 text-left font-medium">Issues</th>
                <th className="w-[190px] px-3 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {recentUploads.map((row) => (
                <tr key={row.key} className="table-row">
                  <td className="px-5 py-3">
                    <div className="font-medium text-[13px] text-[var(--text)]">{row.name}</div>
                    <div className="text-[11px] text-[var(--muted)]">{row.message}</div>
                  </td>
                  <td className="px-3 py-3 text-xs text-[var(--muted)]">—</td>
                  <td className="px-3 py-3 mono text-[var(--muted)]">—</td>
                  <td className="px-3 py-3">
                    <StatusBadge status={row.status} tone={row.status === 'failed' ? 'failed' : 'neutral'}>
                      {row.status === 'duplicate' ? 'Duplicate file' : 'Failed'}
                    </StatusBadge>
                  </td>
                  <td className="px-3 py-3 text-right text-xs text-[var(--muted)]">—</td>
                  <td className="max-w-[220px] px-3 py-3 text-xs text-[var(--muted)]">{row.message}</td>
                  <td className="px-5 py-3" />
                </tr>
              ))}
              {docs.map((d) => (
                <tr
                  key={d.id}
                  onClick={() => openPreview(d.id)}
                  className={`table-row cursor-pointer align-top ${activePreviewId === d.id ? 'bg-[var(--brand-soft)]/60' : ''}`}
                >
                  <td className="px-5 py-3">
                    <div className="max-w-[280px] truncate font-medium text-[13px] text-[var(--text)]" title={d.original_name}>{d.original_name}</div>
                    <div className="mono mt-0.5 text-[11px] text-[var(--muted)]">{d.sha256?.slice(0, 12)}…</div>
                  </td>
                  <td className="px-3 py-3 text-xs text-[var(--muted)]">{fmtDocType(d.doc_type)}</td>
                  <td className="px-3 py-3 mono text-[11px] text-[var(--muted)]">{d.parser || '—'}</td>
                  <td className="px-3 py-3">
                    <StatusBadge status={d.status} />
                  </td>
                  <td className="px-3 py-3 text-right text-xs tabular-nums text-[var(--muted)]">
                    {d.transaction_count ?? d.row_count ?? 0}
                  </td>
                  <td className={`max-w-[220px] px-3 py-3 text-xs ${docIssues(d) === 'None' ? 'text-[var(--muted)]' : 'text-amber-700'}`}>
                    {docIssues(d)}
                  </td>
                  <td className="w-[190px] px-3 py-3 text-right">{renderActions(d)}</td>
                </tr>
              ))}
              {!isLoading && docs.length === 0 && recentUploads.length === 0 && (
                <tr>
                  <td colSpan={7}>
                    <EmptyState
                      icon={FileSpreadsheet}
                      title="No documents uploaded yet"
                      description="Drop a CSV, Excel, or PDF statement above to begin extracting transactions."
                    />
                  </td>
                </tr>
              )}
              {isLoading && (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-sm text-[var(--muted)]">Loading documents…</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Phone file cards */}
        <div className="divide-y divide-[var(--border)] md:hidden">
          {recentUploads.map((row) => (
            <div key={row.key} className="space-y-2 p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-medium">{row.name}</div>
                  <div className="mt-0.5 text-[11px] text-[var(--muted)]">{row.message}</div>
                </div>
                <StatusBadge status={row.status} tone={row.status === 'failed' ? 'failed' : 'neutral'}>
                  {row.status === 'duplicate' ? 'Duplicate file' : 'Failed'}
                </StatusBadge>
              </div>
            </div>
          ))}
          {docs.map((d) => (
            <div
              key={d.id}
              role="button"
              tabIndex={0}
              onClick={() => openPreview(d.id)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') openPreview(d.id); }}
              className={`block w-full space-y-2 p-4 text-left ${activePreviewId === d.id ? 'bg-[var(--brand-soft)]/60' : ''}`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-medium" title={d.original_name}>{d.original_name}</div>
                  <div className="mt-0.5 text-[11px] text-[var(--muted)]">{fmtDocType(d.doc_type)} · {d.parser || 'parser pending'}</div>
                </div>
                <StatusBadge status={d.status} />
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11px] text-[var(--muted)]">
                <div>Rows: <span className="font-medium text-[var(--text)]">{d.transaction_count ?? d.row_count ?? 0}</span></div>
                <div className={docIssues(d) === 'None' ? '' : 'text-amber-700'}>Issues: {docIssues(d)}</div>
              </div>
              <div className="pt-1">{renderActions(d)}</div>
            </div>
          ))}
          {!isLoading && docs.length === 0 && recentUploads.length === 0 && (
            <EmptyState
              icon={FileSpreadsheet}
              title="No documents uploaded yet"
              description="Drop a CSV, Excel, or PDF statement above to begin extracting transactions."
            />
          )}
          {isLoading && <div className="py-10 text-center text-sm text-[var(--muted)]">Loading documents…</div>}
        </div>
      </Card>

      <Card
        title={preview?.document ? `Preview: ${preview.document.original_name}` : 'Preview'}
        subtitle={preview?.document ? 'Nothing is saved to the ledger until you commit.' : 'Select a file above to inspect its extracted rows.'}
        actions={
          activeDoc?.status === 'parsed' ? (
            <AsyncButton onClick={() => commit(activeDoc.id)} loadingText="Committing…" className="btn-secondary h-9 px-3 text-xs">
              <Check size={13} /> Commit this file
            </AsyncButton>
          ) : null
        }
        bodyClassName="p-0"
      >
        {loadingPreview && <div className="py-8 text-center text-sm text-[var(--muted)]">Loading preview…</div>}
        {!loadingPreview && !preview && (
          <EmptyState
            icon={Eye}
            title="No document selected"
            description="Choose any uploaded document to inspect its normalized and raw rows."
          />
        )}
        {!loadingPreview && preview && (
          <div>
            {mergedRows.length === 0 && (
              <div className="flex items-start gap-2.5 border-b border-[var(--border)] bg-amber-50 p-4 text-sm text-amber-800">
                <AlertTriangle size={17} className="mt-0.5 shrink-0" />
                <span>Rows were extracted from this file, but none could be normalized into transactions. Reprocess the file after reviewing the parser output.</span>
              </div>
            )}

            {/* Desktop preview table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="min-w-[940px] text-xs">
                <thead className="table-head">
                  <tr>
                    <th className="px-5 py-3 text-left font-medium">Source</th>
                    <th className="px-3 py-3 text-left font-medium">Original date</th>
                    <th className="px-3 py-3 text-left font-medium">Description</th>
                    <th className="px-3 py-3 text-right font-medium">Withdrawal</th>
                    <th className="px-3 py-3 text-right font-medium">Deposit</th>
                    <th className="px-3 py-3 text-right font-medium">Normalized</th>
                    <th className="px-5 py-3 text-left font-medium">Validation</th>
                  </tr>
                </thead>
                <tbody>
                  {mergedRows.map(({ key, raw, tx }) => {
                    const validation = validationFor(raw, tx);
                    const expanded = expandedRow === key;
                    return (
                      <PreviewRow
                        key={key}
                        raw={raw}
                        tx={tx}
                        validation={validation}
                        expanded={expanded}
                        onToggle={() => raw && setExpandedRow(expanded ? null : key)}
                      />
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Phone preview cards */}
            <div className="divide-y divide-[var(--border)] md:hidden">
              {mergedRows.map(({ key, raw, tx }) => {
                const validation = validationFor(raw, tx);
                const expanded = expandedRow === key;
                return (
                  <div key={key} className="space-y-2 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="mono text-[11px] text-[var(--muted)]">{sourceLabel(raw, tx)}</span>
                      <StatusBadge status={validation.tone} tone={validation.tone}>{validation.label}</StatusBadge>
                    </div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium">{raw?.description || tx?.description || '—'}</div>
                        <div className="mt-0.5 text-[11px] text-[var(--muted)]">{fmtShortDate(raw?.original_date_text || tx?.transaction_date)}</div>
                      </div>
                      <div className="shrink-0 text-right">
                        {tx ? (
                          <div className={`text-[13px] font-semibold tabular-nums ${tx.amount < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                            {fmtMoney(tx.amount, tx.currency)}
                          </div>
                        ) : (
                          <div className="text-[12px] text-[var(--muted)]">—</div>
                        )}
                        <div className="text-[11px] text-[var(--muted)]">{tx?.category || 'Unclassified'}</div>
                      </div>
                    </div>
                    {raw && (
                      <button type="button" onClick={() => setExpandedRow(expanded ? null : key)} className="btn-quiet px-0">
                        {expanded ? 'Hide parser details' : 'Show parser details'}
                      </button>
                    )}
                    {expanded && raw && <RawDetails raw={raw} />}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}

function PreviewRow({ raw, tx, validation, expanded, onToggle }) {
  return (
    <>
      <tr className={`table-row align-top ${raw ? 'cursor-pointer' : ''}`} onClick={onToggle}>
        <td className="whitespace-nowrap px-5 py-3 mono text-[11px] text-[var(--muted)]">{sourceLabel(raw, tx)}</td>
        <td className="whitespace-nowrap px-3 py-3 text-[12px]">{fmtShortDate(raw?.original_date_text || tx?.transaction_date)}</td>
        <td className="min-w-[260px] px-3 py-3">
          <div className="font-medium text-[12.5px] text-[var(--text)]">{raw?.description || tx?.description || '—'}</div>
          {(raw?.reference_number || tx?.source_row_ref) && (
            <div className="mt-0.5 text-[11px] text-[var(--muted)]">{short(raw?.reference_number || tx?.source_row_ref, 60)}</div>
          )}
        </td>
        <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-[12px] text-rose-600">
          {tx && tx.amount < 0 ? fmtMoney(Math.abs(tx.amount), tx.currency) : ''}
        </td>
        <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-[12px] text-emerald-700">
          {tx && tx.amount > 0 ? fmtMoney(tx.amount, tx.currency) : ''}
        </td>
        <td className={`whitespace-nowrap px-3 py-3 text-right text-[12px] font-medium tabular-nums ${!tx ? 'text-[var(--muted)]' : tx.amount < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
          {tx ? fmtMoney(tx.amount, tx.currency) : '—'}
        </td>
        <td className="px-5 py-3">
          <StatusBadge status={validation.tone} tone={validation.tone}>{validation.label}</StatusBadge>
        </td>
      </tr>
      {expanded && raw && (
        <tr className="bg-[#fbfaf7]">
          <td colSpan={7} className="px-5 py-3">
            <RawDetails raw={raw} />
          </td>
        </tr>
      )}
    </>
  );
}

function RawDetails({ raw }) {
  return (
    <div className="space-y-2 rounded-lg border border-[var(--border)] bg-white p-3 text-[11px] text-[var(--muted)]">
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        <span>Reference: <span className="font-medium text-[var(--text)]">{raw.reference_number || '—'}</span></span>
        <span>Original amount: <span className="font-medium text-[var(--text)]">{raw.original_amount_text || '—'}</span></span>
        <span>Warnings: <span className={raw.parse_warnings?.length ? 'font-medium text-amber-700' : 'font-medium text-[var(--text)]'}>{raw.parse_warnings?.join('; ') || 'None'}</span></span>
      </div>
      {raw.raw_payload && (
        <pre className="scroll-thin max-h-40 overflow-auto rounded bg-[#f4f2ec] p-2 text-[10px] leading-relaxed text-[#4d554f]">
          {JSON.stringify(raw.raw_payload, null, 2)}
        </pre>
      )}
    </div>
  );
}

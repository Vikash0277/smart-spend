import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react';

// Defaults to same-origin /api (Vite dev proxy in development).
// Set VITE_API_BASE_URL for deployments where the backend is on another domain.
// The backend serves every route under /api, so append it when a bare origin
// (for example https://my-backend.onrender.com) is configured.
const configuredBaseUrl = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
export const API_BASE_URL = !configuredBaseUrl
  ? '/api'
  : /\/api$/.test(configuredBaseUrl)
    ? configuredBaseUrl
    : `${configuredBaseUrl}/api`;

const clean = (params = {}) => {
  const out = {};
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== '' && v !== null) out[k] = v;
  });
  return out;
};

export const apiSlice = createApi({
  reducerPath: 'api',
  baseQuery: fetchBaseQuery({ baseUrl: API_BASE_URL }),
  tagTypes: ['Documents', 'Document', 'Transactions', 'Review', 'Rules', 'Analytics', 'Categories'],
  endpoints: (builder) => ({
    getDocuments: builder.query({
      query: () => '/documents',
      providesTags: (result) => [
        { type: 'Documents', id: 'LIST' },
        ...(result || []).map((d) => ({ type: 'Document', id: d.id })),
      ],
    }),
    getDocument: builder.query({
      query: (id) => `/documents/${id}`,
      providesTags: (_r, _e, id) => [{ type: 'Document', id }],
    }),
    getPreview: builder.query({
      query: (id) => `/documents/${id}/preview`,
      providesTags: (_r, _e, id) => [{ type: 'Document', id }, { type: 'Transactions', id: 'LIST' }],
    }),
    uploadDocument: builder.mutation({
      query: ({ file, docType, accountName }) => {
        const fd = new FormData();
        fd.append('file', file);
        if (docType) fd.append('doc_type', docType);
        if (accountName) fd.append('account_name', accountName);
        return { url: '/documents/upload', method: 'POST', body: fd };
      },
      invalidatesTags: [
        { type: 'Documents', id: 'LIST' },
        { type: 'Transactions', id: 'LIST' },
        { type: 'Review', id: 'LIST' },
        { type: 'Analytics', id: 'SUMMARY' },
      ],
    }),
    commitDocument: builder.mutation({
      query: (id) => ({ url: `/documents/${id}/commit`, method: 'POST' }),
      invalidatesTags: (_r, _e, id) => [
        { type: 'Documents', id: 'LIST' },
        { type: 'Document', id },
        { type: 'Transactions', id: 'LIST' },
        { type: 'Analytics', id: 'SUMMARY' },
      ],
    }),
    bulkCommitDocuments: builder.mutation({
      query: (ids) => ({ url: '/documents/commit', method: 'POST', body: { ids } }),
      invalidatesTags: [
        { type: 'Documents', id: 'LIST' },
        { type: 'Transactions', id: 'LIST' },
        { type: 'Review', id: 'LIST' },
        { type: 'Analytics', id: 'SUMMARY' },
      ],
    }),
    reprocessDocument: builder.mutation({
      query: (id) => ({ url: `/documents/${id}/reprocess`, method: 'POST' }),
      invalidatesTags: (_r, _e, id) => [
        { type: 'Documents', id: 'LIST' },
        { type: 'Document', id },
        { type: 'Transactions', id: 'LIST' },
        { type: 'Review', id: 'LIST' },
        { type: 'Analytics', id: 'SUMMARY' },
      ],
    }),
    deleteDocument: builder.mutation({
      query: (id) => ({ url: `/documents/${id}`, method: 'DELETE' }),
      invalidatesTags: [
        { type: 'Documents', id: 'LIST' },
        { type: 'Transactions', id: 'LIST' },
        { type: 'Review', id: 'LIST' },
        { type: 'Analytics', id: 'SUMMARY' },
      ],
    }),

    getTransactions: builder.query({
      query: (params = {}) => ({ url: '/transactions', params: clean(params) }),
      providesTags: (result) => [
        { type: 'Transactions', id: 'LIST' },
        ...(result?.transactions || []).map((t) => ({ type: 'Transactions', id: t.id })),
      ],
    }),
    updateTransaction: builder.mutation({
      query: ({ id, ...patch }) => ({ url: `/transactions/${id}`, method: 'PATCH', body: patch }),
      invalidatesTags: (_r, _e, { id }) => [
        { type: 'Transactions', id },
        { type: 'Transactions', id: 'LIST' },
        { type: 'Review', id: 'LIST' },
        { type: 'Analytics', id: 'SUMMARY' },
      ],
    }),
    bulkCategorize: builder.mutation({
      query: (body) => ({ url: '/transactions/bulk-categorize', method: 'POST', body }),
      invalidatesTags: [
        { type: 'Transactions', id: 'LIST' },
        { type: 'Review', id: 'LIST' },
        { type: 'Analytics', id: 'SUMMARY' },
        { type: 'Rules', id: 'LIST' },
      ],
    }),
    correctCategory: builder.mutation({
      query: ({ id, category, learn_rule }) => ({ url: `/transactions/${id}/correct-category`, method: 'POST', body: { category, learn_rule } }),
      invalidatesTags: (_r, _e, { id }) => [
        { type: 'Transactions', id },
        { type: 'Transactions', id: 'LIST' },
        { type: 'Review', id: 'LIST' },
        { type: 'Analytics', id: 'SUMMARY' },
        { type: 'Rules', id: 'LIST' },
      ],
    }),

    getReview: builder.query({
      query: () => '/review',
      providesTags: [{ type: 'Review', id: 'LIST' }],
    }),
    bulkReviewTransactions: builder.mutation({
      query: (status) => ({ url: '/review/transactions/bulk', method: 'POST', body: { status } }),
      invalidatesTags: [
        { type: 'Review', id: 'LIST' },
        { type: 'Transactions', id: 'LIST' },
        { type: 'Analytics', id: 'SUMMARY' },
      ],
    }),
    bulkAcceptMatches: builder.mutation({
      query: (ids) => ({ url: '/reconciliation/bulk-accept', method: 'POST', body: { ids } }),
      invalidatesTags: [
        { type: 'Review', id: 'LIST' },
        { type: 'Transactions', id: 'LIST' },
        { type: 'Analytics', id: 'SUMMARY' },
      ],
    }),
    bulkRejectMatches: builder.mutation({
      query: (ids) => ({ url: '/reconciliation/bulk-reject', method: 'POST', body: { ids } }),
      invalidatesTags: [
        { type: 'Review', id: 'LIST' },
        { type: 'Transactions', id: 'LIST' },
        { type: 'Analytics', id: 'SUMMARY' },
      ],
    }),
    acceptMatch: builder.mutation({
      query: (id) => ({ url: `/reconciliation/${id}/accept`, method: 'POST' }),
      invalidatesTags: [
        { type: 'Review', id: 'LIST' },
        { type: 'Transactions', id: 'LIST' },
        { type: 'Analytics', id: 'SUMMARY' },
      ],
    }),
    rejectMatch: builder.mutation({
      query: (id) => ({ url: `/reconciliation/${id}/reject`, method: 'POST' }),
      invalidatesTags: [
        { type: 'Review', id: 'LIST' },
        { type: 'Transactions', id: 'LIST' },
        { type: 'Analytics', id: 'SUMMARY' },
      ],
    }),
    keepAsIncome: builder.mutation({
      query: (id) => ({ url: `/reconciliation/${id}/keep-income`, method: 'POST' }),
      invalidatesTags: [
        { type: 'Review', id: 'LIST' },
        { type: 'Transactions', id: 'LIST' },
        { type: 'Analytics', id: 'SUMMARY' },
      ],
    }),
    runReconciliation: builder.mutation({
      query: () => ({ url: '/reconciliation/run', method: 'POST' }),
      invalidatesTags: [
        { type: 'Review', id: 'LIST' },
        { type: 'Transactions', id: 'LIST' },
        { type: 'Analytics', id: 'SUMMARY' },
      ],
    }),

    getRules: builder.query({
      query: () => '/rules',
      providesTags: (result) => [
        { type: 'Rules', id: 'LIST' },
        ...(result || []).map((r) => ({ type: 'Rules', id: r.id })),
      ],
    }),
    createRule: builder.mutation({
      query: (body) => ({ url: '/rules', method: 'POST', body }),
      invalidatesTags: [{ type: 'Rules', id: 'LIST' }],
    }),
    updateRule: builder.mutation({
      query: ({ id, ...body }) => ({ url: `/rules/${id}`, method: 'PATCH', body }),
      invalidatesTags: (_r, _e, { id }) => [{ type: 'Rules', id }, { type: 'Rules', id: 'LIST' }],
    }),
    deleteRule: builder.mutation({
      query: (id) => ({ url: `/rules/${id}`, method: 'DELETE' }),
      invalidatesTags: [{ type: 'Rules', id: 'LIST' }],
    }),

    getSummary: builder.query({
      query: (params = {}) => ({ url: '/analytics/summary', params: clean(params) }),
      providesTags: [{ type: 'Analytics', id: 'SUMMARY' }],
    }),
    getCategories: builder.query({
      query: () => '/categories',
      providesTags: [{ type: 'Categories', id: 'LIST' }],
    }),
  }),
});

export const {
  useGetDocumentsQuery,
  useGetDocumentQuery,
  useGetPreviewQuery,
  useLazyGetPreviewQuery,
  useUploadDocumentMutation,
  useCommitDocumentMutation,
  useBulkCommitDocumentsMutation,
  useReprocessDocumentMutation,
  useDeleteDocumentMutation,
  useGetTransactionsQuery,
  useLazyGetTransactionsQuery,
  useUpdateTransactionMutation,
  useBulkCategorizeMutation,
  useCorrectCategoryMutation,
  useGetReviewQuery,
  useBulkReviewTransactionsMutation,
  useBulkAcceptMatchesMutation,
  useBulkRejectMatchesMutation,
  useAcceptMatchMutation,
  useRejectMatchMutation,
  useKeepAsIncomeMutation,
  useRunReconciliationMutation,
  useGetRulesQuery,
  useCreateRuleMutation,
  useUpdateRuleMutation,
  useDeleteRuleMutation,
  useGetSummaryQuery,
  useLazyGetSummaryQuery,
  useGetCategoriesQuery,
} = apiSlice;

async function downloadTransactions(params = {}, format = 'csv') {
  const sp = new URLSearchParams();
  Object.entries(clean(params)).forEach(([k, v]) => sp.set(k, v));
  if (format === 'xlsx') sp.set('format', 'xlsx');
  const res = await fetch(`${API_BASE_URL}/transactions/export?${sp.toString()}`);
  if (!res.ok) throw new Error('Export failed');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = format === 'xlsx' ? 'smartspend-transactions.xlsx' : 'smartspend-transactions.csv';
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadTransactionsCsv(params = {}) {
  return downloadTransactions(params, 'csv');
}

export function downloadTransactionsExcel(params = {}) {
  return downloadTransactions(params, 'xlsx');
}

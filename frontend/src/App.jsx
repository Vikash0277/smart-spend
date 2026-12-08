import { lazy, Suspense } from 'react';
import { NavLink, Route, Routes, Navigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import {
  LayoutDashboard,
  UploadCloud,
  List,
  CheckSquare,
  SlidersHorizontal,
  LoaderCircle,
} from 'lucide-react';
import { useGetReviewQuery } from './features/api/apiSlice';

const routeImports = {
  '/': () => import('./pages/Dashboard'),
  '/upload': () => import('./pages/Upload'),
  '/transactions': () => import('./pages/Transactions'),
  '/review': () => import('./pages/Review'),
  '/rules': () => import('./pages/Rules'),
};

const Dashboard = lazy(routeImports['/']);
const UploadPage = lazy(routeImports['/upload']);
const TransactionsPage = lazy(routeImports['/transactions']);
const ReviewPage = lazy(routeImports['/review']);
const RulesPage = lazy(routeImports['/rules']);

const prefetchRoute = (to) => {
  routeImports[to]?.().catch(() => {
    // A retry happens automatically when the route renders.
  });
};

const nav = [
  { to: '/', label: 'Dashboard', shortLabel: 'Dashboard', icon: LayoutDashboard },
  { to: '/upload', label: 'Upload', shortLabel: 'Upload', icon: UploadCloud },
  { to: '/review', label: 'Review queue', shortLabel: 'Review', icon: CheckSquare, showBadge: true },
  { to: '/transactions', label: 'Transactions', shortLabel: 'Ledger', icon: List },
  { to: '/rules', label: 'Rules', shortLabel: 'Rules', icon: SlidersHorizontal },
];

function RouteFallback() {
  return (
    <div className="space-y-5" aria-busy="true">
      <div className="h-8 w-44 animate-pulse rounded-lg bg-stone-200/80" />
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-[118px] animate-pulse rounded-xl border border-[var(--border)] bg-white" />
        ))}
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <div className="h-80 animate-pulse rounded-xl border border-[var(--border)] bg-white" />
        <div className="h-80 animate-pulse rounded-xl border border-[var(--border)] bg-white" />
      </div>
    </div>
  );
}

function SidebarContent({ reviewCount }) {
  return (
    <>
      <div className="px-6 pb-9 pt-7">
        <span className="text-[20px] font-semibold tracking-[-0.025em] text-white">SmartSpend</span>
      </div>

      <nav className="flex-1 space-y-1 px-3" aria-label="Main navigation">
        {nav.map(({ to, label, icon: Icon, showBadge }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            onMouseEnter={() => prefetchRoute(to)}
            onFocus={() => prefetchRoute(to)}
            className={({ isActive }) =>
              `flex items-center justify-between gap-3 rounded-md px-3 py-2.5 text-[14px] transition-colors ${
                isActive
                  ? 'bg-[var(--sidebar-active)] font-medium text-white'
                  : 'text-[#aab1ab] hover:bg-white/5 hover:text-white'
              }`
            }
          >
            <span className="flex items-center gap-3">
              <Icon size={17} strokeWidth={1.8} />
              {label}
            </span>
            {showBadge && reviewCount > 0 && (
              <span className="min-w-[24px] rounded-full bg-[#f59e0b] px-1.5 py-0.5 text-center text-[11px] font-semibold leading-4 tabular-nums text-[#211500]">
                {reviewCount}
              </span>
            )}
          </NavLink>
        ))}
      </nav>

      <div className="px-6 pb-7 pt-6 text-[11px] leading-relaxed text-[#6e7770]">
        Statement &amp; ledger analyzer
      </div>
    </>
  );
}

export default function App() {
  const { data: reviewData } = useGetReviewQuery();
  const pendingMutation = useSelector((state) =>
    Object.values(state.api?.mutations || {}).find((mutation) => mutation?.status === 'pending'),
  );
  const reviewCount =
    reviewData?.counts
      ? (reviewData.counts.lowConfidence || 0) + (reviewData.counts.possibleMatches || 0) + (reviewData.counts.duplicates || 0)
      : (reviewData?.pendingTransactions?.length || 0) + (reviewData?.suggestedMatches?.length || 0);

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      {pendingMutation && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed left-1/2 top-3 z-50 inline-flex -translate-x-1/2 items-center gap-2 rounded-full border border-[var(--brand-2)] bg-white px-3.5 py-2 text-xs font-medium text-[var(--text)] shadow-lg"
        >
          <LoaderCircle size={15} className="animate-spin text-[var(--brand)]" />
          {pendingMutation.endpointName === 'uploadDocument' ? 'Uploading and parsing…' :
            pendingMutation.endpointName === 'reprocessDocument' ? 'Reprocessing statement…' :
              pendingMutation.endpointName === 'bulkCommitDocuments' || pendingMutation.endpointName === 'commitDocument' ? 'Saving document…' :
                pendingMutation.endpointName === 'deleteDocument' ? 'Deleting document…' :
                  'Saving changes…'}
        </div>
      )}
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[228px] flex-col bg-[var(--sidebar)] lg:flex">
        <SidebarContent reviewCount={reviewCount} />
      </aside>

      <div className="lg:pl-[228px]">
        {/* Phone top bar */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-[#26302a] bg-[var(--sidebar)] px-4 text-white lg:hidden">
          <span className="text-[18px] font-semibold tracking-[-0.02em]">SmartSpend</span>
          {reviewCount > 0 && (
            <NavLink
              to="/review"
              className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-medium text-[#e7ece8]"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-[#f59e0b]" />
              {reviewCount} to review
            </NavLink>
          )}
        </header>

        <main className="mx-auto w-full max-w-[1240px] px-4 pb-safe-nav pt-5 sm:px-6 sm:pt-7 lg:px-8 lg:pt-8">
          <Suspense fallback={<RouteFallback />}>
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/upload" element={<UploadPage />} />
              <Route path="/transactions" element={<TransactionsPage />} />
              <Route path="/review" element={<ReviewPage />} />
              <Route path="/rules" element={<RulesPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </main>
      </div>

      {/* Phone bottom navigation */}
      <nav
        className="fixed inset-x-0 bottom-0 z-40 border-t border-[#2a332d] bg-[var(--sidebar)] pb-[env(safe-area-inset-bottom)] lg:hidden"
        aria-label="Primary navigation"
      >
        <div className="grid grid-cols-5">
          {nav.map(({ to, shortLabel, icon: Icon, showBadge }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              onMouseEnter={() => prefetchRoute(to)}
              onFocus={() => prefetchRoute(to)}
              className={({ isActive }) =>
                `relative flex min-h-[58px] flex-col items-center justify-center gap-1 px-1 py-2 text-[10px] font-medium transition-colors ${
                  isActive ? 'text-[#5eead4]' : 'text-[#9ca69f] hover:text-white'
                }`
              }
            >
              <Icon size={19} strokeWidth={1.9} />
              <span className="truncate">{shortLabel}</span>
              {showBadge && reviewCount > 0 && (
                <span className="absolute right-[calc(50%-21px)] top-1.5 min-w-[16px] rounded-full bg-[#f59e0b] px-1 text-center text-[9px] font-bold leading-4 text-[#211500] tabular-nums">
                  {reviewCount > 99 ? '99+' : reviewCount}
                </span>
              )}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}

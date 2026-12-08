import { lazy, Suspense, useState } from 'react';
import { NavLink, Route, Routes, Navigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Upload,
  List,
  CheckSquare,
  SlidersHorizontal,
  Wallet,
  Menu,
  X,
  ShieldCheck,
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
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/upload', label: 'Upload', icon: Upload },
  { to: '/transactions', label: 'Transactions', icon: List },
  { to: '/review', label: 'Review Queue', icon: CheckSquare, showBadge: true },
  { to: '/rules', label: 'Rules', icon: SlidersHorizontal },
];

function RouteFallback() {
  return (
    <div className="space-y-6" aria-busy="true">
      <div className="h-8 w-48 rounded-lg bg-slate-200/70 animate-pulse" />
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="h-28 rounded-xl bg-white border border-[var(--border)] animate-pulse" />
        ))}
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="h-80 rounded-xl bg-white border border-[var(--border)] animate-pulse" />
        <div className="h-80 rounded-xl bg-white border border-[var(--border)] animate-pulse" />
      </div>
    </div>
  );
}

function SidebarContent({ reviewCount, onNavigate }) {
  return (
    <>
      <div className="flex items-center justify-between px-2 mb-7">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-[var(--brand)] text-white flex items-center justify-center shadow-sm">
            <Wallet size={20} />
          </div>
          <div>
            <div className="font-semibold text-[16px] leading-tight tracking-tight">SmartSpend</div>
            <div className="text-xs text-[var(--muted)]">Statement analyzer</div>
          </div>
        </div>
        {onNavigate && (
          <button
            type="button"
            onClick={onNavigate}
            className="lg:hidden p-1.5 rounded-lg text-[var(--muted)] hover:bg-[var(--surface-2)]"
            aria-label="Close navigation"
          >
            <X size={18} />
          </button>
        )}
      </div>

      <nav className="space-y-1 flex-1">
        {nav.map(({ to, label, icon: Icon, showBadge }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            onClick={onNavigate}
            onMouseEnter={() => prefetchRoute(to)}
            onFocus={() => prefetchRoute(to)}
            className={({ isActive }) =>
              `flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors ${
                isActive
                  ? 'bg-[var(--brand-soft)] text-[var(--brand)] font-medium border border-[var(--brand-2)]'
                  : 'text-[var(--muted)] hover:bg-[var(--surface-2)] hover:text-[var(--text)] border border-transparent'
              }`
            }
          >
            <span className="flex items-center gap-3">
              <Icon size={18} />
              {label}
            </span>
            {showBadge && reviewCount > 0 && (
              <span className="px-2 py-0.5 text-[11px] font-semibold rounded-full bg-amber-100 text-amber-800 tabular-nums">
                {reviewCount}
              </span>
            )}
          </NavLink>
        ))}
      </nav>

      <div className="mt-6 rounded-xl bg-[var(--surface-2)]/70 border border-[var(--border)] p-3.5 text-xs text-[var(--muted)]">
        <div className="flex items-center gap-1.5 font-medium text-[var(--text)] mb-1">
          <ShieldCheck size={14} className="text-[var(--brand)]" />
          Audit-first ledger
        </div>
        <p className="leading-relaxed">
          Totals count approved, non-excluded transactions only. Transfers and CC bill payments are preserved but excluded from spend.
        </p>
      </div>
    </>
  );
}

export default function App() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { data: reviewData } = useGetReviewQuery();
  const reviewCount =
    (reviewData?.pendingTransactions?.length || 0) +
    (reviewData?.suggestedMatches?.length || 0);

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      {/* Mobile top bar */}
      <header className="lg:hidden sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-[var(--border)] px-4 h-14 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="h-8 w-8 rounded-lg bg-[var(--brand)] text-white flex items-center justify-center">
            <Wallet size={16} />
          </div>
          <span className="font-semibold text-[15px]">SmartSpend</span>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          className="p-2 rounded-lg border border-[var(--border)] text-[var(--text)] hover:bg-[var(--surface-2)]"
          aria-label="Open navigation"
        >
          <Menu size={18} />
        </button>
      </header>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="fixed inset-0 bg-slate-900/35" onClick={() => setMobileOpen(false)} />
          <aside className="relative w-72 max-w-[85vw] bg-white h-full p-4 flex flex-col shadow-xl border-r border-[var(--border)]">
            <SidebarContent reviewCount={reviewCount} onNavigate={() => setMobileOpen(false)} />
          </aside>
        </div>
      )}

      <div className="flex min-h-screen">
        {/* Desktop sticky sidebar */}
        <aside className="hidden lg:flex w-64 shrink-0 border-r border-[var(--border)] bg-white px-4 py-5 flex-col sticky top-0 h-screen">
          <SidebarContent reviewCount={reviewCount} />
        </aside>

        <main className="flex-1 min-w-0">
          <div className="max-w-[1440px] mx-auto px-4 py-5 sm:px-6 md:p-8">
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
          </div>
        </main>
      </div>
    </div>
  );
}

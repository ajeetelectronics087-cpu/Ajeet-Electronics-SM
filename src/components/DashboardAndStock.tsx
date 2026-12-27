import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Boxes,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Package,
  PackageX,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import {
  BLUEPRINT_LIMITS,
  BRANCHES,
  BranchFilter,
  BranchId,
  BranchStats,
  CATEGORIES,
  PageId,
  PageSizeOption,
  PaymentStatus,
  Product,
  ProductCategory,
  StockHistoryEntry,
  Vendor,
  clampStr,
  getBranchLabel,
  getBranchShortLabel,
  todayISO,
} from '../types/inventory';
import { formatFirestoreWriteError } from '../firebase';
import {
  DashboardPeriodTotals,
  MonthlySalesPurchasePoint,
  ProductRowMeta,
  fetchAlertProductsPage,
  fetchDashboardPeriodTotals,
  fetchHistoryPage,
  fetchMonthlySalesVsPurchaseSeries,
  fetchProductRowMetaMap,
  fetchProductsPage,
  getCategoryTotalsSummary,
  normalizeStatsForToday,
  searchBranchVendors,
  searchDashboardInstant,
} from '../services/firestoreQueries';
import { PaginationControls } from './PaginationControls';

function useDebouncedValue<T>(value: T, delayMs = 300): T {
  const [debounced, setDebounced] = useState<T>(value);
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(t);
  }, [value, delayMs]);
  return debounced;
}

function statusBadge(qty: number) {
  if (qty === 0) {
    return (
      <span className="inline-block whitespace-nowrap rounded-md border border-[#fecaca] bg-[#fef2f2] px-2 py-0.5 text-[11px] font-bold text-[#b91c1c]">
        Out of stock
      </span>
    );
  }
  if (qty <= 5) {
    return (
      <span className="inline-block whitespace-nowrap rounded-md border border-[#fde68a] bg-[#fffbeb] px-2 py-0.5 text-[11px] font-bold text-[#b45309]">
        Low stock
      </span>
    );
  }
  return (
    <span className="inline-block whitespace-nowrap rounded-md border border-[#bbf7d0] bg-[#f0fdf4] px-2 py-0.5 text-[11px] font-bold text-[#15803d]">
      In stock
    </span>
  );
}

function formatSpecWithUnit(p: Product): string {
  const s = (p.spec || '').trim();
  if (!s) return '—';
  if (p.category === 'Solar Panel') return s.toLowerCase().includes('w') ? s : `${s} W`;
  if (p.category === 'Inverter') return s.toLowerCase().includes('kw') ? s : `${s} kW`;
  if (p.category === 'Battery') return s.toLowerCase().includes('ah') ? s : `${s} Ah`;
  return s;
}

function formatINR(val: number): string {
  return `₹ ${Math.round(val).toLocaleString('en-IN')}`;
}

function formatCompactAxis(val: number, isAmt: boolean): string {
  if (val <= 0) return '0';
  if (val >= 100000) return `${isAmt ? '₹' : ''}${(val / 100000).toFixed(1)}L`;
  if (val >= 1000) return `${isAmt ? '₹' : ''}${Math.round(val / 1000)}k`;
  return `${isAmt ? '₹' : ''}${Math.round(val)}`;
}

function formatShortDateDisplay(iso: string): string {
  if (!iso) return '';
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function CategoryIllustration({ cat }: { cat: ProductCategory }) {
  if (cat === 'Solar Panel') {
    return (
      <svg viewBox="0 0 64 52" className="h-11 w-12 shrink-0" aria-hidden="true">
        <defs>
          <linearGradient id="spGradErp" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#0f294d" />
            <stop offset="100%" stopColor="#2563eb" />
          </linearGradient>
        </defs>
        <polygon points="10,8 58,4 52,42 4,46" fill="#cbd5e1" />
        <polygon points="12,10 56,6 50,40 6,44" fill="url(#spGradErp)" />
        <line x1="23" y1="9" x2="17" y2="43" stroke="#93c5fd" strokeWidth="1.2" opacity="0.75" />
        <line x1="34" y1="8" x2="28" y2="42" stroke="#93c5fd" strokeWidth="1.2" opacity="0.75" />
        <line x1="45" y1="7" x2="39" y2="41" stroke="#93c5fd" strokeWidth="1.2" opacity="0.75" />
        <line x1="10" y1="21" x2="54" y2="17" stroke="#93c5fd" strokeWidth="1.2" opacity="0.75" />
        <line x1="8" y1="32" x2="52" y2="28" stroke="#93c5fd" strokeWidth="1.2" opacity="0.75" />
      </svg>
    );
  }
  if (cat === 'Battery') {
    return (
      <svg viewBox="0 0 64 52" className="h-11 w-12 shrink-0" aria-hidden="true">
        <rect x="14" y="6" width="8" height="6" rx="1.5" fill="#1d4ed8" />
        <rect x="42" y="6" width="8" height="6" rx="1.5" fill="#334155" />
        <rect x="8" y="11" width="48" height="36" rx="5" fill="#0f2444" />
        <rect x="8" y="11" width="48" height="8" rx="3" fill="#2563eb" />
        <rect x="14" y="23" width="36" height="17" rx="3" fill="#08152b" />
        <path d="M34 25 L27 33 H32 L30 39 L38 31 H33 Z" fill="#60a5fa" />
      </svg>
    );
  }
  if (cat === 'Inverter') {
    return (
      <svg viewBox="0 0 64 52" className="h-11 w-12 shrink-0" aria-hidden="true">
        <rect x="10" y="6" width="44" height="40" rx="5" fill="#f1f5f9" stroke="#94a3b8" strokeWidth="1.5" />
        <rect x="15" y="11" width="34" height="14" rx="2.5" fill="#0f2444" />
        <rect x="19" y="15" width="16" height="6" rx="1" fill="#38bdf8" />
        <circle cx="42" cy="18" r="2.2" fill="#22c55e" />
        <line x1="16" y1="31" x2="48" y2="31" stroke="#64748b" strokeWidth="2" strokeLinecap="round" />
        <line x1="16" y1="36" x2="48" y2="36" stroke="#64748b" strokeWidth="2" strokeLinecap="round" />
        <line x1="16" y1="41" x2="48" y2="41" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 64 52" className="h-11 w-12 shrink-0" aria-hidden="true">
      <rect x="8" y="12" width="48" height="32" rx="6" fill="#eff6ff" stroke="#3b82f6" strokeWidth="1.8" />
      <circle cx="24" cy="28" r="7" fill="#1e3a8a" opacity="0.92" />
      <rect x="35" y="21" width="14" height="5" rx="2" fill="#3b82f6" />
      <rect x="35" y="29" width="10" height="5" rx="2" fill="#93c5fd" />
    </svg>
  );
}

export type DashboardMetricPage =
  | 'total'
  | 'available'
  | 'low'
  | 'todaySales'
  | 'todayPurchase'
  | 'monthlySales'
  | 'monthlyPurchase'
  | 'customSales'
  | 'customPurchase'
  | 'pendingPayments';

type DateScopePreset = 'today' | 'month' | '30d' | 'all' | 'custom';

export const DashboardPage: React.FC<{
  branch: BranchId;
  branchStats: BranchStats;
  statsSyncing?: boolean;
  refreshTrigger?: number;
  pendingApprovalsCount?: number;
  branchFilter?: BranchFilter;
  companyName?: string;
  isAdmin?: boolean;
  onEditProduct?: (product: Product) => void;
  onRestockProduct?: (product: Product) => void;
  onRefresh?: () => Promise<void>;
  onNavigate: (page: PageId) => void;
  onOpenCategory: (category: ProductCategory) => void;
  onOpenMetricPage: (
    metric: DashboardMetricPage,
    range?: { customFrom?: string; customTo?: string }
  ) => void;
}> = ({
  branch,
  branchStats,
  statsSyncing = false,
  refreshTrigger = 0,
  pendingApprovalsCount = 0,
  branchFilter = 'all',
  companyName = 'Ajeet Electronics',
  isAdmin = false,
  onEditProduct,
  onRestockProduct,
  onNavigate,
  onOpenCategory,
  onOpenMetricPage,
}) => {
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 150);
  const [dateScope, setDateScope] = useState<DateScopePreset>('month');
  const [customFrom, setCustomFrom] = useState<string>(() => `${todayISO().slice(0, 7)}-01`);
  const [customTo, setCustomTo] = useState<string>(() => todayISO());
  const [refreshing, setRefreshing] = useState(false);

  // Instant indexed search state
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchProducts, setSearchProducts] = useState<Product[]>([]);
  const [searchHistory, setSearchHistory] = useState<StockHistoryEntry[]>([]);
  const [searchMetaMap, setSearchMetaMap] = useState<Map<string, ProductRowMeta>>(new Map());

  // Period totals for selected Date Filter
  const [periodTotals, setPeriodTotals] = useState<DashboardPeriodTotals | null>(null);
  const [periodLoading, setPeriodLoading] = useState(false);

  // 6-Month Sales vs Purchase chart state
  const [chartMode, setChartMode] = useState<'amount' | 'qty'>('amount');
  const [monthlySeries, setMonthlySeries] = useState<MonthlySalesPurchasePoint[]>([]);
  const [chartLoading, setChartLoading] = useState(true);
  const [hoveredMonthIdx, setHoveredMonthIdx] = useState<number | null>(null);

  // Stock Alerts (Out of Stock & Low Stock) paginated state
  const [alertTab, setAlertTab] = useState<'out' | 'low'>('out');
  const [alertPage, setAlertPage] = useState(1);
  const [alertRows, setAlertRows] = useState<Product[]>([]);
  const [alertTotal, setAlertTotal] = useState<number | null>(null);
  const [alertHasNext, setAlertHasNext] = useState(false);
  const [alertLoading, setAlertLoading] = useState(true);
  const alertCursorRef = useRef<Map<number, QueryDocumentSnapshot<DocumentData>>>(new Map());

  const today = todayISO();
  const monthPrefix = today.slice(0, 7);
  const monthStart = `${monthPrefix}-01`;

  const s = useMemo(() => normalizeStatsForToday(branchStats, branch, today), [branchStats, branch, today]);

  const lowOnlyCount = Math.max(0, s.lowStockCount - s.outOfStockCount);
  const totalAlertCount = s.outOfStockCount + lowOnlyCount;

  const thirtyDaysAgo = useMemo(() => {
    const d = new Date(`${today}T00:00:00`);
    d.setDate(d.getDate() - 29);
    return d.toISOString().slice(0, 10);
  }, [today]);

  const dateRangeLabel = useMemo(() => {
    if (dateScope === 'today') return formatShortDateDisplay(today);
    if (dateScope === 'month') return `${formatShortDateDisplay(monthStart)} - ${formatShortDateDisplay(today)}`;
    if (dateScope === '30d') return `${formatShortDateDisplay(thirtyDaysAgo)} - ${formatShortDateDisplay(today)}`;
    if (dateScope === 'custom') {
      const from = customFrom || today;
      const to = customTo || today;
      return from === to
        ? formatShortDateDisplay(from)
        : `${formatShortDateDisplay(from <= to ? from : to)} - ${formatShortDateDisplay(from <= to ? to : from)}`;
    }
    return 'All Time Records';
  }, [dateScope, monthStart, thirtyDaysAgo, today, customFrom, customTo]);

  const periodLabelPrefix = useMemo(() => {
    if (dateScope === 'today') return 'Today';
    if (dateScope === 'month') return 'Monthly';
    if (dateScope === '30d') return '30-Day';
    if (dateScope === 'custom') return 'Custom';
    return 'All-Time';
  }, [dateScope]);

  // Load real date-scoped period summary (O(1) from branchStats for today/month, server aggregate for 30d/all)
  useEffect(() => {
    if (dateScope === 'today') {
      setPeriodTotals({
        salesQty: s.todayOutQty,
        salesAmt: s.todayOutAmt,
        purchaseQty: s.todayInQty,
        purchaseAmt: s.todayInAmt,
      });
      setPeriodLoading(false);
      return;
    }
    if (dateScope === 'month') {
      setPeriodTotals({
        salesQty: s.monthOutQty,
        salesAmt: s.monthOutAmt,
        purchaseQty: s.monthInQty,
        purchaseAmt: s.monthInAmt,
      });
      setPeriodLoading(false);
      return;
    }

    let cancelled = false;
    setPeriodTotals(null);
    setPeriodLoading(true);
    void fetchDashboardPeriodTotals({
      branch,
      dateScope,
      customFrom,
      customTo,
      currentStats: s,
      refreshKey: refreshTrigger,
    })
      .then((res) => {
        if (!cancelled) setPeriodTotals(res);
      })
      .catch(() => {
        if (!cancelled) {
          // Never fall back to Monthly figures when a custom/30d/all query fails
          setPeriodTotals({
            salesQty: 0,
            salesAmt: 0,
            purchaseQty: 0,
            purchaseAmt: 0,
          });
        }
      })
      .finally(() => {
        if (!cancelled) setPeriodLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [branch, dateScope, customFrom, customTo, s, refreshTrigger]);

  // Load real 6-month Sales vs Purchase chart series
  useEffect(() => {
    let cancelled = false;
    setChartLoading(true);
    void fetchMonthlySalesVsPurchaseSeries({
      branch,
      currentStats: s,
      refreshKey: refreshTrigger,
      monthsCount: 6,
    })
      .then((series) => {
        if (!cancelled) setMonthlySeries(series);
      })
      .catch(() => {
        if (!cancelled) setMonthlySeries([]);
      })
      .finally(() => {
        if (!cancelled) setChartLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [branch, s, refreshTrigger]);

  // Reset Stock Alert pagination when branch / tab / data changes
  useEffect(() => {
    alertCursorRef.current.clear();
    setAlertPage(1);
    setAlertTotal(null);
  }, [branch, alertTab, refreshTrigger]);

  // Load paginated Stock Alerts (5 items per page)
  useEffect(() => {
    let cancelled = false;
    setAlertLoading(true);
    void fetchAlertProductsPage({
      branch,
      alertType: alertTab,
      page: alertPage,
      pageSize: 5,
      cursorMap: alertCursorRef.current,
    })
      .then((res) => {
        if (cancelled) return;
        setAlertRows(res.items);
        setAlertTotal(res.totalCount);
        setAlertHasNext(res.hasNextPage);
      })
      .catch(() => {
        if (!cancelled) {
          setAlertRows([]);
          setAlertHasNext(false);
        }
      })
      .finally(() => {
        if (!cancelled) setAlertLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [branch, alertTab, alertPage, refreshTrigger]);

  // Fast cached instant Dashboard search (serial numbers, kW, watt, invoice/challan, party, model)
  useEffect(() => {
    const clean = debouncedSearch.trim();
    if (!clean) {
      setSearchProducts([]);
      setSearchHistory([]);
      setSearchMetaMap(new Map());
      setSearchLoading(false);
      return;
    }

    let cancelled = false;
    setSearchLoading(true);
    void searchDashboardInstant({
      branch,
      query: clean,
      refreshKey: refreshTrigger,
      maxProducts: 15,
      maxHistory: 15,
    })
      .then(async ({ products, history }) => {
        if (cancelled) return;
        setSearchProducts(products);
        setSearchHistory(history);
        const meta = await fetchProductRowMetaMap(products.slice(0, 10));
        if (!cancelled) {
          setSearchMetaMap(meta);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSearchProducts([]);
          setSearchHistory([]);
        }
      })
      .finally(() => {
        if (!cancelled) setSearchLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [branch, debouncedSearch, refreshTrigger]);

  const categoryCards: {
    cat: ProductCategory;
    barColor: string;
    label: string;
    qty: number;
    skus: number;
    tIn: number;
    tOut: number;
  }[] = [
    {
      cat: 'Solar Panel',
      barColor: '#1d4ed8',
      label: 'Solar Panel Stock',
      qty: s.solarPanelQty,
      skus: s.solarPanelSkus,
      tIn: s.solarPanelTodayIn,
      tOut: s.solarPanelTodayOut,
    },
    {
      cat: 'Battery',
      barColor: '#0f2444',
      label: 'Battery Stock',
      qty: s.batteryQty,
      skus: s.batterySkus,
      tIn: s.batteryTodayIn,
      tOut: s.batteryTodayOut,
    },
    {
      cat: 'Inverter',
      barColor: '#0284c7',
      label: 'Inverter Stock',
      qty: s.inverterQty,
      skus: s.inverterSkus,
      tIn: s.inverterTodayIn,
      tOut: s.inverterTodayOut,
    },
    {
      cat: 'Other Item',
      barColor: '#3b82f6',
      label: 'Other Items Stock',
      qty: s.otherItemQty,
      skus: s.otherItemSkus,
      tIn: s.otherItemTodayIn,
      tOut: s.otherItemTodayOut,
    },
  ];

  const handleRefresh = () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      sessionStorage.setItem('ae_manual_reload', '1');
    } catch {
      // Ignore storage access errors
    }
    window.location.reload();
  };

  // Chart calculations (Monthly Sales vs Purchase)
  const effectiveChartMode: 'amount' | 'qty' = useMemo(() => {
    if (chartMode === 'amount') {
      const hasAnyAmt = monthlySeries.some((m) => m.salesAmt > 0 || m.purchaseAmt > 0);
      return hasAnyAmt ? 'amount' : 'qty';
    }
    return 'qty';
  }, [chartMode, monthlySeries]);

  const chartMaxVal = useMemo(() => {
    const max = monthlySeries.reduce((acc, pt) => {
      const sv = effectiveChartMode === 'amount' ? pt.salesAmt : pt.salesQty;
      const pv = effectiveChartMode === 'amount' ? pt.purchaseAmt : pt.purchaseQty;
      return Math.max(acc, sv, pv);
    }, 0);
    return max > 0 ? max : 10;
  }, [monthlySeries, effectiveChartMode]);

  const sixMonthSummary = useMemo(
    () =>
      monthlySeries.reduce(
        (acc, pt) => ({
          salesAmt: acc.salesAmt + pt.salesAmt,
          purchaseAmt: acc.purchaseAmt + pt.purchaseAmt,
          salesQty: acc.salesQty + pt.salesQty,
          purchaseQty: acc.purchaseQty + pt.purchaseQty,
        }),
        { salesAmt: 0, purchaseAmt: 0, salesQty: 0, purchaseQty: 0 }
      ),
    [monthlySeries]
  );

  const isCustomScope = dateScope === 'custom';
  const activeSalesVal = periodTotals ? periodTotals.salesAmt : 0;
  const activeSalesQty = periodTotals ? periodTotals.salesQty : 0;
  const activePurchaseVal = periodTotals ? periodTotals.purchaseAmt : 0;
  const activePurchaseQty = periodTotals ? periodTotals.purchaseQty : 0;

  const alertTotalPages =
    alertTotal !== null ? Math.max(1, Math.ceil(alertTotal / 5)) : Math.max(alertPage + (alertHasNext ? 1 : 0), 1);

  const q = debouncedSearch.trim();
  const activeHoverPoint =
    hoveredMonthIdx !== null && monthlySeries[hoveredMonthIdx]
      ? monthlySeries[hoveredMonthIdx]
      : monthlySeries[monthlySeries.length - 1] || null;

  return (
    <div className="space-y-5">
      {pendingApprovalsCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-amber-950 shadow-2xs">
          <div className="flex items-center gap-2.5 text-sm font-semibold">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
            <span>
              <strong>{pendingApprovalsCount}</strong> new signup request
              {pendingApprovalsCount > 1 ? 's' : ''} awaiting Admin approval.
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('approvals')}
            className="whitespace-nowrap rounded-lg bg-[#0f2444] px-3.5 py-2 text-xs font-bold text-white shadow-2xs transition hover:bg-[#1a3866]"
          >
            Review Approvals →
          </button>
        </div>
      )}

      {/* Top ERP Control Toolbar: Search + Date Filter + Primary Actions */}
      <div className="rounded-xl border border-slate-200/90 bg-white p-3 shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:p-3.5">
        <div className="flex flex-col gap-2.5 sm:gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1 max-w-2xl">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search serial no, kW, invoice/challan, model, party..."
              className="w-full rounded-lg border border-slate-200 bg-[#f8fafc] py-2.5 pl-10 pr-9 text-[15px] text-slate-900 placeholder:text-slate-400 focus:border-[#2563eb] focus:bg-white focus:outline-none sm:text-sm"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}

            {/* Instant Search Dropdown directly beneath search box */}
            {q.length > 0 && (
              <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-40 max-h-[68vh] overflow-y-auto rounded-xl border border-[#2563eb]/35 bg-white p-3 shadow-[0_18px_42px_rgba(15,36,68,0.18)] space-y-3">
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                  <div className="min-w-0">
                    <div className="truncate text-xs font-extrabold text-[#0f2444]">
                      Results for &ldquo;{q}&rdquo;
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {searchLoading
                        ? 'Searching products, serials & bills…'
                        : `${searchProducts.length} product${searchProducts.length === 1 ? '' : 's'} · ${searchHistory.length} transaction${searchHistory.length === 1 ? '' : 's'}`}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="shrink-0 rounded-md bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-200"
                  >
                    Clear ✕
                  </button>
                </div>

                {searchLoading ? (
                  <div className="py-5 text-center text-xs font-medium text-slate-500">
                    Searching…
                  </div>
                ) : searchProducts.length === 0 && searchHistory.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 px-3 py-5 text-center text-xs text-slate-500">
                    No match found for &ldquo;{q}&rdquo;.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {searchProducts.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#1d4ed8]">
                          Products &amp; Serials ({searchProducts.length})
                        </div>
                        {searchProducts.map((p) => {
                          const meta = searchMetaMap.get(p.id);
                          const qty = Number(p.qty) || 0;
                          const matchedSerial = (p.serials || []).find((sn) =>
                            sn.toLowerCase().replace(/[^a-z0-9]/g, '').includes(q.toLowerCase().replace(/[^a-z0-9]/g, ''))
                          );
                          return (
                            <div
                              key={p.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 transition hover:border-[#93c5fd] hover:bg-[#eff6ff]/60"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="truncate text-xs font-extrabold text-slate-900">
                                  {`${p.brand || ''} ${p.model || ''}`.trim() || '—'} ·{' '}
                                  <span className="font-semibold text-[#1d4ed8]">
                                    {formatSpecWithUnit(p)}
                                  </span>
                                </div>
                                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                                  <span>{p.category}</span>
                                  {matchedSerial && (
                                    <span className="rounded bg-blue-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-blue-900">
                                      SN: {matchedSerial}
                                    </span>
                                  )}
                                  {meta?.lastVendor && <span>Supplier: {meta.lastVendor}</span>}
                                </div>
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5">
                                <span className="text-xs font-extrabold tabular-nums text-slate-900">
                                  Qty {qty}
                                </span>
                                {statusBadge(qty)}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSearch('');
                                    onOpenCategory(p.category);
                                  }}
                                  className="rounded-md bg-[#eff6ff] px-2 py-1 text-[11px] font-bold text-[#1d4ed8] hover:bg-[#dbeafe]"
                                >
                                  Open
                                </button>
                                {isAdmin && onEditProduct && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSearch('');
                                      onEditProduct(p);
                                    }}
                                    className="rounded-md bg-[#0f2444] px-2 py-1 text-[11px] font-bold text-white hover:bg-[#1a3866]"
                                  >
                                    Edit
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {searchHistory.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-600">
                          Invoices, Challans &amp; Transactions ({searchHistory.length})
                        </div>
                        {searchHistory.map((x) => {
                          const amt = Number(x.amount) || 0;
                          return (
                            <button
                              key={x.id}
                              type="button"
                              onClick={() => {
                                setSearch('');
                                onNavigate('history');
                              }}
                              className="flex w-full items-start justify-between gap-2 rounded-lg border border-slate-100 bg-white px-3 py-2 text-left transition hover:border-[#93c5fd] hover:bg-[#eff6ff]/50"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                                  <span
                                    className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold ${
                                      x.type === 'IN'
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : 'bg-blue-100 text-blue-800'
                                    }`}
                                  >
                                    {x.type === 'IN' ? 'IN' : 'OUT'}
                                  </span>
                                  <span className="truncate font-bold text-slate-900">
                                    {x.product}
                                  </span>
                                  <span className="text-[11px] text-slate-500">· {x.date}</span>
                                </div>
                                <div className="mt-0.5 truncate text-[11px] text-slate-600">
                                  {x.party ? `${x.party} · ` : ''}
                                  {x.details || '—'}
                                </div>
                              </div>
                              <div className="shrink-0 text-right">
                                <div className="text-xs font-extrabold tabular-nums text-slate-900">
                                  {amt > 0 ? formatINR(amt) : `Qty ${Number(x.qty) || 0}`}
                                </div>
                                {amt > 0 && (
                                  <div className="text-[10.5px] text-slate-500">
                                    Qty {Number(x.qty) || 0}
                                  </div>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            {/* Row 1 on mobile: Date selector + Refresh side-by-side */}
            <div className="grid grid-cols-[1fr_auto] gap-2 sm:flex sm:items-center">
              <div className="inline-flex h-10 min-w-0 items-center gap-2 rounded-lg border border-slate-200 bg-[#f8fafc] px-3">
                <Calendar className="h-3.5 w-3.5 shrink-0 text-[#1e3a8a]" />
                <span className="hidden xl:inline whitespace-nowrap text-xs font-medium text-slate-500">
                  {dateRangeLabel}
                </span>
                <select
                  aria-label="Dashboard date range"
                  value={dateScope}
                  onChange={(e) => setDateScope(e.target.value as DateScopePreset)}
                  className="w-full cursor-pointer bg-transparent text-xs font-bold text-[#0f2444] focus:outline-none sm:w-auto"
                >
                  <option value="today">Today</option>
                  <option value="month">This Month</option>
                  <option value="30d">Last 30 Days</option>
                  <option value="all">All Time</option>
                  <option value="custom">Custom Date</option>
                </select>
              </div>

              <button
                type="button"
                onClick={handleRefresh}
                disabled={refreshing}
                className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:border-slate-300 hover:bg-slate-50 disabled:opacity-70 sm:px-3.5 sm:text-sm"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                <span>{refreshing ? 'Syncing…' : 'Refresh'}</span>
              </button>
            </div>

            {dateScope === 'custom' && (
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/70 px-2.5 py-1.5 sm:flex sm:flex-wrap">
                <input
                  type="date"
                  aria-label="From date"
                  value={customFrom}
                  max={today}
                  onChange={(e) => {
                    const nextFrom = e.target.value;
                    if (!nextFrom) return;
                    setCustomFrom(nextFrom);
                    if (customTo && nextFrom > customTo) {
                      setCustomTo(nextFrom);
                    }
                  }}
                  className="w-full min-w-0 rounded border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-[#0f2444] focus:border-[#347ee8] focus:outline-none sm:w-auto"
                />
                <span className="text-center text-[11px] font-bold text-slate-500">to</span>
                <input
                  type="date"
                  aria-label="To date"
                  value={customTo}
                  max={today}
                  onChange={(e) => {
                    const nextTo = e.target.value;
                    if (!nextTo) return;
                    setCustomTo(nextTo);
                    if (customFrom && nextTo < customFrom) {
                      setCustomFrom(nextTo);
                    }
                  }}
                  className="w-full min-w-0 rounded border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-[#0f2444] focus:border-[#347ee8] focus:outline-none sm:w-auto"
                />
              </div>
            )}

            {/* Row 2 on mobile: Equal 2-column primary action buttons */}
            <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
              <button
                type="button"
                onClick={() => onNavigate('outward')}
                className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[#16a34a] px-3 text-xs font-bold text-white shadow-2xs hover:bg-[#15803d] sm:px-4 sm:text-sm"
              >
                <ArrowUpRight className="h-4 w-4 shrink-0" />
                <span className="sm:hidden">New Sale</span>
                <span className="hidden sm:inline">+ New Sale (Outward)</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('inward')}
                className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0f2444] px-3 text-xs font-bold text-white shadow-2xs hover:bg-[#1a3866] sm:px-4 sm:text-sm"
              >
                <Plus className="h-4 w-4 shrink-0" />
                <span className="sm:hidden">Add Stock</span>
                <span className="hidden sm:inline">+ Add Stock</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Executive ERP Overview Header Banner */}
      <div className="relative overflow-hidden rounded-xl border border-[#1e3a8a]/25 bg-gradient-to-r from-[#0b1f3b] via-[#102a50] to-[#163a6c] px-4 py-3.5 text-white shadow-[0_6px_20px_rgba(15,36,68,0.14)] sm:px-5 sm:py-4">
        <svg
          viewBox="0 0 420 120"
          className="pointer-events-none absolute right-0 top-0 h-full w-[340px] opacity-20"
          preserveAspectRatio="xMaxYMid slice"
          aria-hidden="true"
        >
          <polygon points="150,120 265,24 420,24 420,120" fill="#3b82f6" opacity="0.45" />
          <line x1="210" y1="74" x2="420" y2="74" stroke="#93c5fd" strokeWidth="1" />
          <line x1="245" y1="50" x2="420" y2="50" stroke="#93c5fd" strokeWidth="1" />
          <line x1="180" y1="98" x2="420" y2="98" stroke="#93c5fd" strokeWidth="1" />
          <line x1="295" y1="24" x2="235" y2="120" stroke="#93c5fd" strokeWidth="1" />
          <line x1="355" y1="24" x2="310" y2="120" stroke="#93c5fd" strokeWidth="1" />
        </svg>

        <div className="relative z-10 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-blue-200/90 sm:gap-2 sm:text-xs">
              <span>Inventory &amp; Dispatch Operations</span>
              {statsSyncing && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-sky-300">Syncing branch totals…</span>
                </>
              )}
            </div>
            <h2 className="ae-display-font m-0 mt-1 text-lg font-bold tracking-tight text-white sm:text-2xl">
              Welcome back, {companyName}
            </h2>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs sm:flex sm:flex-wrap sm:items-center sm:gap-3 sm:text-sm">
            <div className="rounded-lg border border-white/15 bg-white/10 px-3 py-2 backdrop-blur-xs sm:px-3.5">
              <div className="text-[10.5px] font-medium text-blue-200 sm:text-[11px]">Active Period</div>
              <div className="mt-0.5 truncate font-bold text-white tabular-nums">{dateRangeLabel}</div>
            </div>
            <button
              type="button"
              onClick={() => onOpenMetricPage('low')}
              className="rounded-lg border border-white/15 bg-white/10 px-3 py-2 text-left transition hover:bg-white/15 sm:px-3.5"
            >
              <div className="text-[10.5px] font-medium text-blue-200 sm:text-[11px]">Stock Alerts</div>
              <div className="mt-0.5 truncate font-bold text-white tabular-nums">
                {s.outOfStockCount} Out · {lowOnlyCount} Low
              </div>
            </button>
          </div>
        </div>
      </div>

      {/* Primary KPI Grid (when Custom Date is active, show strictly Custom Date Sales & Purchase alongside stock snapshot) */}
      <div
        className={`grid grid-cols-2 items-stretch gap-2.5 sm:gap-3.5 ${
          isCustomScope ? 'lg:grid-cols-4' : 'lg:grid-cols-3 xl:grid-cols-6'
        }`}
      >
        {/* 1. Total Products */}
        <button
          type="button"
          onClick={() => onOpenMetricPage('total')}
          className="group flex h-full flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-3 text-left shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-all duration-150 hover:-translate-y-0.5 hover:border-[#3b82f6] hover:shadow-[0_6px_16px_rgba(37,99,235,0.09)] sm:p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#eff6ff] text-[#1d4ed8]">
              <Package className="h-4.5 w-4.5" />
            </div>
            <span className="text-[11px] font-semibold text-slate-400 group-hover:text-[#1d4ed8]">
              SKUs →
            </span>
          </div>
          <div className="mt-3">
            <div className="text-xs font-semibold text-slate-500">Total Products</div>
            <div className="mt-1 text-2xl font-bold tracking-tight tabular-nums text-[#0f2444]">
              {s.totalProducts.toLocaleString('en-IN')}
            </div>
            <div className="mt-1 text-[11px] font-medium text-slate-500">
              {totalAlertCount > 0 ? `${totalAlertCount} need restock` : 'Catalog healthy'}
            </div>
          </div>
        </button>

        {/* 2. Total Stock Quantity */}
        <button
          type="button"
          onClick={() => onOpenMetricPage('available')}
          className="group flex h-full flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-3 text-left shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-all duration-150 hover:-translate-y-0.5 hover:border-[#3b82f6] hover:shadow-[0_6px_16px_rgba(37,99,235,0.09)] sm:p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#eff6ff] text-[#0f2444]">
              <Boxes className="h-4.5 w-4.5" />
            </div>
            <span className="text-[11px] font-semibold text-slate-400 group-hover:text-[#1d4ed8]">
              Units →
            </span>
          </div>
          <div className="mt-3">
            <div className="text-xs font-semibold text-slate-500">Total Stock Quantity</div>
            <div className="mt-1 text-2xl font-bold tracking-tight tabular-nums text-[#0f2444]">
              {s.totalUnits.toLocaleString('en-IN')}
            </div>
            <div className="mt-1 text-[11px] font-medium text-slate-500">
              Available across 4 categories
            </div>
          </div>
        </button>

        {/* 3. Today's Sales (hidden during Custom Date so only custom date numbers show) */}
        {!isCustomScope && (
          <button
            type="button"
            onClick={() => onOpenMetricPage('todaySales')}
            className="group flex h-full flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-3 text-left shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-all duration-150 hover:-translate-y-0.5 hover:border-[#3b82f6] hover:shadow-[0_6px_16px_rgba(37,99,235,0.09)] sm:p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#ecfdf5] text-[#15803d]">
                <ArrowUpRight className="h-4.5 w-4.5" />
              </div>
              <span className="text-[11px] font-semibold tabular-nums text-slate-500 group-hover:text-[#1d4ed8]">
                {s.todayOutQty.toLocaleString('en-IN')} Units
              </span>
            </div>
            <div className="mt-3">
              <div className="text-xs font-semibold text-slate-500">Today&apos;s Sales</div>
              <div className="mt-1 text-xl sm:text-2xl font-bold tracking-tight tabular-nums text-[#0f2444] truncate">
                {s.todayOutAmt > 0 ? formatINR(s.todayOutAmt) : `${s.todayOutQty.toLocaleString('en-IN')} Units`}
              </div>
              <div className="mt-1 text-[11px] font-medium text-[#1d4ed8]">View Sales →</div>
            </div>
          </button>
        )}

        {/* 4. Today's Purchase (hidden during Custom Date so only custom date numbers show) */}
        {!isCustomScope && (
          <button
            type="button"
            onClick={() => onOpenMetricPage('todayPurchase')}
            className="group flex h-full flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-3 text-left shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-all duration-150 hover:-translate-y-0.5 hover:border-[#3b82f6] hover:shadow-[0_6px_16px_rgba(37,99,235,0.09)] sm:p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#eff6ff] text-[#2563eb]">
                <ArrowDownLeft className="h-4.5 w-4.5" />
              </div>
              <span className="text-[11px] font-semibold tabular-nums text-slate-500 group-hover:text-[#1d4ed8]">
                {s.todayInQty.toLocaleString('en-IN')} Units
              </span>
            </div>
            <div className="mt-3">
              <div className="text-xs font-semibold text-slate-500">Today&apos;s Purchase</div>
              <div className="mt-1 text-xl sm:text-2xl font-bold tracking-tight tabular-nums text-[#0f2444] truncate">
                {s.todayInAmt > 0 ? formatINR(s.todayInAmt) : `${s.todayInQty.toLocaleString('en-IN')} Units`}
              </div>
              <div className="mt-1 text-[11px] font-medium text-[#1d4ed8]">View Purchase →</div>
            </div>
          </button>
        )}

        {/* 5. Period / Custom Sales */}
        <button
          type="button"
          onClick={() =>
            isCustomScope
              ? onOpenMetricPage('customSales', { customFrom, customTo })
              : onOpenMetricPage('monthlySales')
          }
          className={`group flex h-full flex-col justify-between rounded-xl border bg-white p-3 text-left shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-all duration-150 hover:-translate-y-0.5 hover:border-[#3b82f6] hover:shadow-[0_6px_16px_rgba(37,99,235,0.09)] sm:p-4 ${
            isCustomScope ? 'border-blue-300 ring-1 ring-blue-100' : 'border-slate-200/90'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#0f2444] text-white">
              <TrendingUp className="h-4.5 w-4.5" />
            </div>
            <span className="text-[11px] font-semibold tabular-nums text-slate-500 group-hover:text-[#1d4ed8]">
              {periodLoading ? '…' : `${activeSalesQty.toLocaleString('en-IN')} Units`}
            </span>
          </div>
          <div className="mt-3">
            <div className="text-xs font-semibold text-slate-500">{periodLabelPrefix} Sales</div>
            <div className="mt-1 text-xl sm:text-2xl font-bold tracking-tight tabular-nums text-[#0f2444] truncate">
              {periodLoading
                ? 'Loading…'
                : activeSalesVal > 0
                  ? formatINR(activeSalesVal)
                  : `${activeSalesQty.toLocaleString('en-IN')} Units`}
            </div>
            <div className="mt-1 text-[11px] font-medium text-[#1d4ed8]">
              {isCustomScope ? `${dateRangeLabel} →` : 'Sales Ledger →'}
            </div>
          </div>
        </button>

        {/* 6. Period / Custom Purchase */}
        <button
          type="button"
          onClick={() =>
            isCustomScope
              ? onOpenMetricPage('customPurchase', { customFrom, customTo })
              : onOpenMetricPage('monthlyPurchase')
          }
          className={`group flex h-full flex-col justify-between rounded-xl border bg-white p-3 text-left shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-all duration-150 hover:-translate-y-0.5 hover:border-[#3b82f6] hover:shadow-[0_6px_16px_rgba(37,99,235,0.09)] sm:p-4 ${
            isCustomScope ? 'border-blue-300 ring-1 ring-blue-100' : 'border-slate-200/90'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#dbeafe] text-[#1e3a8a]">
              <ShoppingBag className="h-4.5 w-4.5" />
            </div>
            <span className="text-[11px] font-semibold tabular-nums text-slate-500 group-hover:text-[#1d4ed8]">
              {periodLoading ? '…' : `${activePurchaseQty.toLocaleString('en-IN')} Units`}
            </span>
          </div>
          <div className="mt-3">
            <div className="text-xs font-semibold text-slate-500">{periodLabelPrefix} Purchase</div>
            <div className="mt-1 text-xl sm:text-2xl font-bold tracking-tight tabular-nums text-[#0f2444] truncate">
              {periodLoading
                ? 'Loading…'
                : activePurchaseVal > 0
                  ? formatINR(activePurchaseVal)
                  : `${activePurchaseQty.toLocaleString('en-IN')} Units`}
            </div>
            <div className="mt-1 text-[11px] font-medium text-[#1d4ed8]">
              {isCustomScope ? `${dateRangeLabel} →` : 'Purchase Ledger →'}
            </div>
          </div>
        </button>
      </div>

      {/* Category Stock Cards (Solar Panel, Battery, Inverter, Other Items) + Pending Payments */}
      <div className="grid grid-cols-2 items-stretch gap-2.5 sm:gap-3.5 lg:grid-cols-5">
        {categoryCards.map(({ cat, barColor, label, qty, skus, tIn, tOut }) => {
          const sharePct = s.totalUnits > 0 ? Math.round((qty / s.totalUnits) * 100) : 0;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => onOpenCategory(cat)}
              className="group flex h-full flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-3 text-left shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-all duration-150 hover:-translate-y-0.5 hover:border-[#3b82f6] hover:shadow-[0_6px_16px_rgba(37,99,235,0.09)] sm:p-4"
            >
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
                  <CategoryIllustration cat={cat} />
                  <div className="min-w-0">
                    <div className="truncate text-[11px] font-semibold text-slate-500 sm:text-xs">
                      {label}
                    </div>
                    <div className="mt-0.5 text-xl font-bold tracking-tight tabular-nums text-[#0f2444] sm:text-2xl">
                      {qty.toLocaleString('en-IN')}
                    </div>
                  </div>
                </div>
                <span className="hidden text-[11px] font-semibold tabular-nums text-slate-400 sm:inline">
                  {skus} SKUs
                </span>
              </div>

              <div className="mt-2.5 space-y-1.5 sm:mt-3">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${Math.max(sharePct, qty > 0 ? 6 : 0)}%`,
                      backgroundColor: barColor,
                    }}
                  />
                </div>
                <div className="flex items-center justify-between text-[10.5px] font-semibold tabular-nums sm:text-[11px]">
                  <span className="truncate text-slate-600">
                    <span className="text-[#15803d]">+{tIn}</span>
                    <span className="mx-1 text-slate-300">/</span>
                    <span className="text-[#b91c1c]">-{tOut}</span>
                  </span>
                  <span className="shrink-0 text-[#1d4ed8] group-hover:underline">
                    {sharePct}% →
                  </span>
                </div>
              </div>
            </button>
          );
        })}

        {/* 5th Card: Pending Payments (full-width span on 2-col mobile to stay balanced) */}
        <button
          type="button"
          onClick={() => onOpenMetricPage('pendingPayments')}
          className="col-span-2 group flex h-full flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-3.5 text-left shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-all duration-150 hover:-translate-y-0.5 hover:border-[#f59e0b] hover:shadow-[0_6px_16px_rgba(217,119,6,0.1)] sm:col-span-1 sm:p-4"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 items-center gap-3">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-[#fde68a] bg-[#fffbeb] text-[#d97706] sm:h-11 sm:w-11">
                <Wallet className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-slate-500">Pending Payments</div>
                <div className="mt-0.5 truncate text-xl font-bold tracking-tight tabular-nums text-[#0f2444] sm:text-2xl">
                  {formatINR(s.pendingAmount)}
                </div>
              </div>
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2 text-[11px] font-semibold">
            <span className="text-amber-700 tabular-nums">
              {s.pendingCount} unpaid bill{s.pendingCount === 1 ? '' : 's'}
            </span>
            <span className="text-[#1d4ed8] group-hover:underline">Settle →</span>
          </div>
        </button>
      </div>

      {/* Analytics Row: Monthly Sales vs Purchase Chart + Low/Out of Stock Alert Center */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12 items-stretch">
        {/* Monthly Sales vs Purchase Chart */}
        <div className="xl:col-span-7 flex flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:p-5">
          <div>
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
              <div>
                <h3 className="m-0 text-base font-bold text-[#0f2444]">
                  Monthly Sales vs Purchase
                </h3>
                <p className="m-0 mt-0.5 text-xs text-slate-500">
                  Last 6 months outward sales &amp; inward purchases · {getBranchShortLabel(branch)}
                </p>
              </div>

              <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setChartMode('amount')}
                  className={`rounded-md px-2.5 py-1 whitespace-nowrap transition ${
                    effectiveChartMode === 'amount'
                      ? 'bg-white text-[#0f2444] shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Amount (₹)
                </button>
                <button
                  type="button"
                  onClick={() => setChartMode('qty')}
                  className={`rounded-md px-2.5 py-1 whitespace-nowrap transition ${
                    effectiveChartMode === 'qty'
                      ? 'bg-white text-[#0f2444] shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Units (Qty)
                </button>
              </div>
            </div>

            {/* Legend & Interactive Hover Readout */}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-4 font-semibold">
                <span className="inline-flex items-center gap-1.5 text-[#0f2444]">
                  <span className="h-2.5 w-2.5 rounded-xs bg-[#0f2444]" />
                  Sales (Outward)
                </span>
                <span className="inline-flex items-center gap-1.5 text-[#2563eb]">
                  <span className="h-2.5 w-2.5 rounded-xs bg-[#3b82f6]" />
                  Purchase (Inward)
                </span>
              </div>

              {activeHoverPoint && (
                <div className="text-xs font-semibold tabular-nums text-slate-600">
                  <span className="font-bold text-[#0f2444]">{activeHoverPoint.label}:</span>{' '}
                  Sales{' '}
                  <strong className="text-[#0f2444]">
                    {effectiveChartMode === 'amount'
                      ? formatINR(activeHoverPoint.salesAmt)
                      : `${activeHoverPoint.salesQty}u`}
                  </strong>{' '}
                  · Purchase{' '}
                  <strong className="text-[#1d4ed8]">
                    {effectiveChartMode === 'amount'
                      ? formatINR(activeHoverPoint.purchaseAmt)
                      : `${activeHoverPoint.purchaseQty}u`}
                  </strong>
                </div>
              )}
            </div>

            {/* Chart Viewport */}
            <div className="mt-3 w-full overflow-x-auto">
              {chartLoading ? (
                <div className="grid h-56 place-items-center rounded-lg border border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-500">
                  Loading 6-month sales &amp; purchase summary…
                </div>
              ) : monthlySeries.length === 0 ? (
                <div className="grid h-56 place-items-center rounded-lg border border-dashed border-slate-200 bg-slate-50/50 text-xs text-slate-500">
                  No monthly transaction summary available yet.
                </div>
              ) : (
                <svg
                  viewBox="0 0 640 225"
                  className="h-56 w-full min-w-[440px] select-none"
                  role="img"
                  aria-label="Monthly Sales vs Purchase grouped bar chart"
                >
                  {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                    const y = 18 + 165 * (1 - t);
                    const tickVal = chartMaxVal * t;
                    return (
                      <g key={t}>
                        <line
                          x1="56"
                          y1={y}
                          x2="622"
                          y2={y}
                          stroke={t === 0 ? '#cbd5e1' : '#f1f5f9'}
                          strokeWidth="1"
                        />
                        <text
                          x="48"
                          y={y + 3.5}
                          textAnchor="end"
                          fontSize="10"
                          fontWeight="600"
                          fill="#64748b"
                          className="tabular-nums"
                        >
                          {formatCompactAxis(tickVal, effectiveChartMode === 'amount')}
                        </text>
                      </g>
                    );
                  })}

                  {monthlySeries.map((pt, idx) => {
                    const slotW = (622 - 56) / monthlySeries.length;
                    const groupCenter = 56 + slotW * idx + slotW / 2;
                    const barW = Math.min(24, Math.max(14, slotW * 0.24));
                    const salesVal = effectiveChartMode === 'amount' ? pt.salesAmt : pt.salesQty;
                    const purchVal =
                      effectiveChartMode === 'amount' ? pt.purchaseAmt : pt.purchaseQty;
                    const salesH = salesVal > 0 ? Math.max(4, (salesVal / chartMaxVal) * 165) : 0;
                    const purchH = purchVal > 0 ? Math.max(4, (purchVal / chartMaxVal) * 165) : 0;
                    const baseY = 18 + 165;
                    const isActive = hoveredMonthIdx === idx;

                    return (
                      <g
                        key={pt.monthKey}
                        className="cursor-pointer"
                        onMouseEnter={() => setHoveredMonthIdx(idx)}
                        onMouseLeave={() => setHoveredMonthIdx(null)}
                        onClick={() => setHoveredMonthIdx(idx)}
                      >
                        {isActive && (
                          <rect
                            x={groupCenter - slotW * 0.42}
                            y={12}
                            width={slotW * 0.84}
                            height={176}
                            rx="6"
                            fill="#eff6ff"
                          />
                        )}
                        <rect
                          x={groupCenter - barW - 2}
                          y={baseY - salesH}
                          width={barW}
                          height={salesH}
                          rx="4"
                          fill={isActive ? '#172554' : '#0f2444'}
                        />
                        <rect
                          x={groupCenter + 2}
                          y={baseY - purchH}
                          width={barW}
                          height={purchH}
                          rx="4"
                          fill={isActive ? '#1d4ed8' : '#3b82f6'}
                        />
                        <text
                          x={groupCenter}
                          y={204}
                          textAnchor="middle"
                          fontSize="11"
                          fontWeight={isActive || pt.monthKey === monthPrefix ? '700' : '600'}
                          fill={pt.monthKey === monthPrefix ? '#0f2444' : '#64748b'}
                        >
                          {pt.label}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              )}
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs">
            <div className="text-slate-500 font-medium tabular-nums">
              6-Month Total:{' '}
              <strong className="text-[#0f2444]">
                {sixMonthSummary.salesAmt > 0
                  ? formatINR(sixMonthSummary.salesAmt)
                  : `${sixMonthSummary.salesQty.toLocaleString('en-IN')} Units`}
              </strong>{' '}
              Sales ·{' '}
              <strong className="text-[#1d4ed8]">
                {sixMonthSummary.purchaseAmt > 0
                  ? formatINR(sixMonthSummary.purchaseAmt)
                  : `${sixMonthSummary.purchaseQty.toLocaleString('en-IN')} Units`}
              </strong>{' '}
              Purchase
            </div>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="font-bold text-[#1d4ed8] hover:underline whitespace-nowrap"
            >
              Detailed Reports →
            </button>
          </div>
        </div>

        {/* Low Stock & Out of Stock Alert Center */}
        <div className="xl:col-span-5 flex flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:p-5">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3.5">
              <div>
                <h3 className="m-0 text-base font-bold text-[#0f2444]">
                  Low &amp; Out of Stock Alerts
                </h3>
                <p className="m-0 mt-0.5 text-xs text-slate-500">
                  Items at 0 units or ≤ 5 units in {getBranchShortLabel(branch)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onOpenMetricPage('low')}
                className="text-xs font-bold text-[#1d4ed8] hover:underline whitespace-nowrap"
              >
                View All →
              </button>
            </div>

            {/* Segmented Tab Switcher */}
            <div className="mt-3 grid grid-cols-2 gap-1.5 rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setAlertTab('out')}
                className={`flex items-center justify-center gap-1 whitespace-nowrap rounded-md px-2 py-1.5 text-[11px] font-bold transition sm:gap-1.5 sm:px-2.5 sm:text-xs ${
                  alertTab === 'out'
                    ? 'bg-white text-[#b91c1c] shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <PackageX className="h-3.5 w-3.5 shrink-0" />
                <span>Out ({s.outOfStockCount})</span>
              </button>
              <button
                type="button"
                onClick={() => setAlertTab('low')}
                className={`flex items-center justify-center gap-1 whitespace-nowrap rounded-md px-2 py-1.5 text-[11px] font-bold transition sm:gap-1.5 sm:px-2.5 sm:text-xs ${
                  alertTab === 'low'
                    ? 'bg-white text-[#b45309] shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>Low 1–5 ({lowOnlyCount})</span>
              </button>
            </div>

            {/* Alert Rows */}
            <div className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200/80">
              {alertLoading && alertRows.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs font-medium text-slate-500">
                  Checking stock alert levels…
                </div>
              ) : alertRows.length === 0 ? (
                <div className="px-4 py-8 text-center">
                  <div className="text-sm font-bold text-[#15803d]">
                    {alertTab === 'out'
                      ? 'Zero Out-of-Stock items'
                      : 'No Low Stock (1–5 units) items'}
                  </div>
                  <p className="m-0 mt-1 text-xs text-slate-500">
                    {alertTab === 'out'
                      ? 'Every active SKU has stock available for billing.'
                      : 'All stocked products have more than 5 units.'}
                  </p>
                </div>
              ) : (
                alertRows.map((p) => {
                  const qVal = Number(p.qty) || 0;
                  return (
                    <div
                      key={p.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 hover:bg-[#eff6ff]/40 sm:flex-nowrap sm:gap-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-bold text-[#0f2444]">
                          {`${p.brand} ${p.model || ''}`.trim() || 'Unnamed Product'}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500">
                          <span>{p.category}</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatSpecWithUnit(p)}</span>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <span
                          className={`rounded-md px-2 py-0.5 text-[11px] font-bold tabular-nums ${
                            qVal === 0
                              ? 'bg-[#fef2f2] text-[#b91c1c] border border-[#fecaca]'
                              : 'bg-[#fffbeb] text-[#b45309] border border-[#fde68a]'
                          }`}
                        >
                          {qVal} left
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            if (onRestockProduct) {
                              onRestockProduct(p);
                            } else {
                              onNavigate('inward');
                            }
                          }}
                          className="rounded-md bg-[#eff6ff] px-2 py-1 text-[11px] font-bold text-[#1d4ed8] hover:bg-[#dbeafe]"
                        >
                          Restock
                        </button>
                        {isAdmin && onEditProduct && (
                          <button
                            type="button"
                            onClick={() => onEditProduct(p)}
                            className="rounded-md bg-slate-100 px-2 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-200"
                          >
                            Edit
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Alert Card Pagination Footer */}
          <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3 text-xs">
            <span className="font-medium tabular-nums text-slate-500">
              Page <strong className="text-[#0f2444]">{alertPage}</strong> of{' '}
              <strong className="text-[#0f2444]">{alertTotalPages}</strong>
              {alertTotal !== null ? ` · ${alertTotal.toLocaleString('en-IN')} items` : ''}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={alertLoading || alertPage <= 1}
                onClick={() => setAlertPage((p) => Math.max(1, p - 1))}
                aria-label="Previous alert page"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={alertLoading || !alertHasNext}
                onClick={() => setAlertPage((p) => p + 1)}
                aria-label="Next alert page"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

const RecentTxRow = React.memo<{
  entry: StockHistoryEntry;
  isAdmin: boolean;
  onUpdatePaymentStatus?: (entry: StockHistoryEntry, status: PaymentStatus) => Promise<void>;
}>(({ entry: x, isAdmin, onUpdatePaymentStatus }) => {
  const isSale = x.type === 'OUT';
  const amt = Number(x.amount) || 0;
  const pStatus = x.paymentStatus || (amt > 0 ? 'Paid' : '');
  return (
    <tr className="border-t border-[#f1f5f9] hover:bg-[#f8fafc]">
      <td className="px-3.5 py-3 text-xs font-bold whitespace-nowrap">
        {isSale ? (
          <span className="inline-flex items-center gap-1 text-[#2563eb]">● Sale</span>
        ) : (
          <span className="inline-flex items-center gap-1 text-[#16a34a]">● Purchase</span>
        )}
      </td>
      <td className="px-3.5 py-3 text-xs text-[#475569] whitespace-nowrap">{x.date || '—'}</td>
      <td className="px-3.5 py-3 text-xs font-semibold text-[#315d96] whitespace-nowrap">
        {getBranchShortLabel(x.branch)}
      </td>
      <td className="px-3.5 py-3 text-xs font-bold text-[#0f172a]">
        <div>{x.product}</div>
        {x.party && <div className="text-[11px] font-medium text-[#64748b]">{x.party}</div>}
      </td>
      <td className="px-3.5 py-3 text-xs font-extrabold tabular-nums">{Number(x.qty) || 0}</td>
      <td className="px-3.5 py-3 text-xs font-bold tabular-nums whitespace-nowrap">
        {amt > 0 ? formatINR(amt) : '—'}
      </td>
      <td className="px-3.5 py-3 text-xs whitespace-nowrap">
        {pStatus ? (
          <div className="flex items-center gap-1.5">
            <span
              className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                pStatus === 'Paid'
                  ? 'bg-[#e8fbf3] text-[#15965b]'
                  : pStatus === 'Partial'
                    ? 'bg-[#fff8e5] text-[#a87900]'
                    : 'bg-[#fff0f0] text-[#bd3f3f]'
              }`}
            >
              {pStatus}
            </span>
            {isAdmin && pStatus !== 'Paid' && onUpdatePaymentStatus && (
              <button
                type="button"
                onClick={() => onUpdatePaymentStatus(x, 'Paid')}
                className="rounded bg-[#e8fbf3] px-2 py-0.5 text-[11px] font-bold text-[#15965b] hover:bg-[#d2f5e6]"
              >
                Mark Paid
              </button>
            )}
          </div>
        ) : (
          <span className="inline-block rounded-full bg-[#e8fbf3] px-2.5 py-0.5 text-[11px] font-bold text-[#15965b]">
            Verified
          </span>
        )}
      </td>
    </tr>
  );
});
RecentTxRow.displayName = 'RecentTxRow';

export const RecentTransactionsPage: React.FC<{
  branch: BranchId;
  branchStats: BranchStats;
  refreshTrigger?: number;
  branchFilter?: BranchFilter;
  isAdmin: boolean;
  onUpdatePaymentStatus?: (entry: StockHistoryEntry, status: PaymentStatus) => Promise<void>;
  onNavigate: (page: PageId) => void;
}> = ({
  branch,
  branchStats,
  refreshTrigger = 0,
  branchFilter = 'all',
  isAdmin,
  onUpdatePaymentStatus,
  onNavigate,
}) => {
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 300);
  const [tab, setTab] = useState<'all' | 'OUT' | 'IN' | 'pending'>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSizeOption>(20);
  const [rows, setRows] = useState<StockHistoryEntry[]>([]);
  const [totalItems, setTotalItems] = useState<number | null>(null);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [loading, setLoading] = useState(true);

  const cursorMapRef = useRef<Map<number, QueryDocumentSnapshot<DocumentData>>>(new Map());
  const normalizedStats = useMemo(() => normalizeStatsForToday(branchStats, branch), [branchStats, branch]);

  useEffect(() => {
    cursorMapRef.current.clear();
    setPage(1);
  }, [branch, tab, debouncedSearch, pageSize, refreshTrigger]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void fetchHistoryPage({
      branch,
      type: tab === 'OUT' || tab === 'IN' ? tab : '',
      payment: tab === 'pending' ? 'pending' : '',
      search: debouncedSearch,
      page,
      pageSize,
      cursorMap: cursorMapRef.current,
    })
      .then((res) => {
        if (cancelled) return;
        setRows(res.items);
        setTotalItems(res.totalCount);
        setHasNextPage(res.hasNextPage);
      })
      .catch(() => {
        if (!cancelled) setRows([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [branch, tab, debouncedSearch, page, pageSize, refreshTrigger]);

  return (
    <div className="space-y-4">
      <div className="rounded-[17px] border border-[#e5ecf4] bg-white p-5 shadow-[0_4px_14px_rgba(20,35,55,0.04)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#f1f5f9] pb-3.5">
          <div>
            <h2 className="m-0 text-xl font-extrabold text-[#0f172a]">Recent Transactions</h2>
            <p className="m-0 mt-0.5 text-xs font-medium text-[#64748b]">
              Latest sales, purchases &amp; payment updates for {getBranchLabel(branchFilter)} ·{' '}
              <b>{normalizedStats.todayInQty + normalizedStats.todayOutQty}</b> units moved today ·{' '}
              <b>{normalizedStats.pendingCount}</b> pending bills
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('outward')}
              className="rounded-xl bg-[#16a34a] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#15803d]"
            >
              + New Sale
            </button>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="rounded-xl bg-[#eff6ff] px-3.5 py-2 text-xs font-bold text-[#1d4ed8] hover:bg-[#dbeafe]"
            >
              Open Full Stock History →
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'all', label: 'All Transactions' },
                { id: 'OUT', label: 'Sales (Outward)' },
                { id: 'IN', label: 'Purchase (Inward)' },
                { id: 'pending', label: `Pending Payments (${normalizedStats.pendingCount})` },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  tab === item.id
                    ? 'bg-[#1b3044] text-white shadow-xs'
                    : 'border border-[#dce4ef] bg-[#f8fafc] text-[#475569] hover:bg-[#eef2f7]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search item, party, date, serial..."
            className="w-full sm:w-72 rounded-[11px] border border-[#dce4ef] px-3.5 py-2 text-sm text-[#1e293b] focus:border-[#347ee8] focus:outline-none"
          />
        </div>

        <div className="overflow-auto rounded-xl border border-[#edf0f4]">
          <table className="w-full min-w-[780px] border-collapse text-left">
            <thead>
              <tr>
                {['Type', 'Date', 'Branch', 'Item & Party', 'Qty', 'Amount', 'Payment'].map((h) => (
                  <th
                    key={h}
                    className="bg-[#f8fafc] px-3.5 py-2.5 text-[11px] font-bold uppercase tracking-wider text-[#64748b]"
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading && rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-sm text-[#64748b]">
                    Loading transactions…
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-sm text-[#64748b]">
                    No recent transactions match this filter.
                  </td>
                </tr>
              ) : (
                rows.map((x) => (
                  <RecentTxRow
                    key={x.id}
                    entry={x}
                    isAdmin={isAdmin}
                    onUpdatePaymentStatus={onUpdatePaymentStatus}
                  />
                ))
              )}
            </tbody>
          </table>
        </div>

        <PaginationControls
          currentPage={page}
          pageSize={pageSize}
          totalItems={totalItems}
          currentCount={rows.length}
          hasNextPage={hasNextPage}
          loading={loading}
          onPageChange={setPage}
          onPageSizeChange={(sz) => {
            setPageSize(sz);
            setPage(1);
          }}
        />
      </div>
    </div>
  );
};

export type StockViewMode = 'all' | 'available' | 'low';

const StockRow = React.memo<{
  product: Product;
  meta?: ProductRowMeta;
  isAdmin: boolean;
  onOpenCategory?: (cat: ProductCategory) => void;
  onRestockProduct?: (p: Product) => void;
  onEditProduct?: (p: Product) => void;
  onDeleteProduct: (p: Product) => void;
}>(({ product: p, meta, isAdmin, onOpenCategory, onRestockProduct, onEditProduct, onDeleteProduct }) => (
  <tr className="border-t border-[#f0f2f5] transition-colors duration-150 hover:bg-[#f5f8fd]">
    <td className="px-3 py-3 text-[12px] font-semibold text-[#315d96] whitespace-nowrap">
      {getBranchShortLabel(p.branch)}
    </td>
    <td className="px-3 py-3 text-[13px]">{p.category}</td>
    <td className="px-3 py-3 text-[13px] font-semibold text-[#0f172a]">
      {`${p.brand} ${p.model || ''}`.trim()}
    </td>
    <td className="px-3 py-3 text-[13px] font-medium text-[#334155]">
      {formatSpecWithUnit(p)}
    </td>
    <td className="px-3 py-3 text-[12px] text-[#475569]">
      <div className="font-semibold text-[#1e293b]">{meta?.lastPurchaseDate || '—'}</div>
      {meta?.lastVendor && <div className="text-[11px] text-[#64748b]">{meta.lastVendor}</div>}
    </td>
    <td className="px-3 py-3 text-[12px] font-bold tabular-nums whitespace-nowrap">
      <span className="text-[#15965b]">+{meta?.todayIn || 0} IN</span>
      <span className="mx-1 text-[#cbd5e1]">/</span>
      <span className="text-[#bd3f3f]">-{meta?.todayOut || 0} OUT</span>
    </td>
    <td className="px-3 py-3 text-[13px] font-extrabold tabular-nums">{p.qty}</td>
    <td className="max-w-[240px] break-words px-3 py-3 text-[12px] text-[#475569]">
      {(p.serials || []).join(', ') || 'Not recorded'}
    </td>
    <td className="px-3 py-3 text-[13px]">{statusBadge(p.qty)}</td>
    <td className="px-3 py-3 text-[13px] whitespace-nowrap">
      <div className="flex items-center gap-1.5">
        {Number(p.qty) === 0 && onRestockProduct && (
          <button
            type="button"
            onClick={() => onRestockProduct(p)}
            className="rounded-lg bg-[#e8fbf3] px-2.5 py-1.5 text-xs font-bold text-[#15803d] hover:bg-[#d1fae5]"
          >
            Restock
          </button>
        )}
        {onOpenCategory && (
          <button
            type="button"
            onClick={() => onOpenCategory(p.category)}
            className="rounded-lg bg-[#f1f5f9] px-2.5 py-1.5 text-xs font-bold text-[#334155] hover:bg-[#e2e8f0]"
          >
            History
          </button>
        )}
        {isAdmin && onEditProduct && (
          <button
            type="button"
            onClick={() => onEditProduct(p)}
            className="rounded-lg bg-[#eef5ff] px-2.5 py-1.5 text-xs font-bold text-[#2563eb] hover:bg-[#dbeafe]"
          >
            Edit
          </button>
        )}
        {isAdmin && (
          <button
            type="button"
            onClick={() => onDeleteProduct(p)}
            className="rounded-lg bg-[#fff0f0] px-2.5 py-1.5 text-xs font-bold text-[#c03939] hover:bg-[#ffe1e1]"
          >
            Delete
          </button>
        )}
      </div>
    </td>
  </tr>
));
StockRow.displayName = 'StockRow';

export const StockPage: React.FC<{
  branch: BranchId;
  branchStats: BranchStats;
  refreshTrigger?: number;
  isAdmin: boolean;
  initialCategory?: string;
  initialMode?: StockViewMode;
  branchFilter?: BranchFilter;
  onNavigate: (page: PageId) => void;
  onOpenCategory?: (category: ProductCategory) => void;
  onRestockProduct?: (product: Product) => void;
  onEditProduct?: (product: Product) => void;
  onDeleteProduct: (product: Product) => void;
}> = ({
  branch,
  branchStats,
  refreshTrigger = 0,
  isAdmin,
  initialCategory = '',
  initialMode = 'all',
  branchFilter = 'all',
  onNavigate,
  onOpenCategory,
  onRestockProduct,
  onEditProduct,
  onDeleteProduct,
}) => {
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 300);
  const [filterCat, setFilterCat] = useState(initialCategory);
  const [viewMode, setViewMode] = useState<StockViewMode>(initialMode);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSizeOption>(20);
  const [rows, setRows] = useState<Product[]>([]);
  const [metaMap, setMetaMap] = useState<Map<string, ProductRowMeta>>(new Map());
  const [totalItems, setTotalItems] = useState<number | null>(null);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [loading, setLoading] = useState(true);

  const cursorMapRef = useRef<Map<number, QueryDocumentSnapshot<DocumentData>>>(new Map());
  const s = useMemo(() => normalizeStatsForToday(branchStats, branch), [branchStats, branch]);

  useEffect(() => {
    setFilterCat(initialCategory);
  }, [initialCategory]);

  useEffect(() => {
    setViewMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    cursorMapRef.current.clear();
    setPage(1);
  }, [branch, filterCat, viewMode, debouncedSearch, pageSize, refreshTrigger]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void fetchProductsPage({
      branch,
      category: filterCat || undefined,
      mode: viewMode,
      search: debouncedSearch,
      page,
      pageSize,
      cursorMap: cursorMapRef.current,
    })
      .then(async (res) => {
        if (cancelled) return;
        setRows(res.items);
        setTotalItems(res.totalCount);
        setHasNextPage(res.hasNextPage);
        const meta = await fetchProductRowMetaMap(res.items);
        if (!cancelled) setMetaMap(meta);
      })
      .catch(() => {
        if (!cancelled) setRows([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [branch, filterCat, viewMode, debouncedSearch, page, pageSize, refreshTrigger]);

  const catCountMap: Record<ProductCategory, { skus: number; qty: number }> = {
    'Solar Panel': { skus: s.solarPanelSkus, qty: s.solarPanelQty },
    Battery: { skus: s.batterySkus, qty: s.batteryQty },
    Inverter: { skus: s.inverterSkus, qty: s.inverterQty },
    'Other Item': { skus: s.otherItemSkus, qty: s.otherItemQty },
  };

  const pageHeading =
    viewMode === 'low'
      ? 'Low & Out of Stock Items (Qty ≤ 5)'
      : viewMode === 'available'
        ? 'Available Stock — Unit-wise Breakdown'
        : filterCat
          ? `${filterCat} — Products & Stock`
          : 'All Products & Available Stock';

  return (
    <div className="rounded-[17px] border border-[#e9eef4] bg-white p-5 shadow-[0_3px_14px_rgba(20,35,55,0.035)] space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="m-0 text-xl font-extrabold text-[#202938]">{pageHeading}</h2>
          <p className="m-0 mt-0.5 text-xs text-[#7b8796]">
            {branchFilter === 'all' ? 'All Branches (Gursahaiganj + Kanpur)' : getBranchLabel(branchFilter)}
            {' · '}
            {(totalItems ?? rows.length).toLocaleString('en-IN')} product
            {(totalItems ?? rows.length) === 1 ? '' : 's'}
            {!debouncedSearch.trim() && !filterCat && viewMode === 'all'
              ? ` · ${s.totalUnits.toLocaleString('en-IN')} Total Units`
              : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search brand, model, spec, serial..."
            className="w-full sm:w-[250px] rounded-[11px] border border-[#dfe5ed] px-3 py-2 text-sm focus:border-[#6da0ef] focus:outline-none"
          />
          <button
            type="button"
            onClick={() => onNavigate('dashboard')}
            className="rounded-lg bg-[#e9eef7] px-3 py-2 text-xs font-bold text-[#26364b] hover:bg-[#dce4f2]"
          >
            ← Dashboard
          </button>
          <button
            type="button"
            onClick={() => onNavigate('inward')}
            className="rounded-[10px] bg-[#347ee8] px-3.5 py-2 text-xs sm:text-sm font-bold text-white shadow hover:bg-[#276ad1]"
          >
            + Add Stock
          </button>
        </div>
      </div>

      {/* Category & View Mode Quick Filter Pills */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#edf1f7] bg-[#f8fafc] p-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setFilterCat('')}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              !filterCat
                ? 'bg-[#1e293b] text-white shadow-xs'
                : 'bg-white text-[#475569] border border-[#e2e8f0] hover:bg-[#f1f5f9]'
            }`}
          >
            All Categories ({s.totalProducts.toLocaleString('en-IN')})
          </button>
          {CATEGORIES.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setFilterCat(c)}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                filterCat === c
                  ? 'bg-[#2563eb] text-white shadow-xs'
                  : 'bg-white text-[#475569] border border-[#e2e8f0] hover:bg-[#eff6ff]'
              }`}
            >
              {c} ({catCountMap[c].skus.toLocaleString('en-IN')})
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'all' as StockViewMode, label: 'All Stock' },
            { id: 'available' as StockViewMode, label: 'Unit-wise (High → Low)' },
            { id: 'low' as StockViewMode, label: 'Low / Out of Stock (≤ 5)' },
          ].map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setViewMode(m.id)}
              className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                viewMode === m.id
                  ? m.id === 'low'
                    ? 'bg-[#dc2626] text-white shadow-xs'
                    : 'bg-[#0f766e] text-white shadow-xs'
                  : 'bg-white text-[#475569] border border-[#e2e8f0] hover:bg-[#f1f5f9]'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {/* Category Unit Breakdown when in Available Units mode */}
      {viewMode === 'available' && (
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => (onOpenCategory ? onOpenCategory(cat) : setFilterCat(cat))}
              className="rounded-xl border border-[#cdeedd] bg-[#f2fcf7] p-3 text-left transition hover:border-[#16a34a]"
            >
              <div className="text-xs font-bold text-[#11643d]">{cat}</div>
              <div className="mt-0.5 text-xl font-extrabold tabular-nums text-[#0f172a]">
                {catCountMap[cat].qty.toLocaleString('en-IN')} Units
              </div>
              <div className="text-[11px] text-[#475569]">
                {catCountMap[cat].skus.toLocaleString('en-IN')} item
                {catCountMap[cat].skus === 1 ? '' : 's'} · Open Details →
              </div>
            </button>
          ))}
        </div>
      )}

      <div className="overflow-auto rounded-xl border border-[#edf0f4]">
        <table className="w-full min-w-[980px] border-collapse text-left">
          <thead>
            <tr>
              {[
                'Branch',
                'Category',
                'Brand / Model',
                'Specification',
                'Purchase Date & Supplier',
                'Today IN / OUT',
                'Available Qty',
                'Serial Numbers',
                'Status',
                'Action',
              ].map((h) => (
                <th
                  key={h}
                  className="bg-[#f8fafc] px-3 py-3 text-[11px] font-bold uppercase tracking-wider text-[#7b8796]"
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading && rows.length === 0 ? (
              <tr>
                <td colSpan={10} className="px-4 py-8 text-center text-sm text-[#7b8796]">
                  Loading products page…
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={10} className="px-4 py-7 text-center text-sm text-[#7b8796]">
                  {viewMode === 'low' ? 'All products have healthy stock (> 5 units).' : 'No records found'}
                </td>
              </tr>
            ) : (
              rows.map((p) => (
                <StockRow
                  key={p.id}
                  product={p}
                  meta={metaMap.get(p.id)}
                  isAdmin={isAdmin}
                  onOpenCategory={onOpenCategory}
                  onRestockProduct={onRestockProduct}
                  onEditProduct={onEditProduct}
                  onDeleteProduct={onDeleteProduct}
                />
              ))
            )}
          </tbody>
        </table>
      </div>

      <PaginationControls
        currentPage={page}
        pageSize={pageSize}
        totalItems={totalItems}
        currentCount={rows.length}
        hasNextPage={hasNextPage}
        loading={loading}
        onPageChange={setPage}
        onPageSizeChange={(sz) => {
          setPageSize(sz);
          setPage(1);
        }}
      />
    </div>
  );
};

export const CategoryDetailsPage: React.FC<{
  branch: BranchId;
  category: ProductCategory;
  branchStats?: BranchStats;
  refreshTrigger?: number;
  isAdmin?: boolean;
  branchFilter?: BranchFilter;
  onEditProduct?: (product: Product) => void;
  onBackDashboard: () => void;
  onOpenTransactions: (mode: 'IN' | 'OUT' | 'STOCK') => void;
}> = ({
  branch,
  category,
  refreshTrigger = 0,
  isAdmin = false,
  branchFilter = 'all',
  onEditProduct,
  onBackDashboard,
  onOpenTransactions,
}) => {
  const [summary, setSummary] = useState({ available: 0, totalIn: 0, totalOut: 0, skus: 0 });

  // Product table pagination
  const [prodSearch, setProdSearch] = useState('');
  const debouncedProdSearch = useDebouncedValue(prodSearch, 300);
  const [prodPage, setProdPage] = useState(1);
  const [prodPageSize, setProdPageSize] = useState<PageSizeOption>(20);
  const [prodRows, setProdRows] = useState<Product[]>([]);
  const [prodMetaMap, setProdMetaMap] = useState<Map<string, ProductRowMeta>>(new Map());
  const [prodTotal, setProdTotal] = useState<number | null>(null);
  const [prodHasNext, setProdHasNext] = useState(false);
  const [prodLoading, setProdLoading] = useState(true);
  const prodCursorRef = useRef<Map<number, QueryDocumentSnapshot<DocumentData>>>(new Map());

  // Transaction table pagination
  const [txPage, setTxPage] = useState(1);
  const [txPageSize, setTxPageSize] = useState<PageSizeOption>(20);
  const [txRows, setTxRows] = useState<StockHistoryEntry[]>([]);
  const [txTotal, setTxTotal] = useState<number | null>(null);
  const [txHasNext, setTxHasNext] = useState(false);
  const [txLoading, setTxLoading] = useState(true);
  const txCursorRef = useRef<Map<number, QueryDocumentSnapshot<DocumentData>>>(new Map());

  useEffect(() => {
    let cancelled = false;
    void getCategoryTotalsSummary({ branch, category }).then((res) => {
      if (!cancelled) setSummary(res);
    });
    return () => {
      cancelled = true;
    };
  }, [branch, category, refreshTrigger]);

  useEffect(() => {
    prodCursorRef.current.clear();
    setProdPage(1);
  }, [branch, category, debouncedProdSearch, prodPageSize, refreshTrigger]);

  useEffect(() => {
    txCursorRef.current.clear();
    setTxPage(1);
  }, [branch, category, txPageSize, refreshTrigger]);

  useEffect(() => {
    let cancelled = false;
    setProdLoading(true);
    void fetchProductsPage({
      branch,
      category,
      search: debouncedProdSearch,
      page: prodPage,
      pageSize: prodPageSize,
      cursorMap: prodCursorRef.current,
    })
      .then(async (res) => {
        if (cancelled) return;
        setProdRows(res.items);
        setProdTotal(res.totalCount);
        setProdHasNext(res.hasNextPage);
        const meta = await fetchProductRowMetaMap(res.items);
        if (!cancelled) setProdMetaMap(meta);
      })
      .catch(() => {
        if (!cancelled) setProdRows([]);
      })
      .finally(() => {
        if (!cancelled) setProdLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [branch, category, debouncedProdSearch, prodPage, prodPageSize, refreshTrigger]);

  useEffect(() => {
    let cancelled = false;
    setTxLoading(true);
    void fetchHistoryPage({
      branch,
      category,
      page: txPage,
      pageSize: txPageSize,
      cursorMap: txCursorRef.current,
    })
      .then((res) => {
        if (cancelled) return;
        setTxRows(res.items);
        setTxTotal(res.totalCount);
        setTxHasNext(res.hasNextPage);
      })
      .catch(() => {
        if (!cancelled) setTxRows([]);
      })
      .finally(() => {
        if (!cancelled) setTxLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [branch, category, txPage, txPageSize, refreshTrigger]);

  return (
    <div className="rounded-[17px] border border-[#e9eef4] bg-white p-5 shadow-[0_3px_14px_rgba(20,35,55,0.035)] space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="m-0 text-xl font-extrabold text-[#202938]">
            {category} – Complete Stock Details
          </h2>
          <p className="m-0 mt-0.5 text-xs text-[#7b8796]">
            {branchFilter === 'all' ? 'All Branches (Gursahaiganj + Kanpur)' : getBranchLabel(branchFilter)}
          </p>
        </div>
        <button
          type="button"
          onClick={onBackDashboard}
          className="rounded-lg bg-[#e9eef7] px-3 py-2 text-xs font-bold text-[#26364b] hover:bg-[#dce4f2]"
        >
          ← Back to Dashboard
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
        <button
          type="button"
          onClick={() => onOpenTransactions('IN')}
          className="flex min-h-[96px] flex-col items-start justify-center rounded-xl bg-[#397fe8] p-4 text-left text-white shadow transition hover:-translate-y-0.5"
        >
          <span className="text-sm font-semibold opacity-90">↘ Total Inward</span>
          <strong className="mt-1.5 text-2xl font-extrabold">{summary.totalIn.toLocaleString('en-IN')}</strong>
          <small className="mt-1.5 text-xs opacity-85">Tap to view inward details →</small>
        </button>
        <button
          type="button"
          onClick={() => onOpenTransactions('OUT')}
          className="flex min-h-[96px] flex-col items-start justify-center rounded-xl bg-[#20bd69] p-4 text-left text-white shadow transition hover:-translate-y-0.5"
        >
          <span className="text-sm font-semibold opacity-90">↗ Total Outward</span>
          <strong className="mt-1.5 text-2xl font-extrabold">{summary.totalOut.toLocaleString('en-IN')}</strong>
          <small className="mt-1.5 text-xs opacity-85">Tap to view outward details →</small>
        </button>
        <button
          type="button"
          onClick={() => onOpenTransactions('STOCK')}
          className="flex min-h-[96px] flex-col items-start justify-center rounded-xl bg-[#e8ad00] p-4 text-left text-white shadow transition hover:-translate-y-0.5"
        >
          <span className="text-sm font-semibold opacity-90">📦 Available Stock</span>
          <strong className="mt-1.5 text-2xl font-extrabold">{summary.available.toLocaleString('en-IN')}</strong>
          <small className="mt-1.5 text-xs opacity-85">Tap to view product-wise stock →</small>
        </button>
      </div>

      <div>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="m-0 text-base font-bold text-[#202938]">Product-wise Details — {category}</h3>
          <input
            value={prodSearch}
            onChange={(e) => setProdSearch(e.target.value)}
            placeholder={`Search ${category} brand, model, serial...`}
            className="w-full sm:w-64 rounded-[10px] border border-[#dfe5ed] px-3 py-1.5 text-xs sm:text-sm focus:border-[#6da0ef] focus:outline-none"
          />
        </div>
        <div className="overflow-auto rounded-xl border border-[#edf0f4]">
          <table className="w-full min-w-[960px] border-collapse text-left">
            <thead>
              <tr>
                {[
                  'Branch',
                  'Brand',
                  'Model / Product',
                  'Specification',
                  'Purchase Date & Supplier',
                  'Today IN / OUT',
                  'Available Qty',
                  'Serial Number(s)',
                  'Replacement Details',
                  ...(isAdmin && onEditProduct ? ['Action'] : []),
                ].map((h) => (
                  <th
                    key={h}
                    className="bg-[#f8fafc] px-3 py-3 text-[11px] font-bold uppercase tracking-wider text-[#7b8796]"
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {prodLoading && prodRows.length === 0 ? (
                <tr>
                  <td colSpan={isAdmin && onEditProduct ? 10 : 9} className="px-4 py-6 text-center text-sm text-[#7b8796]">
                    Loading {category} stock…
                  </td>
                </tr>
              ) : prodRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={isAdmin && onEditProduct ? 10 : 9}
                    className="px-4 py-6 text-center text-sm text-[#7b8796]"
                  >
                    No records found
                  </td>
                </tr>
              ) : (
                prodRows.map((p) => {
                  const meta = prodMetaMap.get(p.id);
                  return (
                    <tr key={p.id} className="border-t border-[#f0f2f5] hover:bg-[#f5f8fd]">
                      <td className="px-3 py-3 text-[12px] font-semibold text-[#315d96] whitespace-nowrap">
                        {getBranchShortLabel(p.branch)}
                      </td>
                      <td className="px-3 py-3 text-[13px] font-semibold">{p.brand || '—'}</td>
                      <td className="px-3 py-3 text-[13px]">{p.model || '—'}</td>
                      <td className="px-3 py-3 text-[13px]">{formatSpecWithUnit(p)}</td>
                      <td className="px-3 py-3 text-[12px] text-[#475569]">
                        <div className="font-semibold text-[#1e293b]">{meta?.lastPurchaseDate || '—'}</div>
                        {meta?.lastVendor && <div className="text-[11px] text-[#64748b]">{meta.lastVendor}</div>}
                      </td>
                      <td className="px-3 py-3 text-[12px] font-bold tabular-nums whitespace-nowrap">
                        <span className="text-[#15965b]">+{meta?.todayIn || 0} IN</span>
                        <span className="mx-1 text-[#cbd5e1]">/</span>
                        <span className="text-[#bd3f3f]">-{meta?.todayOut || 0} OUT</span>
                      </td>
                      <td className="px-3 py-3 text-[13px] font-bold tabular-nums">{Number(p.qty || 0)}</td>
                      <td className="max-w-[240px] break-words px-3 py-3 text-[13px]">
                        {(p.serials || []).join(', ') || 'Not recorded'}
                      </td>
                      <td className="px-3 py-3 text-[13px]">{meta?.replacementText || '—'}</td>
                      {isAdmin && onEditProduct && (
                        <td className="px-3 py-3 text-[13px] whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onEditProduct(p)}
                            className="rounded-lg bg-[#eef5ff] px-2.5 py-1.5 text-xs font-bold text-[#2563eb] hover:bg-[#dbeafe]"
                          >
                            Edit
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <PaginationControls
          currentPage={prodPage}
          pageSize={prodPageSize}
          totalItems={prodTotal}
          currentCount={prodRows.length}
          hasNextPage={prodHasNext}
          loading={prodLoading}
          onPageChange={setProdPage}
          onPageSizeChange={(sz) => {
            setProdPageSize(sz);
            setProdPage(1);
          }}
        />
      </div>

      <div>
        <h3 className="mb-3 text-base font-bold text-[#202938]">Inward / Outward &amp; Replacement Details</h3>
        <div className="overflow-auto rounded-xl border border-[#edf0f4]">
          <table className="w-full min-w-[840px] border-collapse text-left">
            <thead>
              <tr>
                {['Date', 'Branch', 'Type', 'Brand', 'Model / Product', 'Quantity', 'Serial / Replacement / Remarks', 'Vendor / Customer'].map(
                  (h) => (
                    <th key={h} className="bg-[#f8fafc] px-3 py-3 text-[11px] font-bold uppercase tracking-wider text-[#7b8796]">
                      {h}
                    </th>
                  )
                )}
              </tr>
            </thead>
            <tbody>
              {txLoading && txRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-6 text-center text-sm text-[#7b8796]">
                    Loading {category} movements…
                  </td>
                </tr>
              ) : txRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-6 text-center text-sm text-[#7b8796]">
                    No records found
                  </td>
                </tr>
              ) : (
                txRows.map((x) => {
                  const detail = x.details || '—';
                  const serialMatch = detail.match(/(?:SN|Issued SN):\s*([^|]+)/i);
                  const display = serialMatch
                    ? `Serial No.: ${serialMatch[1].trim()} | ${detail}`
                    : detail;
                  return (
                    <tr key={x.id} className="border-t border-[#f0f2f5]">
                      <td className="px-3 py-3 text-[13px]">{x.date || '—'}</td>
                      <td className="px-3 py-3 text-[12px] font-semibold text-[#315d96] whitespace-nowrap">
                        {getBranchShortLabel(x.branch)}
                      </td>
                      <td className="px-3 py-3 text-[13px]">
                        {x.type === 'IN' ? (
                          <span className="inline-block rounded-full border border-[#c8f1df] bg-[#e8fbf3] px-2.5 py-0.5 text-[11px] font-bold text-[#15965b]">
                            INWARD
                          </span>
                        ) : (
                          <span className="inline-block rounded-full border border-[#f6d1d1] bg-[#fff0f0] px-2.5 py-0.5 text-[11px] font-bold text-[#bd3f3f]">
                            OUTWARD
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-[13px]">{x.brand || '—'}</td>
                      <td className="px-3 py-3 text-[13px]">{x.product || '—'}</td>
                      <td className="px-3 py-3 text-[13px] font-bold">{Number(x.qty || 0)}</td>
                      <td className="px-3 py-3 text-[13px]">{display}</td>
                      <td className="px-3 py-3 text-[13px]">{x.party || '—'}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <PaginationControls
          currentPage={txPage}
          pageSize={txPageSize}
          totalItems={txTotal}
          currentCount={txRows.length}
          hasNextPage={txHasNext}
          loading={txLoading}
          onPageChange={setTxPage}
          onPageSizeChange={(sz) => {
            setTxPageSize(sz);
            setTxPage(1);
          }}
        />
      </div>
    </div>
  );
};

export const OtherItemsPage: React.FC<{
  branch: BranchId;
  refreshTrigger?: number;
  isAdmin: boolean;
  defaultBranch: BranchId;
  onAddOtherItem: (payload: {
    branch: BranchId;
    brand: string;
    model: string;
    unit: string;
    qty: number;
    vendor: string;
    date: string;
    invoice: string;
  }) => Promise<boolean | void>;
  onEditProduct?: (product: Product) => void;
  onDeleteProduct: (product: Product) => void;
  onNotify: (msg: string) => void;
}> = ({
  refreshTrigger = 0,
  isAdmin,
  defaultBranch,
  onAddOtherItem,
  onEditProduct,
  onDeleteProduct,
  onNotify,
}) => {
  const [branch, setBranch] = useState<BranchId>(defaultBranch);
  const [name, setName] = useState('');
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [unit, setUnit] = useState('Piece');
  const [qty, setQty] = useState('');
  const [vendor, setVendor] = useState('');
  const debouncedVendor = useDebouncedValue(vendor, 250);
  const [vendorSuggestions, setVendorSuggestions] = useState<Vendor[]>([]);
  const [date, setDate] = useState(todayISO());
  const [invoice, setInvoice] = useState('');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 300);
  const [saving, setSaving] = useState(false);

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSizeOption>(20);
  const [otherRows, setOtherRows] = useState<Product[]>([]);
  const [totalItems, setTotalItems] = useState<number | null>(null);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [loading, setLoading] = useState(true);
  const cursorMapRef = useRef<Map<number, QueryDocumentSnapshot<DocumentData>>>(new Map());

  useEffect(() => {
    setBranch(defaultBranch);
  }, [defaultBranch]);

  useEffect(() => {
    let cancelled = false;
    void searchBranchVendors({ branch, search: debouncedVendor, maxResults: 20 })
      .then((res) => {
        if (!cancelled) setVendorSuggestions(res);
      })
      .catch(() => {
        if (!cancelled) setVendorSuggestions([]);
      });
    return () => {
      cancelled = true;
    };
  }, [branch, debouncedVendor]);

  useEffect(() => {
    cursorMapRef.current.clear();
    setPage(1);
  }, [branch, debouncedSearch, pageSize, refreshTrigger]);

  const reloadOtherItems = useCallback(() => {
    let cancelled = false;
    setLoading(true);
    void fetchProductsPage({
      branch,
      category: 'Other Item',
      search: debouncedSearch,
      page,
      pageSize,
      cursorMap: cursorMapRef.current,
    })
      .then((res) => {
        if (cancelled) return;
        setOtherRows(res.items);
        setTotalItems(res.totalCount);
        setHasNextPage(res.hasNextPage);
      })
      .catch(() => {
        if (!cancelled) setOtherRows([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [branch, debouncedSearch, page, pageSize]);

  useEffect(() => {
    return reloadOtherItems();
  }, [reloadOtherItems, refreshTrigger]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) {
      onNotify('Only Admin can add, edit, or delete records');
      return;
    }
    const cleanQty = Number(qty);
    if (!name.trim() || !cleanQty || cleanQty < 1 || !vendor.trim()) {
      onNotify('Enter a valid item name, opening quantity, and supplier');
      return;
    }
    setSaving(true);
    try {
      const saved = await onAddOtherItem({
        branch,
        brand: clampStr(brand || 'General', BLUEPRINT_LIMITS.BRAND_MAX),
        model: clampStr(model || name, BLUEPRINT_LIMITS.MODEL_MAX),
        unit: clampStr(unit, BLUEPRINT_LIMITS.SPEC_MAX),
        qty: Math.floor(cleanQty),
        vendor: clampStr(vendor, BLUEPRINT_LIMITS.PARTY_MAX),
        date: BLUEPRINT_LIMITS.DATE_REGEX.test(date) ? date : todayISO(),
        invoice: clampStr(invoice, 120),
      });
      if (saved === false) return;
      setName('');
      setBrand('');
      setModel('');
      setUnit('Piece');
      setQty('');
      setVendor('');
      setDate(todayISO());
      setInvoice('');
    } catch (err) {
      onNotify(formatFirestoreWriteError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-[17px] border border-[#e9eef4] bg-white p-5 shadow-[0_3px_14px_rgba(20,35,55,0.035)]">
        {!isAdmin && (
          <div className="mb-3 rounded-xl bg-[#eef5ff] p-3.5 text-[13px] text-[#315d96]">
            Staff accounts cannot add or change item records.
          </div>
        )}
        <h2 className="mb-3 text-xl font-extrabold text-[#202938]">Other Items Inventory</h2>
        <div className="mb-4 rounded-xl bg-[#eef5ff] p-3.5 text-[13px] text-[#315d96]">
          Add and manage products outside Solar Panels, Inverters, and Batteries, such as cables, MC4 connectors, structures, ACDB, DCDB, tools, and accessories.
        </div>

        <form onSubmit={handleSubmit}>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">Branch *</label>
              <select
                required
                value={branch}
                onChange={(e) => setBranch(e.target.value as BranchId)}
                className="w-full rounded-[11px] border border-[#dfe5ed] bg-white px-3 py-2.5 text-sm font-semibold text-[#1e293b]"
              >
                {BRANCHES.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">Item Name *</label>
              <input
                required
                maxLength={BLUEPRINT_LIMITS.MODEL_MAX}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. DC Cable, MC4 Connector"
                className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">Brand</label>
              <input
                maxLength={BLUEPRINT_LIMITS.BRAND_MAX}
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                placeholder="Brand name"
                className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">Model / Description</label>
              <input
                maxLength={BLUEPRINT_LIMITS.MODEL_MAX}
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="Model or description"
                className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">Unit</label>
              <select
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                className="w-full rounded-[11px] border border-[#dfe5ed] bg-white px-3 py-2.5 text-sm"
              >
                {['Piece', 'Meter', 'Set', 'Box', 'Kg', 'Roll', 'Other'].map((u) => (
                  <option key={u}>{u}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">Opening Quantity *</label>
              <input
                type="number"
                min={1}
                max={BLUEPRINT_LIMITS.QTY_MAX}
                required
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">Supplier / Vendor *</label>
              <input
                list="otherVendorOptions"
                required
                maxLength={BLUEPRINT_LIMITS.PARTY_MAX}
                value={vendor}
                onChange={(e) => setVendor(e.target.value)}
                placeholder="Type to search supplier..."
                className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm"
              />
              <datalist id="otherVendorOptions">
                {vendorSuggestions.map((v) => (
                  <option key={v.id} value={v.name} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">Date</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">Reference / Invoice</label>
              <input
                value={invoice}
                onChange={(e) => setInvoice(e.target.value)}
                placeholder="Optional"
                className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm"
              />
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-2.5">
            {isAdmin && (
              <button
                type="submit"
                disabled={saving}
                className="rounded-[10px] bg-[#347ee8] px-4 py-2.5 text-sm font-bold text-white shadow"
              >
                {saving ? 'Saving…' : 'Add Other Item'}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setName('');
                setBrand('');
                setModel('');
                setUnit('Piece');
                setQty('');
                setVendor('');
                setDate(todayISO());
                setInvoice('');
              }}
              className="rounded-[10px] bg-[#e9eef7] px-4 py-2.5 text-sm font-bold text-[#26364b]"
            >
              Clear
            </button>
          </div>
        </form>
      </div>

      <div className="rounded-[17px] border border-[#e9eef4] bg-white p-5 shadow-[0_3px_14px_rgba(20,35,55,0.035)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="m-0 text-xl font-extrabold text-[#202938]">Other Items Stock</h2>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search other items..."
            className="w-full max-w-[260px] rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm"
          />
        </div>
        <div className="overflow-auto rounded-xl border border-[#edf0f4]">
          <table className="w-full min-w-[780px] border-collapse text-left">
            <thead>
              <tr>
                {['Branch', 'Item', 'Brand', 'Description', 'Unit', 'Available Qty', 'Status', 'Action'].map((h) => (
                  <th key={h} className="bg-[#f8fafc] px-3 py-3 text-[11px] font-bold uppercase tracking-wider text-[#7b8796]">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading && otherRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-6 text-center text-sm text-[#7b8796]">
                    Loading other items…
                  </td>
                </tr>
              ) : otherRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-6 text-center text-sm text-[#7b8796]">
                    No records found
                  </td>
                </tr>
              ) : (
                otherRows.map((p) => (
                  <tr key={p.id} className="border-t border-[#f0f2f5]">
                    <td className="px-3 py-3 text-[12px] font-semibold text-[#315d96] whitespace-nowrap">
                      {getBranchShortLabel(p.branch)}
                    </td>
                    <td className="px-3 py-3 text-[13px] font-medium">{p.model}</td>
                    <td className="px-3 py-3 text-[13px]">{p.brand}</td>
                    <td className="px-3 py-3 text-[13px]">{p.model}</td>
                    <td className="px-3 py-3 text-[13px]">{p.spec}</td>
                    <td className="px-3 py-3 text-[13px] font-bold">{p.qty}</td>
                    <td className="px-3 py-3 text-[13px]">{statusBadge(p.qty)}</td>
                    <td className="px-3 py-3 text-[13px] whitespace-nowrap">
                      {isAdmin ? (
                        <div className="flex items-center gap-1.5">
                          {onEditProduct && (
                            <button
                              type="button"
                              onClick={() => onEditProduct(p)}
                              className="rounded-lg bg-[#eef5ff] px-2.5 py-1.5 text-xs font-bold text-[#2563eb] hover:bg-[#dbeafe]"
                            >
                              Edit
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onDeleteProduct(p)}
                            className="rounded-lg bg-[#fff0f0] px-2.5 py-1.5 text-xs font-bold text-[#c03939]"
                          >
                            Delete
                          </button>
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <PaginationControls
          currentPage={page}
          pageSize={pageSize}
          totalItems={totalItems}
          currentCount={otherRows.length}
          hasNextPage={hasNextPage}
          loading={loading}
          onPageChange={setPage}
          onPageSizeChange={(sz) => {
            setPageSize(sz);
            setPage(1);
          }}
        />
      </div>
    </div>
  );
};

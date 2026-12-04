import React, { useEffect, useMemo, useState } from 'react';
import {
  BranchFilter,
  BranchId,
  BranchStats,
  CATEGORIES,
  ProductCategory,
  StockHistoryEntry,
  csvCell,
  getBranchLabel,
  todayISO,
} from '../types/inventory';
import {
  fetchBoundedHistoryForReports,
  normalizeStatsForToday,
} from '../services/firestoreQueries';

type RangePreset = 'today' | '7d' | 'month' | 'lastMonth' | 'all' | 'custom';

function formatINR(amount: number): string {
  return `₹ ${Math.round(amount).toLocaleString('en-IN')}`;
}

function addDaysISO(baseISO: string, deltaDays: number): string {
  const d = new Date(`${baseISO}T00:00:00`);
  d.setDate(d.getDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

function getMonthBounds(offsetMonths: number): { start: string; end: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth() + offsetMonths;
  const start = new Date(y, m, 1);
  const end = new Date(y, m + 1, 0);
  const fmt = (dt: Date) =>
    `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  return { start: fmt(start), end: fmt(end) };
}

function triggerCSV(filename: string, rows: unknown[][]) {
  const content = '\ufeff' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export const ReportsPage: React.FC<{
  branch: BranchId;
  branchStats: BranchStats;
  refreshTrigger?: number;
  branchFilter: BranchFilter;
  onNotify: (msg: string) => void;
}> = ({ branch, branchStats, refreshTrigger = 0, branchFilter, onNotify }) => {
  const today = todayISO();
  const thisMonth = getMonthBounds(0);
  const lastMonth = getMonthBounds(-1);

  const [preset, setPreset] = useState<RangePreset>('month');
  const [customStart, setCustomStart] = useState(thisMonth.start);
  const [customEnd, setCustomEnd] = useState(today);
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | ProductCategory>('ALL');
  const [chartMode, setChartMode] = useState<'qty' | 'amount'>('qty');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const [reportRows, setReportRows] = useState<StockHistoryEntry[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [loading, setLoading] = useState(true);

  const s = useMemo(() => normalizeStatsForToday(branchStats, branch, today), [branchStats, branch, today]);

  const { startDate, endDate } = useMemo(() => {
    if (preset === 'today') return { startDate: today, endDate: today };
    if (preset === '7d') return { startDate: addDaysISO(today, -6), endDate: today };
    if (preset === 'month') return { startDate: thisMonth.start, endDate: today };
    if (preset === 'lastMonth') return { startDate: lastMonth.start, endDate: lastMonth.end };
    if (preset === 'custom') return { startDate: customStart || '2000-01-01', endDate: customEnd || today };
    return { startDate: '2000-01-01', endDate: '2099-12-31' };
  }, [preset, today, thisMonth.start, lastMonth.start, lastMonth.end, customStart, customEnd]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void fetchBoundedHistoryForReports({
      branch,
      startDate,
      endDate,
      category: categoryFilter,
      maxRows: 1500,
    })
      .then((res) => {
        if (cancelled) return;
        setReportRows(res.rows);
        setTruncated(res.truncated);
      })
      .catch(() => {
        if (!cancelled) {
          setReportRows([]);
          setTruncated(false);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [branch, startDate, endDate, categoryFilter, refreshTrigger]);

  const inwardTx = useMemo(() => reportRows.filter((x) => x.type === 'IN'), [reportRows]);
  const outwardTx = useMemo(() => reportRows.filter((x) => x.type === 'OUT'), [reportRows]);

  const totalInQty = inwardTx.reduce((sum, x) => sum + (Number(x.qty) || 0), 0);
  const totalOutQty = outwardTx.reduce((sum, x) => sum + (Number(x.qty) || 0), 0);
  const totalInAmount = inwardTx.reduce((sum, x) => sum + (Number(x.amount) || 0), 0);
  const totalOutAmount = outwardTx.reduce((sum, x) => sum + (Number(x.amount) || 0), 0);
  const pendingOutAmount = outwardTx
    .filter((x) => x.paymentStatus === 'Pending' || x.paymentStatus === 'Partial')
    .reduce((sum, x) => sum + (Number(x.amount) || 0), 0);

  const statsByCat: Record<ProductCategory, { skus: number; qty: number }> = useMemo(
    () => ({
      'Solar Panel': { skus: s.solarPanelSkus, qty: s.solarPanelQty },
      Battery: { skus: s.batterySkus, qty: s.batteryQty },
      Inverter: { skus: s.inverterSkus, qty: s.inverterQty },
      'Other Item': { skus: s.otherItemSkus, qty: s.otherItemQty },
    }),
    [s]
  );

  const scopedAvailableUnits =
    categoryFilter === 'ALL' ? s.totalUnits : statsByCat[categoryFilter].qty;
  const scopedSkus =
    categoryFilter === 'ALL' ? s.totalProducts : statsByCat[categoryFilter].skus;

  // Daily trend buckets (up to last 14 active days in range)
  const trendSeries = useMemo(() => {
    const map = new Map<string, { date: string; inQty: number; outQty: number; inAmt: number; outAmt: number }>();
    reportRows.forEach((h) => {
      const key = h.date || today;
      const cur = map.get(key) || { date: key, inQty: 0, outQty: 0, inAmt: 0, outAmt: 0 };
      const qty = Number(h.qty) || 0;
      const amt = Number(h.amount) || 0;
      if (h.type === 'IN') {
        cur.inQty += qty;
        cur.inAmt += amt;
      } else {
        cur.outQty += qty;
        cur.outAmt += amt;
      }
      map.set(key, cur);
    });
    const sorted = Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date));
    if (sorted.length === 0) {
      return Array.from({ length: 7 }, (_, i) => ({
        date: addDaysISO(today, i - 6),
        inQty: 0,
        outQty: 0,
        inAmt: 0,
        outAmt: 0,
      }));
    }
    return sorted.slice(-14);
  }, [reportRows, today]);

  const chartMax = useMemo(() => {
    const maxVal = trendSeries.reduce((m, pt) => {
      const a = chartMode === 'qty' ? pt.outQty : pt.outAmt;
      const b = chartMode === 'qty' ? pt.inQty : pt.inAmt;
      return Math.max(m, a, b);
    }, 0);
    return maxVal > 0 ? maxVal : 10;
  }, [trendSeries, chartMode]);

  const categorySummary = useMemo(
    () =>
      CATEGORIES.map((cat) => {
        const catIn = inwardTx.filter((x) => x.category === cat);
        const catOut = outwardTx.filter((x) => x.category === cat);
        return {
          category: cat,
          skus: statsByCat[cat].skus,
          stockQty: statsByCat[cat].qty,
          inQty: catIn.reduce((sum, x) => sum + (Number(x.qty) || 0), 0),
          outQty: catOut.reduce((sum, x) => sum + (Number(x.qty) || 0), 0),
          inAmt: catIn.reduce((sum, x) => sum + (Number(x.amount) || 0), 0),
          outAmt: catOut.reduce((sum, x) => sum + (Number(x.amount) || 0), 0),
        };
      }),
    [statsByCat, inwardTx, outwardTx]
  );

  const topMovingProducts = useMemo(() => {
    const map = new Map<
      string,
      { product: string; category: string; inQty: number; outQty: number; outAmt: number; lastDate: string }
    >();
    reportRows.forEach((h) => {
      const key = `${h.category}|${h.product}`;
      const cur = map.get(key) || {
        product: h.product,
        category: h.category,
        inQty: 0,
        outQty: 0,
        outAmt: 0,
        lastDate: h.date || '',
      };
      if (h.type === 'IN') cur.inQty += Number(h.qty) || 0;
      else {
        cur.outQty += Number(h.qty) || 0;
        cur.outAmt += Number(h.amount) || 0;
      }
      if (h.date && h.date > cur.lastDate) cur.lastDate = h.date;
      map.set(key, cur);
    });
    return Array.from(map.values())
      .sort((a, b) => b.outQty + b.inQty - (a.outQty + a.inQty))
      .slice(0, 10);
  }, [reportRows]);

  const partySummary = useMemo(() => {
    const map = new Map<
      string,
      { party: string; txCount: number; inQty: number; outQty: number; outAmt: number; pendingAmt: number }
    >();
    reportRows.forEach((h) => {
      const party = (h.party || 'Walk-in').trim();
      const cur = map.get(party) || {
        party,
        txCount: 0,
        inQty: 0,
        outQty: 0,
        outAmt: 0,
        pendingAmt: 0,
      };
      cur.txCount += 1;
      if (h.type === 'IN') cur.inQty += Number(h.qty) || 0;
      else {
        cur.outQty += Number(h.qty) || 0;
        const amt = Number(h.amount) || 0;
        cur.outAmt += amt;
        if (h.paymentStatus === 'Pending' || h.paymentStatus === 'Partial') {
          cur.pendingAmt += amt;
        }
      }
      map.set(party, cur);
    });
    return Array.from(map.values())
      .sort((a, b) => b.outQty + b.inQty - (a.outQty + a.inQty))
      .slice(0, 12);
  }, [reportRows]);

  const handleExportReport = () => {
    const rows: unknown[][] = [
      ['Report Scope', getBranchLabel(branchFilter), 'Period', `${startDate} to ${endDate}`],
      [],
      ['Category', 'SKUs', 'Available Qty', 'Inward Qty', 'Outward Qty', 'Purchase Amount (INR)', 'Sales Amount (INR)'],
      ...categorySummary.map((c) => [
        c.category,
        c.skus,
        c.stockQty,
        c.inQty,
        c.outQty,
        c.inAmt,
        c.outAmt,
      ]),
      [],
      ['Party / Customer / Supplier', 'Transactions', 'Inward Qty', 'Outward Qty', 'Sales Amount (INR)', 'Pending Amount (INR)'],
      ...partySummary.map((p) => [p.party, p.txCount, p.inQty, p.outQty, p.outAmt, p.pendingAmt]),
    ];
    triggerCSV(`ajeet_analytics_report_${today}.csv`, rows);
    onNotify('Analytics report exported to Excel CSV');
  };

  // SVG chart coordinate math
  const svgW = 720;
  const svgH = 220;
  const padL = 42;
  const padR = 18;
  const padT = 18;
  const padB = 34;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const getX = (idx: number) =>
    trendSeries.length <= 1 ? padL + plotW / 2 : padL + (idx / (trendSeries.length - 1)) * plotW;
  const getY = (val: number) => padT + plotH - (val / chartMax) * plotH;

  const outPoints = trendSeries
    .map((pt, i) => `${getX(i)},${getY(chartMode === 'qty' ? pt.outQty : pt.outAmt)}`)
    .join(' ');
  const inPoints = trendSeries
    .map((pt, i) => `${getX(i)},${getY(chartMode === 'qty' ? pt.inQty : pt.inAmt)}`)
    .join(' ');

  return (
    <div className="space-y-5">
      {/* Header & Controls */}
      <div className="rounded-[17px] border border-[#e9eef4] bg-white p-5 shadow-[0_3px_14px_rgba(20,35,55,0.035)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="m-0 text-xl font-extrabold text-[#202938]">Reports &amp; Analytics</h2>
            <p className="m-0 mt-0.5 text-xs text-[#64748b]">
              {getBranchLabel(branchFilter)} · Period: {preset === 'all' ? 'All Time' : `${startDate} to ${endDate}`}
              {loading ? ' · Loading metrics…' : ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportReport}
              className="rounded-[10px] bg-[#347ee8] px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-[#276ad1]"
            >
              Export Report CSV
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="rounded-[10px] bg-[#eef2fa] px-3.5 py-2 text-xs font-bold text-[#26364b] hover:bg-[#dfe7f6]"
            >
              Print Report
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#f0f3f7] pt-3.5">
          <div className="flex flex-wrap gap-1.5">
            {([
              { id: 'today', label: 'Today' },
              { id: '7d', label: 'Last 7 Days' },
              { id: 'month', label: 'This Month' },
              { id: 'lastMonth', label: 'Last Month' },
              { id: 'all', label: 'All Time' },
              { id: 'custom', label: 'Custom Dates' },
            ] as { id: RangePreset; label: string }[]).map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setPreset(r.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  preset === r.id
                    ? 'bg-[#111c2b] text-white'
                    : 'bg-[#f1f5f9] text-[#475569] hover:bg-[#e2e8f0]'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {preset === 'custom' && (
              <>
                <input
                  type="date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="rounded-lg border border-[#dfe5ed] px-2.5 py-1.5 text-xs font-semibold"
                />
                <span className="text-xs text-[#64748b]">to</span>
                <input
                  type="date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="rounded-lg border border-[#dfe5ed] px-2.5 py-1.5 text-xs font-semibold"
                />
              </>
            )}
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as 'ALL' | ProductCategory)}
              className="rounded-lg border border-[#dfe5ed] bg-white px-3 py-1.5 text-xs font-bold text-[#1e293b]"
            >
              <option value="ALL">All Categories</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>

        {truncated && (
          <div className="rounded-lg bg-[#fff8e5] px-3 py-2 text-xs font-semibold text-[#926800]">
            Showing latest 1,500 matching transactions in this date range for fast analytics rendering. Narrow your date range for older periods.
          </div>
        )}
      </div>

      {/* KPI Metrics Row */}
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        <div className="rounded-[16px] border border-[#e2e8f0] bg-white p-4 shadow-xs">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#64748b]">
            Outward / Sales
          </div>
          <div className="mt-1.5 text-2xl font-extrabold tabular-nums text-[#2563eb]">
            {totalOutAmount > 0 ? formatINR(totalOutAmount) : `${totalOutQty.toLocaleString('en-IN')} Units`}
          </div>
          <div className="mt-1 text-xs text-[#64748b]">
            {totalOutQty.toLocaleString('en-IN')} units across {outwardTx.length} transactions
          </div>
        </div>

        <div className="rounded-[16px] border border-[#e2e8f0] bg-white p-4 shadow-xs">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#64748b]">
            Inward / Purchase
          </div>
          <div className="mt-1.5 text-2xl font-extrabold tabular-nums text-[#d97706]">
            {totalInAmount > 0 ? formatINR(totalInAmount) : `${totalInQty.toLocaleString('en-IN')} Units`}
          </div>
          <div className="mt-1 text-xs text-[#64748b]">
            {totalInQty.toLocaleString('en-IN')} units across {inwardTx.length} purchases
          </div>
        </div>

        <div className="rounded-[16px] border border-[#e2e8f0] bg-white p-4 shadow-xs">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#64748b]">
            Available Inventory
          </div>
          <div className="mt-1.5 text-2xl font-extrabold tabular-nums text-[#15965b]">
            {scopedAvailableUnits.toLocaleString('en-IN')} Units
          </div>
          <div className="mt-1 text-xs text-[#64748b]">
            {scopedSkus.toLocaleString('en-IN')} SKUs · {s.lowStockCount.toLocaleString('en-IN')} low/out alerts
          </div>
        </div>

        <div className="rounded-[16px] border border-[#e2e8f0] bg-white p-4 shadow-xs">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#64748b]">
            Pending Receivables
          </div>
          <div className="mt-1.5 text-2xl font-extrabold tabular-nums text-[#7c3aed]">
            {formatINR(pendingOutAmount)}
          </div>
          <div className="mt-1 text-xs text-[#64748b]">
            Net movement: {totalInQty - totalOutQty >= 0 ? `+${totalInQty - totalOutQty}` : totalInQty - totalOutQty} units
          </div>
        </div>
      </div>

      {/* Trend Chart + Category Bars */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.45fr_1fr]">
        <div className="rounded-[17px] border border-[#e9eef4] bg-white p-5 shadow-[0_3px_14px_rgba(20,35,55,0.035)] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="m-0 text-base font-extrabold text-[#202938]">
                Sales vs Purchase Trend
              </h3>
              <p className="m-0 text-xs text-[#64748b]">
                Tap or hover points to inspect daily Outward (Sales) and Inward (Purchase)
              </p>
            </div>
            <div className="inline-flex rounded-lg bg-[#f1f5f9] p-0.5 text-xs font-bold">
              <button
                type="button"
                onClick={() => setChartMode('qty')}
                className={`rounded-md px-2.5 py-1 ${
                  chartMode === 'qty' ? 'bg-white text-[#111c2b] shadow-xs' : 'text-[#64748b]'
                }`}
              >
                Units Qty
              </button>
              <button
                type="button"
                onClick={() => setChartMode('amount')}
                className={`rounded-md px-2.5 py-1 ${
                  chartMode === 'amount' ? 'bg-white text-[#111c2b] shadow-xs' : 'text-[#64748b]'
                }`}
              >
                Amount ₹
              </button>
            </div>
          </div>

          <div className="flex items-center gap-4 text-xs font-bold">
            <span className="inline-flex items-center gap-1.5 text-[#2563eb]">
              <span className="h-2.5 w-2.5 rounded-full bg-[#3b82f6]" /> Outward (Sales)
            </span>
            <span className="inline-flex items-center gap-1.5 text-[#d97706]">
              <span className="h-2.5 w-2.5 rounded-full bg-[#f59e0b]" /> Inward (Purchase)
            </span>
            {hoveredIdx !== null && trendSeries[hoveredIdx] && (
              <span className="ml-auto rounded-lg bg-[#f8fafc] border border-[#e2e8f0] px-2.5 py-1 text-[11px] text-[#1e293b]">
                {trendSeries[hoveredIdx].date}: Out{' '}
                {chartMode === 'qty'
                  ? `${trendSeries[hoveredIdx].outQty}u`
                  : formatINR(trendSeries[hoveredIdx].outAmt)}{' '}
                / In{' '}
                {chartMode === 'qty'
                  ? `${trendSeries[hoveredIdx].inQty}u`
                  : formatINR(trendSeries[hoveredIdx].inAmt)}
              </span>
            )}
          </div>

          <div className="w-full overflow-x-auto">
            <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full min-w-[420px] h-56 select-none">
              {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                const y = padT + plotH * (1 - t);
                const labelVal = Math.round(chartMax * t);
                return (
                  <g key={t}>
                    <line x1={padL} y1={y} x2={svgW - padR} y2={y} stroke="#eef2f6" strokeWidth="1" />
                    <text x={padL - 6} y={y + 3} textAnchor="end" fontSize="10" fill="#94a3b8">
                      {chartMode === 'amount' && labelVal >= 1000
                        ? `${Math.round(labelVal / 1000)}k`
                        : labelVal}
                    </text>
                  </g>
                );
              })}

              {trendSeries.length > 1 && (
                <>
                  <polyline
                    fill="none"
                    stroke="#3b82f6"
                    strokeWidth="2.5"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    points={outPoints}
                  />
                  <polyline
                    fill="none"
                    stroke="#f59e0b"
                    strokeWidth="2.5"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    points={inPoints}
                  />
                </>
              )}

              {trendSeries.map((pt, i) => {
                const cx = getX(i);
                const outY = getY(chartMode === 'qty' ? pt.outQty : pt.outAmt);
                const inY = getY(chartMode === 'qty' ? pt.inQty : pt.inAmt);
                const showDate =
                  trendSeries.length <= 7 || i === 0 || i === trendSeries.length - 1 || i % 2 === 0;
                return (
                  <g
                    key={pt.date}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredIdx(i)}
                    onClick={() => setHoveredIdx(i)}
                  >
                    <circle cx={cx} cy={outY} r={hoveredIdx === i ? 5.5 : 3.5} fill="#3b82f6" stroke="#fff" strokeWidth="1.5" />
                    <circle cx={cx} cy={inY} r={hoveredIdx === i ? 5.5 : 3.5} fill="#f59e0b" stroke="#fff" strokeWidth="1.5" />
                    {showDate && (
                      <text x={cx} y={svgH - 10} textAnchor="middle" fontSize="10" fill="#64748b">
                        {pt.date.slice(5)}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
        </div>

        {/* Category Breakdown */}
        <div className="rounded-[17px] border border-[#e9eef4] bg-white p-5 shadow-[0_3px_14px_rgba(20,35,55,0.035)] space-y-3.5">
          <h3 className="m-0 text-base font-extrabold text-[#202938]">
            Category-wise Stock &amp; Movement
          </h3>
          <div className="space-y-3">
            {categorySummary.map((c) => {
              const totalStock = Math.max(1, s.totalUnits);
              const pct = Math.round((c.stockQty / totalStock) * 100);
              return (
                <div key={c.category} className="rounded-xl border border-[#eef2f6] bg-[#fafcff] p-3">
                  <div className="flex items-center justify-between text-xs font-bold text-[#1e293b]">
                    <span>{c.category}</span>
                    <span className="tabular-nums">{c.stockQty.toLocaleString('en-IN')} Units ({pct}%)</span>
                  </div>
                  <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#e2e8f0]">
                    <div
                      className="h-full rounded-full bg-[#347ee8]"
                      style={{ width: `${Math.max(pct, c.stockQty > 0 ? 4 : 0)}%` }}
                    />
                  </div>
                  <div className="mt-1.5 flex flex-wrap justify-between gap-2 text-[11px] text-[#64748b]">
                    <span>IN: +{c.inQty} ({formatINR(c.inAmt)})</span>
                    <span>OUT: -{c.outQty} ({formatINR(c.outAmt)})</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Top Moving Products & Party Ledger Summary */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="rounded-[17px] border border-[#e9eef4] bg-white p-5 shadow-[0_3px_14px_rgba(20,35,55,0.035)] space-y-3">
          <h3 className="m-0 text-base font-extrabold text-[#202938]">Top Moving Products</h3>
          <div className="overflow-auto rounded-xl border border-[#edf0f4]">
            <table className="w-full min-w-[460px] border-collapse text-left">
              <thead>
                <tr>
                  {['Product', 'Category', 'IN', 'OUT', 'Sales ₹'].map((h) => (
                    <th key={h} className="bg-[#f8fafc] px-3 py-2.5 text-[11px] font-bold uppercase tracking-wider text-[#7b8796]">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {topMovingProducts.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-sm text-[#7b8796]">
                      No movements in selected date range
                    </td>
                  </tr>
                ) : (
                  topMovingProducts.map((item) => (
                    <tr key={`${item.category}-${item.product}`} className="border-t border-[#f0f2f5]">
                      <td className="px-3 py-2.5 text-[13px] font-semibold">{item.product}</td>
                      <td className="px-3 py-2.5 text-[12px] text-[#64748b]">{item.category}</td>
                      <td className="px-3 py-2.5 text-[12px] font-bold text-[#15965b]">+{item.inQty}</td>
                      <td className="px-3 py-2.5 text-[12px] font-bold text-[#bd3f3f]">-{item.outQty}</td>
                      <td className="px-3 py-2.5 text-[12px] font-bold tabular-nums">{formatINR(item.outAmt)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-[17px] border border-[#e9eef4] bg-white p-5 shadow-[0_3px_14px_rgba(20,35,55,0.035)] space-y-3">
          <h3 className="m-0 text-base font-extrabold text-[#202938]">
            Customer &amp; Supplier Activity
          </h3>
          <div className="overflow-auto rounded-xl border border-[#edf0f4]">
            <table className="w-full min-w-[460px] border-collapse text-left">
              <thead>
                <tr>
                  {['Customer / Vendor', 'Bills', 'OUT Qty', 'Sales ₹', 'Pending ₹'].map((h) => (
                    <th key={h} className="bg-[#f8fafc] px-3 py-2.5 text-[11px] font-bold uppercase tracking-wider text-[#7b8796]">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {partySummary.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-sm text-[#7b8796]">
                      No customer or supplier transactions in selected period
                    </td>
                  </tr>
                ) : (
                  partySummary.map((p) => (
                    <tr key={p.party} className="border-t border-[#f0f2f5]">
                      <td className="px-3 py-2.5 text-[13px] font-semibold">{p.party}</td>
                      <td className="px-3 py-2.5 text-[12px] text-[#64748b]">{p.txCount}</td>
                      <td className="px-3 py-2.5 text-[12px] font-bold">{p.outQty}</td>
                      <td className="px-3 py-2.5 text-[12px] font-bold tabular-nums">{formatINR(p.outAmt)}</td>
                      <td className="px-3 py-2.5 text-[12px] font-bold tabular-nums text-[#7c3aed]">
                        {formatINR(p.pendingAmt)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};

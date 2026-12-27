import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  BLUEPRINT_LIMITS,
  BRANCHES,
  BranchFilter,
  BranchId,
  BranchStats,
  CompanyProfile,
  PageSizeOption,
  PaymentStatus,
  Product,
  StockHistoryEntry,
  UserProfile,
  VENDOR_TYPES,
  Vendor,
  VendorType,
  csvCell,
  getBranchLabel,
  getBranchShortLabel,
  todayISO,
} from '../types/inventory';
import {
  AutoBackupRecord,
  listDailyAutoBackups,
  saveDailyAutoBackup,
} from '../utils/autoBackup';
import {
  fetchAllCollectionChunked,
  fetchHistoryPage,
  fetchVendorsPage,
  findVendorByExactName,
  getBranchCountsOverview,
  normalizeStatsForToday,
} from '../services/firestoreQueries';
import { PaginationControls } from './PaginationControls';

export interface HistoryQuickFilter {
  type: '' | 'IN' | 'OUT';
  category: string;
  dateScope?: '' | 'today' | 'month' | 'custom';
  customFrom?: string;
  customTo?: string;
  payment?: '' | 'pending';
}

export interface BackupSnapshot {
  exportedAt?: string;
  branchScope?: string;
  products?: Product[];
  history?: StockHistoryEntry[];
  vendors?: Vendor[];
  companyProfile?: Partial<CompanyProfile>;
}

function useDebouncedValue<T>(value: T, delayMs = 300): T {
  const [debounced, setDebounced] = useState<T>(value);
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(t);
  }, [value, delayMs]);
  return debounced;
}

function triggerDownload(name: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

const HistoryRow = React.memo<{
  entry: StockHistoryEntry;
  isAdmin: boolean;
  onUpdatePaymentStatus?: (entry: StockHistoryEntry, status: PaymentStatus) => Promise<void>;
  onEditProductById?: (productId: string) => void;
  onDeleteHistory: (entry: StockHistoryEntry) => void;
}>(({ entry: x, isAdmin, onUpdatePaymentStatus, onEditProductById, onDeleteHistory }) => {
  const amt = Number(x.amount) || 0;
  const pStatus = x.paymentStatus || (amt > 0 ? 'Paid' : '');
  const canEditProd = isAdmin && Boolean(onEditProductById) && Boolean(x.productId);
  return (
    <tr className="border-t border-[#f0f2f5] transition-colors duration-150 hover:bg-[#f5f8fd]">
      <td className="px-3 py-3 text-[13px] whitespace-nowrap">{x.date}</td>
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
      <td className="px-3 py-3 text-[13px]">{x.category}</td>
      <td className="px-3 py-3 text-[13px] font-semibold">{x.product}</td>
      <td className="px-3 py-3 text-[13px] font-bold tabular-nums">{x.qty}</td>
      <td className="px-3 py-3 text-[13px] font-semibold tabular-nums whitespace-nowrap">
        {amt > 0 ? `₹ ${amt.toLocaleString('en-IN')}` : '—'}
      </td>
      <td className="px-3 py-3 text-[12px] whitespace-nowrap">
        {pStatus ? (
          <div className="flex items-center gap-1.5">
            <span
              className={`font-bold ${
                pStatus === 'Paid'
                  ? 'text-[#15965b]'
                  : pStatus === 'Partial'
                    ? 'text-[#b98208]'
                    : 'text-[#bd3f3f]'
              }`}
            >
              {pStatus}
            </span>
            {isAdmin && pStatus !== 'Paid' && onUpdatePaymentStatus && (
              <button
                type="button"
                onClick={() => onUpdatePaymentStatus(x, 'Paid')}
                className="rounded bg-[#e8fbf3] px-2 py-0.5 text-[10px] font-bold text-[#15965b] hover:bg-[#d3f7e7]"
              >
                Mark Paid
              </button>
            )}
          </div>
        ) : (
          '—'
        )}
      </td>
      <td className="px-3 py-3 text-[13px]">{x.party}</td>
      <td className="max-w-[260px] break-words px-3 py-3 text-[13px]">{x.details || '—'}</td>
      <td className="px-3 py-3 text-[13px]">{x.user}</td>
      <td className="px-3 py-3 text-[13px] whitespace-nowrap">
        {isAdmin ? (
          <div className="flex items-center gap-1.5">
            {canEditProd && onEditProductById && (
              <button
                type="button"
                onClick={() => onEditProductById(x.productId)}
                className="rounded-lg bg-[#eef5ff] px-2.5 py-1.5 text-xs font-bold text-[#2563eb] hover:bg-[#dbeafe]"
              >
                Edit
              </button>
            )}
            <button
              type="button"
              onClick={() => onDeleteHistory(x)}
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
  );
});
HistoryRow.displayName = 'HistoryRow';

export const HistoryPage: React.FC<{
  branch: BranchId;
  refreshTrigger?: number;
  isAdmin: boolean;
  quickFilter: HistoryQuickFilter;
  onChangeQuickFilter?: (next: HistoryQuickFilter) => void;
  onClearQuickFilter: () => void;
  onBackDashboard?: () => void;
  onUpdatePaymentStatus?: (entry: StockHistoryEntry, status: PaymentStatus) => Promise<void>;
  onEditProductById?: (productId: string) => void;
  onDeleteHistory: (entry: StockHistoryEntry) => void;
}> = ({
  branch,
  refreshTrigger = 0,
  isAdmin,
  quickFilter,
  onChangeQuickFilter,
  onClearQuickFilter,
  onBackDashboard,
  onUpdatePaymentStatus,
  onEditProductById,
  onDeleteHistory,
}) => {
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 300);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSizeOption>(20);
  const [rows, setRows] = useState<StockHistoryEntry[]>([]);
  const [totalItems, setTotalItems] = useState<number | null>(null);
  const [totalQty, setTotalQty] = useState<number | null>(null);
  const [totalAmt, setTotalAmt] = useState<number | null>(null);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [loading, setLoading] = useState(true);

  const cursorMapRef = useRef<Map<number, QueryDocumentSnapshot<DocumentData>>>(new Map());

  useEffect(() => {
    cursorMapRef.current.clear();
    setPage(1);
  }, [
    branch,
    quickFilter.type,
    quickFilter.category,
    quickFilter.dateScope,
    quickFilter.customFrom,
    quickFilter.customTo,
    quickFilter.payment,
    debouncedSearch,
    pageSize,
    refreshTrigger,
  ]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void fetchHistoryPage({
      branch,
      type: quickFilter.type,
      category: quickFilter.category,
      dateScope: quickFilter.dateScope,
      customFrom: quickFilter.customFrom,
      customTo: quickFilter.customTo,
      payment: quickFilter.payment,
      search: debouncedSearch,
      page,
      pageSize,
      cursorMap: cursorMapRef.current,
    })
      .then((res) => {
        if (cancelled) return;
        setRows(res.items);
        setTotalItems(res.totalCount);
        setTotalQty(res.totalQty ?? null);
        setTotalAmt(res.totalAmount ?? null);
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
  }, [
    branch,
    quickFilter.type,
    quickFilter.category,
    quickFilter.dateScope,
    quickFilter.customFrom,
    quickFilter.customTo,
    quickFilter.payment,
    debouncedSearch,
    page,
    pageSize,
    refreshTrigger,
  ]);

  const hasActiveFilter = Boolean(
    quickFilter.type || quickFilter.category || quickFilter.dateScope || quickFilter.payment
  );

  const customRangeHeadingSuffix =
    quickFilter.dateScope === 'custom' && (quickFilter.customFrom || quickFilter.customTo)
      ? ` (${quickFilter.customFrom || 'Start'} to ${quickFilter.customTo || 'Today'})`
      : '';

  const pageHeading =
    quickFilter.payment === 'pending'
      ? 'Pending & Partial Payments'
      : quickFilter.dateScope === 'today' && quickFilter.type === 'OUT'
        ? "Today's Sales (Outward) Details"
        : quickFilter.dateScope === 'today' && quickFilter.type === 'IN'
          ? "Today's Purchase (Inward) Details"
          : quickFilter.dateScope === 'month' && quickFilter.type === 'OUT'
            ? 'Monthly Sales (Outward) Details'
            : quickFilter.dateScope === 'month' && quickFilter.type === 'IN'
              ? 'Monthly Purchase (Inward) Details'
              : quickFilter.dateScope === 'custom' && quickFilter.type === 'OUT'
                ? `Custom Sales (Outward)${customRangeHeadingSuffix}`
                : quickFilter.dateScope === 'custom' && quickFilter.type === 'IN'
                  ? `Custom Purchase (Inward)${customRangeHeadingSuffix}`
                  : quickFilter.category
                    ? `${quickFilter.category} — ${quickFilter.type === 'IN' ? 'Inward' : quickFilter.type === 'OUT' ? 'Outward' : 'All'} History`
                    : 'Stock Transaction History';

  const displayCount = totalItems ?? rows.length;
  const pageQty = rows.reduce((s, x) => s + (Number(x.qty) || 0), 0);
  const shownQty = totalQty !== null ? totalQty : pageQty;

  return (
    <div className="rounded-[17px] border border-[#e9eef4] bg-white p-5 shadow-[0_3px_14px_rgba(20,35,55,0.035)] space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="m-0 text-xl font-extrabold text-[#202938]">{pageHeading}</h2>
          <p className="m-0 mt-0.5 text-xs text-[#7b8796]">
            {getBranchLabel(branch)} · {displayCount.toLocaleString('en-IN')} record
            {displayCount === 1 ? '' : 's'} · Total Qty: {shownQty.toLocaleString('en-IN')}
            {totalAmt !== null && totalAmt > 0
              ? ` · Total Value: ₹ ${Math.round(totalAmt).toLocaleString('en-IN')}`
              : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search product, party, serial, date..."
            className="w-full sm:w-[250px] rounded-[11px] border border-[#dfe5ed] px-3 py-2 text-sm focus:border-[#6da0ef] focus:outline-none"
          />
          {onBackDashboard && (
            <button
              type="button"
              onClick={onBackDashboard}
              className="rounded-lg bg-[#e9eef7] px-3 py-2 text-xs font-bold text-[#26364b] hover:bg-[#dce4f2]"
            >
              ← Back to Dashboard
            </button>
          )}
        </div>
      </div>

      {/* Interactive Quick Filter Bar */}
      {onChangeQuickFilter && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[#edf1f7] bg-[#f8fafc] p-2.5">
          <button
            type="button"
            onClick={onClearQuickFilter}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              !hasActiveFilter
                ? 'bg-[#1e293b] text-white shadow-xs'
                : 'bg-white text-[#475569] border border-[#e2e8f0] hover:bg-[#f1f5f9]'
            }`}
          >
            All Transactions
          </button>
          <button
            type="button"
            onClick={() =>
              onChangeQuickFilter({
                ...quickFilter,
                dateScope: quickFilter.dateScope === 'today' ? '' : 'today',
              })
            }
            className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              quickFilter.dateScope === 'today'
                ? 'bg-[#2563eb] text-white shadow-xs'
                : 'bg-white text-[#475569] border border-[#e2e8f0] hover:bg-[#eff6ff]'
            }`}
          >
            Today
          </button>
          <button
            type="button"
            onClick={() =>
              onChangeQuickFilter({
                ...quickFilter,
                dateScope: quickFilter.dateScope === 'month' ? '' : 'month',
              })
            }
            className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              quickFilter.dateScope === 'month'
                ? 'bg-[#0d9488] text-white shadow-xs'
                : 'bg-white text-[#475569] border border-[#e2e8f0] hover:bg-[#f0fdfa]'
            }`}
          >
            This Month
          </button>
          <button
            type="button"
            onClick={() =>
              onChangeQuickFilter({
                ...quickFilter,
                type: quickFilter.type === 'OUT' ? '' : 'OUT',
              })
            }
            className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              quickFilter.type === 'OUT'
                ? 'bg-[#bd3f3f] text-white shadow-xs'
                : 'bg-white text-[#475569] border border-[#e2e8f0] hover:bg-[#fff0f0]'
            }`}
          >
            Sales (OUT)
          </button>
          <button
            type="button"
            onClick={() =>
              onChangeQuickFilter({
                ...quickFilter,
                type: quickFilter.type === 'IN' ? '' : 'IN',
              })
            }
            className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              quickFilter.type === 'IN'
                ? 'bg-[#15965b] text-white shadow-xs'
                : 'bg-white text-[#475569] border border-[#e2e8f0] hover:bg-[#e8fbf3]'
            }`}
          >
            Purchase (IN)
          </button>
          <button
            type="button"
            onClick={() =>
              onChangeQuickFilter({
                ...quickFilter,
                payment: quickFilter.payment === 'pending' ? '' : 'pending',
              })
            }
            className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              quickFilter.payment === 'pending'
                ? 'bg-[#7c3aed] text-white shadow-xs'
                : 'bg-white text-[#475569] border border-[#e2e8f0] hover:bg-[#f5f3ff]'
            }`}
          >
            Pending Payments
          </button>
          {quickFilter.category && (
            <button
              type="button"
              onClick={() => onChangeQuickFilter({ ...quickFilter, category: '' })}
              className="rounded-lg bg-[#e9eef7] px-2.5 py-1.5 text-xs font-bold text-[#26364b]"
            >
              Category: {quickFilter.category} ✕
            </button>
          )}
        </div>
      )}

      <div className="rounded-xl bg-[#eef5ff] p-3 text-[12.5px] text-[#315d96]">
        Editing a product automatically updates its name, brand, category, and branch across Stock History as well. Delete removes only the selected history row without changing stock quantity.
      </div>

      <div className="overflow-auto rounded-xl border border-[#edf0f4]">
        <table className="w-full min-w-[1040px] border-collapse text-left">
          <thead>
            <tr>
              {[
                'Date',
                'Branch',
                'Type',
                'Category',
                'Product',
                'Qty',
                'Amount ₹',
                'Payment',
                'Vendor / Customer',
                'Details',
                'User',
                'Action',
              ].map((h) => (
                <th key={h} className="bg-[#f8fafc] px-3 py-3 text-[11px] font-bold uppercase tracking-wider text-[#7b8796]">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading && rows.length === 0 ? (
              <tr>
                <td colSpan={12} className="px-4 py-8 text-center text-sm text-[#7b8796]">
                  Loading transaction history…
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={12} className="px-4 py-7 text-center text-sm text-[#7b8796]">
                  No records found
                </td>
              </tr>
            ) : (
              rows.map((x) => (
                <HistoryRow
                  key={x.id}
                  entry={x}
                  isAdmin={isAdmin}
                  onUpdatePaymentStatus={onUpdatePaymentStatus}
                  onEditProductById={onEditProductById}
                  onDeleteHistory={onDeleteHistory}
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

const VendorRow = React.memo<{
  vendor: Vendor;
  isAdmin: boolean;
  onDeleteVendor: (v: Vendor) => void;
}>(({ vendor: v, isAdmin, onDeleteVendor }) => (
  <tr className="border-t border-[#f0f2f5] transition-colors duration-150 hover:bg-[#f5f8fd]">
    <td className="px-3 py-3 text-[12px] font-semibold text-[#315d96] whitespace-nowrap">
      {getBranchShortLabel(v.branch)}
    </td>
    <td className="px-3 py-3 text-[13px] font-medium">{v.name}</td>
    <td className="px-3 py-3 text-[13px]">{v.phone || '—'}</td>
    <td className="px-3 py-3 text-[13px]">{v.type}</td>
    <td className="px-3 py-3 text-[13px]">
      {isAdmin ? (
        <button
          type="button"
          onClick={() => onDeleteVendor(v)}
          className="rounded-lg bg-[#fff0f0] px-2.5 py-1.5 text-xs font-bold text-[#c03939]"
        >
          Delete
        </button>
      ) : (
        '—'
      )}
    </td>
  </tr>
));
VendorRow.displayName = 'VendorRow';

export const VendorsPage: React.FC<{
  branch: BranchId;
  refreshTrigger?: number;
  isAdmin: boolean;
  defaultBranch: BranchId;
  onAddVendor: (name: string, phone: string, type: VendorType, branch: BranchId) => Promise<void>;
  onDeleteVendor: (vendor: Vendor) => void;
  onNotify: (msg: string) => void;
}> = ({ refreshTrigger = 0, isAdmin, defaultBranch, onAddVendor, onDeleteVendor, onNotify }) => {
  const [branch, setBranch] = useState<BranchId>(defaultBranch);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [type, setType] = useState<VendorType>('Vendor');
  const [saving, setSaving] = useState(false);

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 300);
  const [typeFilter, setTypeFilter] = useState<'' | VendorType>('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSizeOption>(20);
  const [rows, setRows] = useState<Vendor[]>([]);
  const [totalItems, setTotalItems] = useState<number | null>(null);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [loading, setLoading] = useState(true);
  const cursorMapRef = useRef<Map<number, QueryDocumentSnapshot<DocumentData>>>(new Map());

  useEffect(() => {
    setBranch(defaultBranch);
  }, [defaultBranch]);

  useEffect(() => {
    cursorMapRef.current.clear();
    setPage(1);
  }, [defaultBranch, typeFilter, debouncedSearch, pageSize, refreshTrigger]);

  const loadVendorsPage = useCallback(() => {
    let cancelled = false;
    setLoading(true);
    void fetchVendorsPage({
      branch: defaultBranch,
      type: typeFilter,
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
  }, [defaultBranch, typeFilter, debouncedSearch, page, pageSize]);

  useEffect(() => {
    return loadVendorsPage();
  }, [loadVendorsPage, refreshTrigger]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) {
      onNotify('Only Admin can add, edit, or delete records');
      return;
    }
    const cleanName = name.trim();
    if (!cleanName) return;
    setSaving(true);
    try {
      const duplicate = await findVendorByExactName(branch, cleanName);
      if (duplicate) {
        onNotify(`Vendor already exists in ${getBranchLabel(branch)}`);
        return;
      }
      await onAddVendor(
        cleanName.slice(0, BLUEPRINT_LIMITS.VENDOR_NAME_MAX),
        phone.trim().slice(0, BLUEPRINT_LIMITS.VENDOR_PHONE_MAX),
        type,
        branch
      );
      setName('');
      setPhone('');
      setType('Vendor');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-[17px] border border-[#e9eef4] bg-white p-5 shadow-[0_3px_14px_rgba(20,35,55,0.035)]">
        {!isAdmin && (
          <div className="mb-3 rounded-xl bg-[#eef5ff] p-3.5 text-[13px] text-[#315d96]">
            Staff accounts cannot add, edit, or delete vendors.
          </div>
        )}
        <h2 className="mb-4 text-xl font-extrabold text-[#202938]">Vendor / Customer Directory</h2>
        <form onSubmit={handleSubmit}>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">Branch *</label>
              <select
                value={branch}
                onChange={(e) => setBranch(e.target.value as BranchId)}
                className="w-full rounded-[11px] border border-[#dfe5ed] bg-white px-3 py-2.5 text-sm"
              >
                {BRANCHES.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">Name *</label>
              <input
                required
                maxLength={BLUEPRINT_LIMITS.VENDOR_NAME_MAX}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">Phone</label>
              <input
                type="tel"
                maxLength={BLUEPRINT_LIMITS.VENDOR_PHONE_MAX}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">Type</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as VendorType)}
                className="w-full rounded-[11px] border border-[#dfe5ed] bg-white px-3 py-2.5 text-sm"
              >
                {VENDOR_TYPES.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </div>
          </div>
          {isAdmin && (
            <div className="mt-4">
              <button
                type="submit"
                disabled={saving}
                className="rounded-[10px] bg-[#347ee8] px-4 py-2.5 text-sm font-bold text-white shadow"
              >
                {saving ? 'Adding…' : 'Add Vendor'}
              </button>
            </div>
          )}
        </form>
      </div>

      <div className="rounded-[17px] border border-[#e9eef4] bg-white p-5 shadow-[0_3px_14px_rgba(20,35,55,0.035)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setTypeFilter('')}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                typeFilter === '' ? 'bg-[#1b3044] text-white' : 'bg-[#f1f5f9] text-[#475569]'
              }`}
            >
              All ({totalItems ?? rows.length})
            </button>
            {VENDOR_TYPES.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTypeFilter(t)}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                  typeFilter === t ? 'bg-[#2563eb] text-white' : 'bg-[#f1f5f9] text-[#475569]'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search vendor, customer, phone..."
            className="w-full sm:w-64 rounded-[10px] border border-[#dfe5ed] px-3 py-2 text-sm"
          />
        </div>

        <div className="overflow-auto rounded-xl border border-[#edf0f4]">
          <table className="w-full min-w-[660px] border-collapse text-left">
            <thead>
              <tr>
                {['Branch', 'Name', 'Phone', 'Type', 'Action'].map((h) => (
                  <th key={h} className="bg-[#f8fafc] px-3 py-3 text-[11px] font-bold uppercase tracking-wider text-[#7b8796]">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading && rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-sm text-[#7b8796]">
                    Loading vendors &amp; customers…
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-sm text-[#7b8796]">
                    No records found
                  </td>
                </tr>
              ) : (
                rows.map((v) => (
                  <VendorRow
                    key={v.id}
                    vendor={v}
                    isAdmin={isAdmin}
                    onDeleteVendor={onDeleteVendor}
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

export const ExportPage: React.FC<{
  branch: BranchId;
  branchStats: BranchStats;
  refreshTrigger?: number;
  users: UserProfile[];
  company?: CompanyProfile;
  adminMobile: string;
  isAdmin?: boolean;
  branchFilter?: BranchFilter;
  syncingLegacy?: boolean;
  onSyncLegacyData?: () => Promise<void>;
  onRestoreBackup?: (snapshot: BackupSnapshot, mode: 'merge' | 'replace') => Promise<void>;
  onNotify: (msg: string) => void;
}> = ({
  branch,
  branchStats,
  refreshTrigger = 0,
  users,
  company,
  adminMobile,
  isAdmin = false,
  branchFilter = 'all',
  syncingLegacy = false,
  onSyncLegacyData,
  onRestoreBackup,
  onNotify,
}) => {
  const scopeLabel =
    branchFilter === 'all' ? 'All Branches (Gursahaiganj & Kanpur)' : getBranchLabel(branchFilter);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [parsedBackup, setParsedBackup] = useState<BackupSnapshot | null>(null);
  const [backupFileName, setBackupFileName] = useState('');
  const [restoring, setRestoring] = useState(false);
  const [lastBackupAt, setLastBackupAt] = useState<string>(() =>
    typeof window !== 'undefined' ? window.localStorage.getItem('ae_last_backup_at') || '' : ''
  );
  const [autoSnapshots, setAutoSnapshots] = useState<AutoBackupRecord[]>([]);
  const [capturingSnapshot, setCapturingSnapshot] = useState(false);
  const [exportProgress, setExportProgress] = useState<string>('');

  const s = useMemo(() => normalizeStatsForToday(branchStats, branch), [branchStats, branch]);
  const [counts, setCounts] = useState({
    branchProducts: s.totalProducts,
    branchHistory: 0,
    branchVendors: 0,
    allProducts: s.totalProducts,
  });

  useEffect(() => {
    let cancelled = false;
    void listDailyAutoBackups().then((snaps) => {
      if (!cancelled) setAutoSnapshots(snaps);
    });
    void getBranchCountsOverview(branch)
      .then((res) => {
        if (!cancelled) setCounts(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [branch, refreshTrigger]);

  const handleCaptureAutoSnapshotNow = async () => {
    setCapturingSnapshot(true);
    setExportProgress('Loading cloud records for snapshot…');
    try {
      const [allProducts, allHistory, allVendors] = await Promise.all([
        fetchAllCollectionChunked<Product>({
          collectionName: 'products',
          onChunkProgress: (n) => setExportProgress(`Loaded ${n} products…`),
        }),
        fetchAllCollectionChunked<StockHistoryEntry>({
          collectionName: 'history',
          onChunkProgress: (n) => setExportProgress(`Loaded ${n} transactions…`),
        }),
        fetchAllCollectionChunked<Vendor>({ collectionName: 'vendors' }),
      ]);
      const rec = await saveDailyAutoBackup({
        dateKey: todayISO(),
        products: allProducts,
        history: allHistory,
        vendors: allVendors,
        company: company || {
          name: 'Ajeet Electronics',
          address: '',
          gst: '',
          email: '',
          phone: '',
          website: '',
          adminMobile,
        },
        users,
        adminMobile,
      });
      if (rec) {
        setAutoSnapshots(await listDailyAutoBackups());
        onNotify('Automatic cloud snapshot updated for today');
      }
    } finally {
      setCapturingSnapshot(false);
      setExportProgress('');
    }
  };

  const exportCSV = async (kind: 'products' | 'history' | 'vendors') => {
    setExportProgress(`Exporting ${kind} from cloud…`);
    try {
      let rows: unknown[][] = [];
      let filename = '';
      if (kind === 'products') {
        filename = 'solar_inventory_products.csv';
        const list = await fetchAllCollectionChunked<Product>({
          collectionName: 'products',
          branch,
          onChunkProgress: (n) => setExportProgress(`Fetched ${n} products…`),
        });
        rows = [
          ['Branch', 'Category', 'Brand', 'Model', 'Specification', 'Available Quantity', 'Unit Serial Numbers'],
          ...list.map((p) => [
            getBranchLabel(p.branch),
            p.category,
            p.brand,
            p.model,
            p.spec,
            p.qty,
            (p.serials || []).join(' | '),
          ]),
        ];
      } else if (kind === 'history') {
        filename = 'solar_inventory_transactions.csv';
        const list = await fetchAllCollectionChunked<StockHistoryEntry>({
          collectionName: 'history',
          branch,
          onChunkProgress: (n) => setExportProgress(`Fetched ${n} transactions…`),
        });
        rows = [
          [
            'Branch',
            'Date',
            'Transaction Type',
            'Category',
            'Product',
            'Quantity',
            'Amount INR',
            'Payment Status',
            'Vendor or Customer',
            'Details',
            'Recorded By',
          ],
          ...list.map((x) => [
            getBranchLabel(x.branch),
            x.date,
            x.type,
            x.category,
            x.product,
            x.qty,
            x.amount || 0,
            x.paymentStatus || '',
            x.party,
            x.details,
            x.user,
          ]),
        ];
      } else {
        filename = 'solar_inventory_vendors.csv';
        const list = await fetchAllCollectionChunked<Vendor>({
          collectionName: 'vendors',
          branch,
          onChunkProgress: (n) => setExportProgress(`Fetched ${n} parties…`),
        });
        rows = [
          ['Branch', 'Name', 'Phone', 'Type'],
          ...list.map((v) => [getBranchLabel(v.branch), v.name, v.phone, v.type]),
        ];
      }

      const csvContent = '\ufeff' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
      triggerDownload(filename, csvContent, 'text/csv;charset=utf-8');
      onNotify('Excel-compatible CSV exported');
    } finally {
      setExportProgress('');
    }
  };

  const exportBackup = async (fullWorkspace = true) => {
    setExportProgress(fullWorkspace ? 'Downloading full cloud backup…' : 'Downloading branch backup…');
    try {
      const targetBranch = fullWorkspace ? undefined : branch;
      const [prodList, histList, vndList] = await Promise.all([
        fetchAllCollectionChunked<Product>({
          collectionName: 'products',
          branch: targetBranch,
          onChunkProgress: (n) => setExportProgress(`Backup products: ${n}…`),
        }),
        fetchAllCollectionChunked<StockHistoryEntry>({
          collectionName: 'history',
          branch: targetBranch,
          onChunkProgress: (n) => setExportProgress(`Backup transactions: ${n}…`),
        }),
        fetchAllCollectionChunked<Vendor>({
          collectionName: 'vendors',
          branch: targetBranch,
        }),
      ]);

      const exportedAt = new Date().toISOString();
      const data = {
        version: 2,
        exportedAt,
        branchScope: fullWorkspace ? 'All Branches (Gursahaiganj & Kanpur)' : scopeLabel,
        products: prodList,
        history: histList,
        vendors: vndList,
        companyProfile: company,
        users: users.map((u) => ({ name: u.name, email: u.email, mobile: u.mobile, role: u.role })),
        adminMobile,
      };
      const stamp = exportedAt.slice(0, 10);
      triggerDownload(
        `ajeet_electronics_backup_${stamp}.json`,
        JSON.stringify(data, null, 2),
        'application/json'
      );
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('ae_last_backup_at', exportedAt);
      }
      setLastBackupAt(exportedAt);
      onNotify('Full backup JSON downloaded');
    } finally {
      setExportProgress('');
    }
  };

  const handleSelectBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) {
      setParsedBackup(null);
      setBackupFileName('');
      return;
    }
    try {
      const text = await file.text();
      const json = JSON.parse(text) as BackupSnapshot;
      if (!json || (!Array.isArray(json.products) && !Array.isArray(json.history) && !Array.isArray(json.vendors))) {
        onNotify('Invalid backup file format. Please choose a valid Ajeet Electronics JSON backup.');
        setParsedBackup(null);
        return;
      }
      setParsedBackup(json);
      setBackupFileName(file.name);
    } catch {
      onNotify('Backup JSON file read nahi ho payi.');
      setParsedBackup(null);
    }
  };

  const handleRestoreClick = async (mode: 'merge' | 'replace') => {
    if (!parsedBackup || !onRestoreBackup) return;
    setRestoring(true);
    try {
      await onRestoreBackup(parsedBackup, mode);
      if (mode === 'merge') {
        setParsedBackup(null);
        setBackupFileName('');
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Backup & Restore Card */}
      <div className="rounded-[17px] border border-[#e9eef4] bg-white p-5 shadow-[0_3px_14px_rgba(20,35,55,0.035)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="m-0 text-xl font-extrabold text-[#202938]">Cloud Backup &amp; Restore</h2>
            <p className="m-0 mt-0.5 text-xs text-[#64748b]">
              Download a full cloud snapshot of inventory, serial numbers, transactions &amp; vendors, or restore from a saved backup file.
            </p>
          </div>
          {lastBackupAt && (
            <span className="text-xs font-semibold text-[#15965b]">
              Last backup: {new Date(lastBackupAt).toLocaleString()}
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-3">
            <div className="text-[11px] font-bold uppercase text-[#64748b]">Products ({scopeLabel.split(' ')[0]})</div>
            <div className="mt-0.5 text-xl font-extrabold text-[#1e293b]">
              {counts.branchProducts.toLocaleString('en-IN')}
            </div>
          </div>
          <div className="rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-3">
            <div className="text-[11px] font-bold uppercase text-[#64748b]">Transactions</div>
            <div className="mt-0.5 text-xl font-extrabold text-[#1e293b]">
              {counts.branchHistory.toLocaleString('en-IN')}
            </div>
          </div>
          <div className="rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-3">
            <div className="text-[11px] font-bold uppercase text-[#64748b]">Vendors / Customers</div>
            <div className="mt-0.5 text-xl font-extrabold text-[#1e293b]">
              {counts.branchVendors.toLocaleString('en-IN')}
            </div>
          </div>
          <div className="rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-3">
            <div className="text-[11px] font-bold uppercase text-[#64748b]">All Branches Total</div>
            <div className="mt-0.5 text-xl font-extrabold text-[#347ee8]">
              {counts.allProducts.toLocaleString('en-IN')} SKUs
            </div>
          </div>
        </div>

        {exportProgress && (
          <div className="rounded-xl border border-[#cfe0fa] bg-[#eef5ff] px-3.5 py-2 text-xs font-bold text-[#1d4ed8]">
            {exportProgress}
          </div>
        )}

        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            disabled={Boolean(exportProgress)}
            onClick={() => void exportBackup(true)}
            className="rounded-[10px] bg-[#111c2b] px-4 py-2.5 text-sm font-bold text-white shadow hover:bg-[#1e314b] disabled:opacity-60"
          >
            Download Full Cloud Backup (.json)
          </button>
          <button
            type="button"
            disabled={Boolean(exportProgress)}
            onClick={() => void exportBackup(false)}
            className="rounded-[10px] bg-[#eef2fa] px-4 py-2.5 text-sm font-bold text-[#26364b] hover:bg-[#dfe7f6] disabled:opacity-60"
          >
            Download Current Branch Backup ({getBranchShortLabel(branchFilter === 'all' ? 'gursahaiganj' : branchFilter)})
          </button>
          <button
            type="button"
            disabled={capturingSnapshot || Boolean(exportProgress)}
            onClick={handleCaptureAutoSnapshotNow}
            className="rounded-[10px] border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60"
          >
            {capturingSnapshot ? 'Saving Snapshot…' : 'Save Auto-Snapshot Now'}
          </button>
          {isAdmin && onSyncLegacyData && (
            <button
              type="button"
              disabled={syncingLegacy}
              onClick={onSyncLegacyData}
              className="rounded-[10px] border border-[#cfe0fa] bg-[#eff6ff] px-4 py-2.5 text-sm font-bold text-[#1d4ed8] hover:bg-[#dbeafe] disabled:opacity-60"
            >
              {syncingLegacy ? 'Syncing Search Index & Stats…' : 'Sync Search Index & Dashboard Stats'}
            </button>
          )}
        </div>

        {/* Automatic Daily Cloud Snapshots */}
        <div className="rounded-xl border border-[#dbe7fa] bg-[#f8fbff] p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="m-0 text-sm font-extrabold text-[#1e3a8a]">
                Automatic Daily Cloud Snapshots (Last 7 Days)
              </h3>
              <p className="m-0 text-xs text-[#64748b]">
                Stores point-in-time inventory recovery snapshots without slowing daily login.
              </p>
            </div>
            <span className="rounded-lg bg-emerald-100 px-2.5 py-1 text-[11px] font-bold text-emerald-800">
              Auto-Sync Active
            </span>
          </div>
          {autoSnapshots.length === 0 ? (
            <div className="text-xs text-[#64748b]">
              Click &ldquo;Save Auto-Snapshot Now&rdquo; to save today&apos;s snapshot on demand (datasets &le; 500 SKUs also auto-snapshot daily).
            </div>
          ) : (
            <div className="divide-y divide-[#e2e8f0] rounded-lg border border-[#e2e8f0] bg-white">
              {autoSnapshots.map((snap) => (
                <div
                  key={snap.dateKey}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-extrabold text-[#0f172a]">{snap.dateKey}</span>
                    <span className="ml-2 text-[#64748b]">
                      {snap.productsCount} SKUs · {snap.historyCount} Tx · {snap.vendorsCount} Parties
                    </span>
                    <span className="ml-2 text-[11px] text-[#94a3b8]">
                      ({new Date(snap.createdAt).toLocaleTimeString()})
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        triggerDownload(
                          `ajeet_electronics_auto_${snap.dateKey}.json`,
                          JSON.stringify(snap.snapshot, null, 2),
                          'application/json'
                        );
                        onNotify(`Auto backup for ${snap.dateKey} downloaded`);
                      }}
                      className="rounded-md bg-[#eef2fa] px-2.5 py-1 font-bold text-[#26364b] hover:bg-[#dce4f2]"
                    >
                      Download JSON
                    </button>
                    {isAdmin && onRestoreBackup && (
                      <button
                        type="button"
                        onClick={() => {
                          setParsedBackup(snap.snapshot);
                          setBackupFileName(`Auto Snapshot (${snap.dateKey})`);
                          onNotify(`Loaded snapshot ${snap.dateKey} into Restore Preview below`);
                        }}
                        className="rounded-md bg-[#eff6ff] px-2.5 py-1 font-bold text-[#2563eb] hover:bg-[#dbeafe]"
                      >
                        Load for Restore
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="border-t border-[#eef2f6] pt-4">
          <h3 className="m-0 mb-2 text-base font-bold text-[#202938]">Restore from Backup File</h3>
          {!isAdmin ? (
            <div className="rounded-xl bg-[#fff8e5] p-3.5 text-[13px] text-[#926800]">
              Only Administrator accounts can restore cloud backups.
            </div>
          ) : (
            <div className="rounded-[14px] border border-dashed border-[#9aa9bd] bg-[#f7f9fc] p-4 space-y-3">
              <p className="m-0 text-xs text-[#475569]">
                Select a previously downloaded <code>.json</code> backup file to preview and restore products, stock serials, transactions, and vendors into Firebase Cloud.
              </p>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleSelectBackupFile}
                className="max-w-full text-xs text-[#334155]"
              />

              {parsedBackup && (
                <div className="rounded-xl border border-[#cfe0fa] bg-white p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-sm font-bold text-[#1e293b]">
                      Backup Preview: {backupFileName}
                    </div>
                    <span className="text-xs text-[#64748b]">
                      Exported:{' '}
                      {parsedBackup.exportedAt
                        ? new Date(parsedBackup.exportedAt).toLocaleString()
                        : 'Unknown date'}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-4 text-xs font-semibold text-[#334155]">
                    <span>Products: {(parsedBackup.products || []).length}</span>
                    <span>·</span>
                    <span>History: {(parsedBackup.history || []).length}</span>
                    <span>·</span>
                    <span>Vendors: {(parsedBackup.vendors || []).length}</span>
                    {parsedBackup.companyProfile && (
                      <>
                        <span>·</span>
                        <span>Company Profile included</span>
                      </>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      disabled={restoring}
                      onClick={() => handleRestoreClick('merge')}
                      className="rounded-[10px] bg-[#347ee8] px-4 py-2 text-xs font-bold text-white shadow hover:bg-[#276ad1] disabled:opacity-60"
                    >
                      {restoring ? 'Restoring…' : 'Merge / Restore Missing & Updated'}
                    </button>
                    <button
                      type="button"
                      disabled={restoring}
                      onClick={() => handleRestoreClick('replace')}
                      className="rounded-[10px] border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-60"
                    >
                      Full Replace Restore
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Excel CSV Export Card */}
      <div className="rounded-[17px] border border-[#e9eef4] bg-white p-5 shadow-[0_3px_14px_rgba(20,35,55,0.035)]">
        <h2 className="mb-3 text-xl font-extrabold text-[#202938]">Export Data to Excel (CSV)</h2>
        <div className="mb-4 rounded-xl bg-[#eef5ff] p-3.5 text-[13px] text-[#315d96]">
          Download CSV files for <strong>{scopeLabel}</strong> that open directly in Microsoft Excel, Google Sheets, and other spreadsheet applications.
        </div>
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            disabled={Boolean(exportProgress)}
            onClick={() => void exportCSV('products')}
            className="rounded-[10px] bg-[#347ee8] px-4 py-2.5 text-sm font-bold text-white shadow disabled:opacity-60"
          >
            Export Products CSV
          </button>
          <button
            type="button"
            disabled={Boolean(exportProgress)}
            onClick={() => void exportCSV('history')}
            className="rounded-[10px] bg-[#347ee8] px-4 py-2.5 text-sm font-bold text-white shadow disabled:opacity-60"
          >
            Export Transaction History CSV
          </button>
          <button
            type="button"
            disabled={Boolean(exportProgress)}
            onClick={() => void exportCSV('vendors')}
            className="rounded-[10px] bg-[#347ee8] px-4 py-2.5 text-sm font-bold text-white shadow disabled:opacity-60"
          >
            Export Vendors CSV
          </button>
        </div>
      </div>
    </div>
  );
};

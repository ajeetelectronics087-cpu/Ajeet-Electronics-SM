import React, { useEffect, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  BLUEPRINT_LIMITS,
  BranchId,
  CATEGORIES,
  PaymentStatus,
  Product,
  ProductCategory,
  Vendor,
  buildProductKey,
  buildProductLabel,
  clampStr,
  getBranchLabel,
  normalizeBranch,
  normalizeSpecForMatch,
  todayISO,
} from '../types/inventory';
import { formatFirestoreWriteError } from '../firebase';
import { DEFAULT_APP_SETTINGS, getBrandsForCategory } from '../types/settings';
import {
  fetchBranchCategoryProducts,
  findProductByKey,
  findProductForInwardAggregation,
  searchBranchVendors,
  searchInStockProducts,
} from '../services/firestoreQueries';

export interface InwardPayload {
  branch: BranchId;
  category: ProductCategory;
  brand: string;
  model: string;
  spec: string;
  qty: number;
  vendor: string;
  date: string;
  invoice: string;
  serials: string[];
  replacement: boolean;
  isBulk?: boolean;
  remarks?: string;
  amount?: number;
  paymentStatus?: PaymentStatus;
  targetProductId?: string;
}

export interface OutwardPayload {
  productId: string;
  branch?: BranchId;
  qty: number;
  vendor: string;
  date: string;
  ref: string;
  serials: string[];
  serialsOptional?: boolean;
  replacement: boolean;
  oldBattery: string;
  remarks: string;
  amount?: number;
  paymentStatus?: PaymentStatus;
}

export interface OutwardLineItem {
  productId: string;
  branch?: BranchId;
  qty: number;
  serials: string[];
  serialsOptional: boolean;
  replacement: boolean;
  oldBattery: string;
  amount?: number;
}

export interface OutwardBatchPayload {
  vendor: string;
  date: string;
  ref: string;
  paymentStatus: PaymentStatus;
  remarks: string;
  items: OutwardLineItem[];
}

function useDebouncedValue<T>(value: T, delayMs = 250): T {
  const [debounced, setDebounced] = useState<T>(value);
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(t);
  }, [value, delayMs]);
  return debounced;
}

function downloadBulkTemplate() {
  const today = todayISO();
  const rows = [
    ['Branch', 'Category', 'Brand', 'Model', 'Specification', 'Quantity', 'Party', 'Date', 'Reference', 'Serials', 'Remarks'],
    ['Gursahaiganj', 'Inverter', 'Luminous', 'NXG', '3 kW', 5, 'ABC Supplier', today, 'INV-001', '', ''],
    [
      'Kanpur',
      'Battery',
      'Exide',
      'Tubular',
      '150 Ah',
      10,
      'ABC Supplier',
      today,
      'INV-002',
      'BAT001;BAT002;BAT003;BAT004;BAT005;BAT006;BAT007;BAT008;BAT009;BAT010',
      '',
    ],
  ];
  const csv = rows
    .map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))
    .join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'Ajeet_Bulk_Stock_Template.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

async function parseBulkRows(file: File): Promise<Record<string, unknown>[]> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const firstSheet = wb.SheetNames[0];
  if (!firstSheet) return [];
  return XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[firstSheet], { defval: '' });
}

const PartyDropdownPicker: React.FC<{
  branch: BranchId;
  value: string;
  onChange: (value: string) => void;
  refreshTrigger?: number;
  placeholder?: string;
  inputClassName?: string;
  emptyLabel?: string;
}> = ({
  branch,
  value,
  onChange,
  refreshTrigger = 0,
  placeholder = 'Select or type customer/vendor...',
  inputClassName = 'w-full rounded-[10px] border border-[#dfe5ed] bg-white py-2 pl-3 pr-14 text-sm',
  emptyLabel = 'No saved customers/vendors found',
}) => {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [options, setOptions] = useState<Vendor[]>([]);
  const [searchAll, setSearchAll] = useState(false);
  const debounced = useDebouncedValue(searchAll ? '' : value, 200);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void searchBranchVendors({ branch, search: debounced, maxResults: 30 })
      .then((res) => {
        if (!cancelled) setOptions(res);
      })
      .catch(() => {
        if (!cancelled) setOptions([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [branch, debounced, refreshTrigger]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setSearchAll(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const trimmed = value.trim();
  const hasExactMatch =
    trimmed.length > 0 &&
    options.some((v) => v.name.trim().toLowerCase() === trimmed.toLowerCase());

  return (
    <div ref={containerRef} className="relative">
      <div className="relative">
        <input
          required
          maxLength={BLUEPRINT_LIMITS.PARTY_MAX}
          value={value}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setSearchAll(false);
            onChange(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setOpen(false);
              setSearchAll(false);
            } else if (e.key === 'ArrowDown') {
              setOpen(true);
            }
          }}
          placeholder={placeholder}
          autoComplete="off"
          className={inputClassName}
        />
        <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center gap-0.5">
          {value.length > 0 && (
            <button
              type="button"
              tabIndex={-1}
              aria-label="Clear name"
              onClick={() => {
                onChange('');
                setSearchAll(true);
                setOpen(true);
              }}
              className="flex h-6 w-6 items-center justify-center rounded-md text-xs font-bold text-[#64748b] hover:bg-slate-100 hover:text-[#1e293b]"
            >
              ×
            </button>
          )}
          <button
            type="button"
            tabIndex={-1}
            aria-label="Toggle customer/vendor dropdown"
            onClick={() => {
              setSearchAll((prev) => (open ? false : value.trim().length > 0 ? true : prev));
              setOpen((v) => !v);
            }}
            className="flex h-7 w-7 items-center justify-center rounded-md text-xs font-bold text-[#475569] hover:bg-slate-100 hover:text-[#1e293b]"
          >
            <span className={`inline-block transition-transform ${open ? 'rotate-180' : ''}`}>▾</span>
          </button>
        </div>
      </div>

      {open && (
        <div className="absolute left-0 right-0 z-30 mt-1 overflow-hidden rounded-xl border border-[#cfdbe8] bg-white shadow-xl">
          <div className="flex items-center justify-between border-b border-[#f1f5f9] bg-[#f8fafc] px-3 py-1.5 text-[11px] font-bold text-[#64748b]">
            <span>Saved Customers &amp; Vendors</span>
            <span>{loading ? 'Loading…' : `${options.length} found`}</span>
          </div>
          <div className="max-h-60 overflow-y-auto divide-y divide-[#f1f5f9]">
            {trimmed && !hasExactMatch && (
              <button
                type="button"
                onClick={() => {
                  onChange(trimmed);
                  setOpen(false);
                  setSearchAll(false);
                }}
                className="flex w-full items-center justify-between gap-2 bg-[#f0f7ff] px-3 py-2 text-left text-xs font-semibold text-[#1d4ed8] hover:bg-[#e0efff]"
              >
                <span className="truncate">+ Use &ldquo;{trimmed}&rdquo; (New Party)</span>
                <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-[#1d4ed8]">
                  New
                </span>
              </button>
            )}

            {loading && options.length === 0 ? (
              <div className="px-3 py-3 text-center text-xs text-[#64748b]">
                Loading saved customers &amp; vendors…
              </div>
            ) : options.length === 0 ? (
              <div className="px-3 py-3 text-center text-xs text-[#64748b]">
                {emptyLabel}
              </div>
            ) : (
              options.map((v) => {
                const selected = trimmed.toLowerCase() === v.name.trim().toLowerCase();
                const isCustomer = v.type === 'Customer';
                const subText = v.phone ? v.phone.trim() : '';
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => {
                      onChange(v.name);
                      setOpen(false);
                      setSearchAll(false);
                    }}
                    className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition hover:bg-[#eff6ff] ${
                      selected ? 'bg-[#eff6ff] font-bold text-[#1d4ed8]' : 'text-[#1e293b]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold">{v.name}</div>
                      {subText && (
                        <div className="truncate text-[11px] font-normal text-[#64748b]">
                          {subText}
                        </div>
                      )}
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        isCustomer
                          ? 'bg-[#e8fbf3] text-[#15965b]'
                          : 'bg-[#fef3c7] text-[#92400e]'
                      }`}
                    >
                      {v.type || 'Vendor'}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

const BrandSearchDropdown: React.FC<{
  category: ProductCategory;
  options: string[];
  value: string;
  prefillOption?: string | null;
  onChange: (value: string) => void;
}> = ({ category, options, value, prefillOption = null, onChange }) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(value);
  const [isFiltering, setIsFiltering] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setQuery(value);
    setIsFiltering(false);
  }, [value, category]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setIsFiltering(false);
        setQuery(value);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [value]);

  const allItems = React.useMemo(() => {
    const list: { value: string; label: string; badge?: string }[] = [];
    if (prefillOption && !options.some((b) => b.toLowerCase() === prefillOption.toLowerCase())) {
      list.push({ value: prefillOption, label: prefillOption, badge: 'Out of Stock SKU' });
    }
    for (const b of options) {
      list.push({ value: b, label: b });
    }
    return list;
  }, [options, prefillOption]);

  const filteredItems = React.useMemo(() => {
    if (!isFiltering) return allItems;
    const q = query.trim().toLowerCase();
    if (!q) return allItems;
    return allItems.filter((item) => item.label.toLowerCase().includes(q));
  }, [allItems, isFiltering, query]);

  useEffect(() => {
    setHighlightIdx(0);
  }, [filteredItems.length, open]);

  const selectBrand = (nextVal: string) => {
    onChange(nextVal);
    setQuery(nextVal);
    setIsFiltering(false);
    setOpen(false);
  };

  return (
    <div ref={containerRef} className="relative">
      <div className="relative">
        <input
          ref={inputRef}
          type="text"
          required
          value={isFiltering ? query : value}
          onFocus={() => {
            setOpen(true);
            setIsFiltering(false);
          }}
          onChange={(e) => {
            const next = e.target.value;
            setQuery(next);
            setIsFiltering(true);
            setOpen(true);
            if (!next.trim() && value) {
              onChange('');
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setOpen(false);
              setIsFiltering(false);
              setQuery(value);
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              if (!open) {
                setOpen(true);
              } else if (filteredItems.length > 0) {
                setHighlightIdx((i) => (i + 1) % filteredItems.length);
              }
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              if (open && filteredItems.length > 0) {
                setHighlightIdx((i) => (i - 1 + filteredItems.length) % filteredItems.length);
              }
            } else if (e.key === 'Enter' && open) {
              if (filteredItems.length > 0) {
                e.preventDefault();
                const picked = filteredItems[highlightIdx] || filteredItems[0];
                selectBrand(picked.value);
              } else {
                e.preventDefault();
              }
            }
          }}
          placeholder={
            allItems.length === 0
              ? `No ${category} brands saved in Settings`
              : `Search or select ${category} brand…`
          }
          autoComplete="off"
          className="w-full rounded-[11px] border border-[#dfe5ed] bg-white py-2.5 pl-3 pr-14 text-sm text-[#1e293b]"
        />
        <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center gap-0.5">
          {(value.length > 0 || (isFiltering && query.length > 0)) && (
            <button
              type="button"
              tabIndex={-1}
              aria-label="Clear brand"
              onClick={() => {
                onChange('');
                setQuery('');
                setIsFiltering(true);
                setOpen(true);
                inputRef.current?.focus();
              }}
              className="flex h-6 w-6 items-center justify-center rounded-md text-xs font-bold text-[#64748b] hover:bg-slate-100 hover:text-[#1e293b]"
            >
              ×
            </button>
          )}
          <button
            type="button"
            tabIndex={-1}
            aria-label="Toggle brand dropdown"
            onClick={() => {
              setIsFiltering(false);
              setQuery(value);
              setOpen((prev) => {
                const next = !prev;
                if (next) inputRef.current?.focus();
                return next;
              });
            }}
            className="flex h-7 w-7 items-center justify-center rounded-md text-xs font-bold text-[#475569] hover:bg-slate-100 hover:text-[#1e293b]"
          >
            <span className={`inline-block transition-transform ${open ? 'rotate-180' : ''}`}>▾</span>
          </button>
        </div>
      </div>

      {open && (
        <div className="absolute left-0 right-0 z-30 mt-1 overflow-hidden rounded-xl border border-[#cfdbe8] bg-white shadow-xl">
          <div className="flex items-center justify-between border-b border-[#f1f5f9] bg-[#f8fafc] px-3 py-1.5 text-[11px] font-bold text-[#64748b]">
            <span>Saved {category} Brands</span>
            <span>{filteredItems.length} found</span>
          </div>
          <div className="max-h-56 divide-y divide-[#f1f5f9] overflow-y-auto">
            {allItems.length === 0 ? (
              <div className="px-3 py-3 text-center text-xs text-[#64748b]">
                No {category} brands saved in Settings → Product &amp; Category.
              </div>
            ) : filteredItems.length === 0 ? (
              <div className="px-3 py-3 text-center text-xs text-[#64748b]">
                No matching {category} brand found for &ldquo;{query.trim()}&rdquo;.
                <div className="mt-1 text-[11px] text-[#94a3b8]">
                  Naya brand Settings → Product &amp; Category me save karein.
                </div>
              </div>
            ) : (
              filteredItems.map((item, idx) => {
                const isSelected = value.trim().toLowerCase() === item.value.toLowerCase();
                const isHighlighted = idx === highlightIdx;
                return (
                  <button
                    key={item.value}
                    type="button"
                    onMouseEnter={() => setHighlightIdx(idx)}
                    onClick={() => selectBrand(item.value)}
                    className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition ${
                      isSelected
                        ? 'bg-[#eff6ff] font-bold text-[#1d4ed8]'
                        : isHighlighted
                          ? 'bg-[#f8fafc] text-[#1e293b]'
                          : 'text-[#1e293b] hover:bg-[#eff6ff]'
                    }`}
                  >
                    <span className="truncate font-semibold">{item.label}</span>
                    {item.badge ? (
                      <span className="shrink-0 rounded-full bg-[#fef2f2] px-2 py-0.5 text-[10px] font-bold text-[#b91c1c]">
                        {item.badge}
                      </span>
                    ) : isSelected ? (
                      <span className="shrink-0 text-[11px] font-bold text-[#1d4ed8]">✓</span>
                    ) : null}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

const STANDARD_SPECS_BY_CATEGORY: Record<Exclude<ProductCategory, 'Other Item'>, string[]> = {
  'Solar Panel': [
    '330', '335', '340', '400', '440', '450', '500', '535', '540', '545', '550',
    '555', '560', '570', '575', '580', '585', '590', '600', '610', '620', '630',
    '650', '700',
  ],
  Inverter: [
    '1', '2', '3', '3.3', '4', '5', '6', '7.5', '8', '10', '12', '15', '20', '25', '30', '50',
  ],
  Battery: [
    '40', '80', '100', '120', '135', '150', '160', '165', '180', '200', '220', '240',
  ],
};

function formatSpecOptionLabel(cat: ProductCategory, rawSpec: string): string {
  const s = rawSpec.trim();
  if (!s) return s;
  if (cat === 'Solar Panel') return /\bw/i.test(s) ? s : `${s} W`;
  if (cat === 'Inverter') return /\bk(w|va)/i.test(s) ? s : `${s} kW`;
  if (cat === 'Battery') return /\bah/i.test(s) ? s : `${s} Ah`;
  return s;
}

export const InwardPage: React.FC<{
  isAdmin: boolean;
  defaultBranch: BranchId;
  refreshTrigger?: number;
  brands?: string[];
  categoryBrands?: Record<string, string[]>;
  units?: string[];
  prefillProduct?: Product | null;
  onClearPrefill?: () => void;
  onSaveInward: (payload: InwardPayload) => Promise<boolean | void>;
  onBulkResult: (title: string, lines: string[]) => void;
  onNotify: (msg: string) => void;
}> = ({
  isAdmin,
  defaultBranch,
  refreshTrigger = 0,
  brands = DEFAULT_APP_SETTINGS.products.brands,
  categoryBrands = DEFAULT_APP_SETTINGS.products.categoryBrands,
  units = DEFAULT_APP_SETTINGS.products.units,
  prefillProduct = null,
  onClearPrefill,
  onSaveInward,
  onBulkResult,
  onNotify,
}) => {
  const branch = defaultBranch;
  const [cat, setCat] = useState<ProductCategory>('Solar Panel');
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [spec, setSpec] = useState('');
  const [customSpecMode, setCustomSpecMode] = useState(false);
  const [targetProductId, setTargetProductId] = useState<string | null>(null);
  const [qty, setQty] = useState('');
  const [amountText, setAmountText] = useState('');
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('Paid');
  const [vendor, setVendor] = useState('');
  const [date, setDate] = useState(todayISO());
  const [invoice, setInvoice] = useState('');
  const [serialsText, setSerialsText] = useState('');
  const [entryType, setEntryType] = useState<'normal' | 'replacement'>('normal');
  const [saving, setSaving] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [catProducts, setCatProducts] = useState<Product[]>([]);
  const bulkInputRef = useRef<HTMLInputElement | null>(null);

  // Strictly show ONLY brands saved in Settings → Product & Category for the SELECTED category
  const configuredBrands = React.useMemo(() => {
    void brands;
    return getBrandsForCategory(categoryBrands, cat);
  }, [categoryBrands, cat, brands]);

  // Apply external Restock prefill (from Dashboard Alert Center / Stock table)
  useEffect(() => {
    if (!prefillProduct) return;
    setCat(prefillProduct.category);
    setBrand(prefillProduct.brand || '');
    setModel(prefillProduct.model || '');
    setSpec(prefillProduct.spec || '');
    setCustomSpecMode(false);
    setTargetProductId(prefillProduct.id);
    setQty('');
  }, [prefillProduct]);

  // Fetch branch+category products (including out-of-stock) for Wattage dropdown & automatic restock matching
  useEffect(() => {
    let cancelled = false;
    void fetchBranchCategoryProducts({ branch, category: cat, refreshKey: refreshTrigger })
      .then((list) => {
        if (!cancelled) setCatProducts(list);
      })
      .catch(() => {
        if (!cancelled) setCatProducts([]);
      });
    return () => {
      cancelled = true;
    };
  }, [branch, cat, refreshTrigger]);

  // Build clean deduplicated Wattage / Rating dropdown options:
  // saved products for selected Brand (or Category) first (marking Out of Stock), then standard presets
  const specOptions = React.useMemo(() => {
    const seen = new Map<string, { value: string; label: string; isSaved: boolean; qty?: number }>();
    const normSelectedBrand = brand.trim().toLowerCase();

    // Prioritize matching brand's existing products (especially out of stock)
    const relevantSaved = normSelectedBrand
      ? catProducts.filter((p) => p.brand.trim().toLowerCase() === normSelectedBrand)
      : catProducts;

    for (const p of relevantSaved) {
      const raw = (p.spec || '').trim();
      if (!raw) continue;
      const key = normalizeSpecForMatch(cat, raw) || raw.toLowerCase();
      const qVal = Number(p.qty) || 0;
      const existing = seen.get(key);
      if (!existing) {
        seen.set(key, {
          value: raw,
          label: `${formatSpecOptionLabel(cat, raw)} — ${qVal === 0 ? 'Out of Stock (0)' : `${qVal} in stock`}`,
          isSaved: true,
          qty: qVal,
        });
      } else if (existing.isSaved) {
        // Keep Out of Stock flag visible if any matching SKU is zero, else sum display
        const nextQty = (existing.qty || 0) + qVal;
        seen.set(key, {
          ...existing,
          qty: nextQty,
          label: `${formatSpecOptionLabel(cat, existing.value)} — ${nextQty === 0 ? 'Out of Stock (0)' : `${nextQty} in stock`}`,
        });
      }
    }

    // Add standard presets for the category
    const presets = cat === 'Other Item' ? units : STANDARD_SPECS_BY_CATEGORY[cat];
    for (const preset of presets) {
      const raw = preset.trim();
      if (!raw) continue;
      const key = normalizeSpecForMatch(cat, raw) || raw.toLowerCase();
      if (!seen.has(key)) {
        seen.set(key, {
          value: raw,
          label: formatSpecOptionLabel(cat, raw),
          isSaved: false,
        });
      }
    }

    // Ensure currently selected/prefilled spec is always represented
    const trimmedCurrent = spec.trim();
    if (trimmedCurrent && !customSpecMode) {
      const key = normalizeSpecForMatch(cat, trimmedCurrent) || trimmedCurrent.toLowerCase();
      if (!seen.has(key)) {
        seen.set(key, {
          value: trimmedCurrent,
          label: formatSpecOptionLabel(cat, trimmedCurrent),
          isSaved: true,
        });
      }
    }

    return Array.from(seen.values());
  }, [cat, catProducts, brand, units, spec, customSpecMode]);

  const specLabel =
    cat === 'Inverter'
      ? 'Wattage (kW)'
      : cat === 'Solar Panel'
        ? 'Wattage (W)'
        : cat === 'Battery'
          ? 'Capacity (Ah)'
          : 'Unit / Specification';

  const trackSerials = cat === 'Inverter' || cat === 'Battery';

  const [matchedStock, setMatchedStock] = useState<Product | null>(null);
  const debouncedBrand = useDebouncedValue(brand, 200);
  const debouncedModel = useDebouncedValue(model, 200);
  const debouncedSpec = useDebouncedValue(spec, 200);

  useEffect(() => {
    if (targetProductId) {
      const directHit =
        catProducts.find((p) => p.id === targetProductId) ||
        (prefillProduct?.id === targetProductId ? prefillProduct : null);
      if (directHit) {
        setMatchedStock(directHit);
        return;
      }
    }
    const cleanB = debouncedBrand.trim();
    if (!cleanB || (!debouncedSpec.trim() && !debouncedModel.trim())) {
      setMatchedStock(null);
      return;
    }
    let cancelled = false;
    void findProductForInwardAggregation({
      branch,
      category: cat,
      brand: cleanB,
      model: debouncedModel,
      spec: debouncedSpec,
    })
      .then((res) => {
        if (!cancelled) setMatchedStock(res);
      })
      .catch(() => {
        if (!cancelled) setMatchedStock(null);
      });
    return () => {
      cancelled = true;
    };
  }, [branch, cat, debouncedBrand, debouncedModel, debouncedSpec, refreshTrigger, targetProductId, catProducts, prefillProduct]);

  // Helper to check if a brand is allowed (configured in Settings OR locked by an active Restock prefill)
  const prefillBrandNotInSettings =
    Boolean(targetProductId) &&
    brand.trim().length > 0 &&
    !configuredBrands.some((b) => b.toLowerCase() === brand.trim().toLowerCase());

  const resetForm = () => {
    setBrand('');
    setModel('');
    setSpec('');
    setCustomSpecMode(false);
    setTargetProductId(null);
    setMatchedStock(null);
    setQty('');
    setAmountText('');
    setPaymentStatus('Paid');
    setVendor('');
    setDate(todayISO());
    setInvoice('');
    setSerialsText('');
    setEntryType('normal');
    onClearPrefill?.();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const numQty = Number(qty);
    if (!Number.isInteger(numQty) || numQty < 1 || numQty > BLUEPRINT_LIMITS.QTY_MAX) {
      onNotify('Please enter a valid whole quantity');
      return;
    }
    const cleanBrand = clampStr(brand, BLUEPRINT_LIMITS.BRAND_MAX);
    const cleanModel = clampStr(model, BLUEPRINT_LIMITS.MODEL_MAX);
    const cleanSpec = clampStr(spec, BLUEPRINT_LIMITS.SPEC_MAX);
    const cleanVendor = clampStr(vendor, BLUEPRINT_LIMITS.PARTY_MAX);
    if (!cleanBrand || !cleanVendor) {
      onNotify('Brand and Vendor/Supplier are required');
      return;
    }

    const brandIsConfigured = configuredBrands.some(
      (b) => b.toLowerCase() === cleanBrand.toLowerCase()
    );
    if (!brandIsConfigured && !targetProductId) {
      onNotify('Naya brand add karne ke liye pehle Settings → Product & Category me save karein.');
      return;
    }

    const serials = serialsText
      .split(/\n|,/)
      .map((s) => clampStr(s, BLUEPRINT_LIMITS.SERIAL_ITEM_MAX))
      .filter(Boolean);

    if (trackSerials && serials.length > numQty) {
      onNotify(`You entered ${serials.length} serial numbers for ${numQty} units`);
      return;
    }
    if (serials.length > 0 && new Set(serials).size !== serials.length) {
      onNotify('Duplicate serial numbers entered in form');
      return;
    }

    const parsedAmount = Number(amountText);
    const cleanAmount =
      amountText.trim() && Number.isFinite(parsedAmount) && parsedAmount >= 0
        ? Math.min(parsedAmount, BLUEPRINT_LIMITS.AMOUNT_MAX)
        : 0;

    setSaving(true);
    try {
      const resolvedTargetId = targetProductId || matchedStock?.id || undefined;
      if (serials.length > 0) {
        const existing =
          (resolvedTargetId && catProducts.find((p) => p.id === resolvedTargetId)) ||
          (await findProductForInwardAggregation({
            category: cat,
            brand: cleanBrand,
            model: cleanModel,
            spec: cleanSpec,
            branch,
          }));
        if (existing) {
          const existingSerials = Array.isArray(existing.serials) ? existing.serials : [];
          if (existingSerials.length + serials.length > BLUEPRINT_LIMITS.SERIALS_MAX_COUNT) {
            onNotify(`Maximum ${BLUEPRINT_LIMITS.SERIALS_MAX_COUNT} serials per SKU reached`);
            return;
          }
          if (serials.some((s) => existingSerials.includes(s))) {
            onNotify('Duplicate serial number found in existing stock');
            return;
          }
        }
      }

      const saved = await onSaveInward({
        branch,
        category: cat,
        brand: cleanBrand,
        model: cleanModel,
        spec: cleanSpec,
        qty: numQty,
        vendor: cleanVendor,
        date: BLUEPRINT_LIMITS.DATE_REGEX.test(date) ? date : todayISO(),
        invoice: clampStr(invoice, 120),
        serials,
        replacement: cat === 'Battery' && entryType === 'replacement',
        ...(resolvedTargetId ? { targetProductId: resolvedTargetId } : {}),
        ...(cleanAmount > 0 ? { amount: cleanAmount, paymentStatus } : {}),
      });
      if (saved === false) return;
      resetForm();
    } catch (err) {
      onNotify(formatFirestoreWriteError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleBulkUpload = async () => {
    const file = bulkInputRef.current?.files?.[0];
    if (!file) {
      onNotify('Please select an Excel or CSV file');
      return;
    }
    setBulkBusy(true);
    try {
      let rows: Record<string, unknown>[];
      try {
        rows = await parseBulkRows(file);
      } catch {
        onNotify('File read nahi ho payi. CSV ya Excel file check karein.');
        return;
      }
      if (!rows.length) {
        onNotify('File has no data rows');
        return;
      }

      let done = 0;
      const errors: string[] = [];
      const localSerialMap = new Map<string, Set<string>>();

      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const get = (k: string) => String(r[k] ?? '').trim();
        const rawBranch = get('Branch');
        const rBranch = rawBranch ? normalizeBranch(rawBranch) : branch;
        const rCat = get('Category') as ProductCategory;
        const rBrand = clampStr(get('Brand'), BLUEPRINT_LIMITS.BRAND_MAX);
        const rModel = clampStr(get('Model'), BLUEPRINT_LIMITS.MODEL_MAX);
        const rSpec = clampStr(get('Specification'), BLUEPRINT_LIMITS.SPEC_MAX);
        const rQty = Number(get('Quantity'));
        const rParty = clampStr(get('Party'), BLUEPRINT_LIMITS.PARTY_MAX);
        const rawDate = get('Date');
        const rDate = BLUEPRINT_LIMITS.DATE_REGEX.test(rawDate) ? rawDate : todayISO();
        const rRef = clampStr(get('Reference'), 120);
        const rRemarks = clampStr(get('Remarks'), 400);
        const rSerials = get('Serials')
          .split(/[;,\n]/)
          .map((x) => clampStr(x, BLUEPRINT_LIMITS.SERIAL_ITEM_MAX))
          .filter(Boolean);

        if (!CATEGORIES.includes(rCat) || !rBrand || !Number.isInteger(rQty) || rQty < 1 || !rParty) {
          errors.push(`Row ${i + 2}: required value missing or invalid`);
          continue;
        }
        if (rSerials.length > 0 && rSerials.length > rQty) {
          errors.push(`Row ${i + 2}: serial numbers exceed quantity`);
          continue;
        }
        if (rSerials.length > 0 && new Set(rSerials).size !== rSerials.length) {
          errors.push(`Row ${i + 2}: duplicate serial numbers in row`);
          continue;
        }

        const key = buildProductKey({
          category: rCat,
          brand: rBrand,
          model: rModel,
          spec: rSpec,
          branch: rBranch,
        });

        try {
          let trackedSet = localSerialMap.get(key);
          if (!trackedSet && rSerials.length > 0) {
            const existing = await findProductForInwardAggregation({
              branch: rBranch,
              category: rCat,
              brand: rBrand,
              model: rModel,
              spec: rSpec,
            });
            trackedSet = new Set(Array.isArray(existing?.serials) ? existing.serials : []);
            localSerialMap.set(key, trackedSet);
          }

          if (rSerials.length > 0 && trackedSet && rSerials.some((s) => trackedSet!.has(s))) {
            errors.push(`Row ${i + 2}: duplicate serial number`);
            continue;
          }

          const saved = await onSaveInward({
            branch: rBranch,
            category: rCat,
            brand: rBrand,
            model: rModel,
            spec: rSpec,
            qty: rQty,
            vendor: rParty,
            date: rDate,
            invoice: rRef,
            serials: rSerials,
            replacement: false,
            isBulk: true,
            remarks: rRemarks,
          });
          if (saved === false) {
            errors.push(`Row ${i + 2}: save skipped`);
            continue;
          }

          const updatedSet = trackedSet || new Set<string>();
          rSerials.forEach((s) => updatedSet.add(s));
          localSerialMap.set(key, updatedSet);
          done++;
        } catch (rowErr) {
          errors.push(`Row ${i + 2}: ${formatFirestoreWriteError(rowErr)}`);
        }
      }

      if (bulkInputRef.current) bulkInputRef.current.value = '';
      onNotify(`${done} rows saved${errors.length ? ` | ${errors.length} rows skipped` : ''}`);
      if (errors.length > 0) {
        onBulkResult(`Bulk Upload Summary (${done} saved, ${errors.length} skipped)`, errors.slice(0, 20));
      }
    } catch (err) {
      onNotify(formatFirestoreWriteError(err));
    } finally {
      setBulkBusy(false);
    }
  };

  return (
    <div className="rounded-[17px] border border-[#e9eef4] bg-white p-5 shadow-[0_3px_14px_rgba(20,35,55,0.035)] space-y-5">
      {!isAdmin && (
        <div className="rounded-xl bg-[#eef5ff] p-3.5 text-[13px] text-[#315d96]">
          Staff can record stock inward. Each entry will be saved with your login name.
        </div>
      )}

      <div>
        <h2 className="mb-3 text-xl font-extrabold text-[#202938]">➕ Stock Inward</h2>
        <div className="rounded-xl bg-[#eef5ff] p-3.5 text-[13px] text-[#315d96]">
          Record newly purchased stock or items received as replacement.
        </div>
      </div>

      <div className="rounded-[14px] border border-dashed border-[#9aa9bd] bg-[#f7f9fc] p-4 space-y-2.5">
        <h3 className="m-0 text-base font-bold text-[#202938]">Bulk Inward – Excel Upload</h3>
        <p className="m-0 text-[13px] text-[#7b8796]">
          Excel में नीचे दिए गए headers रखें और फाइल .xlsx या .csv में upload करें।
        </p>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={downloadBulkTemplate}
            className="rounded-lg bg-[#e9eef7] px-3 py-2 text-xs font-bold text-[#26364b]"
          >
            Download Excel Template
          </button>
          <input
            ref={bulkInputRef}
            type="file"
            accept=".xlsx,.xls,.csv,.tsv"
            className="max-w-full text-xs text-[#475569]"
          />
          <button
            type="button"
            disabled={bulkBusy}
            onClick={handleBulkUpload}
            className="rounded-[10px] bg-[#347ee8] px-4 py-2 text-xs font-bold text-white shadow"
          >
            {bulkBusy ? 'Uploading…' : 'Upload Bulk Inward'}
          </button>
        </div>
      </div>

      <form onSubmit={handleSubmit}>
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">
              Active Login Branch
            </label>
            <div className="w-full rounded-[11px] border border-[#dce5f2] bg-[#f4f8ff] px-3 py-2.5 text-sm font-bold text-[#1e3a5f]">
              {getBranchLabel(branch)}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">
              Product Category *
            </label>
            <select
              required
              value={cat}
              onChange={(e) => {
                setCat(e.target.value as ProductCategory);
                setBrand('');
                setModel('');
                setSpec('');
                setCustomSpecMode(false);
                setSerialsText('');
                setEntryType('normal');
                setTargetProductId(null);
                setMatchedStock(null);
                onClearPrefill?.();
              }}
              className="w-full rounded-[11px] border border-[#dfe5ed] bg-white px-3 py-2.5 text-sm"
            >
              {CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">Brand *</label>
            <BrandSearchDropdown
              category={cat}
              options={configuredBrands}
              value={brand}
              prefillOption={prefillBrandNotInSettings ? brand : null}
              onChange={(nextBrand) => {
                setBrand(nextBrand);
                setSpec('');
                setCustomSpecMode(false);
                setTargetProductId(null);
                onClearPrefill?.();
              }}
            />
            <p className="m-0 mt-1 text-[11px] text-[#64748b]">
              Sirf {cat} ke saved brands dikhenge — naya brand Settings → Product &amp; Category me
              save karein.
            </p>
          </div>

          <div>
            <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">
              Model / Product Name
            </label>
            <input
              maxLength={BLUEPRINT_LIMITS.MODEL_MAX}
              value={model}
              onChange={(e) => {
                setModel(e.target.value);
                setTargetProductId(null);
              }}
              placeholder="Model name"
              className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">{specLabel}</label>
            <select
              value={customSpecMode ? '__custom__' : spec}
              onChange={(e) => {
                const v = e.target.value;
                setTargetProductId(null);
                if (v === '__custom__') {
                  setCustomSpecMode(true);
                  setSpec('');
                } else {
                  setCustomSpecMode(false);
                  setSpec(v);
                }
              }}
              className="w-full rounded-[11px] border border-[#dfe5ed] bg-white px-3 py-2.5 text-sm"
            >
              <option value="">
                Select {specLabel}…
              </option>
              {specOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
              <option value="__custom__">Other (Enter manually)…</option>
            </select>
            {customSpecMode && (
              <input
                maxLength={BLUEPRINT_LIMITS.SPEC_MAX}
                value={spec}
                onChange={(e) => setSpec(e.target.value)}
                placeholder={
                  cat === 'Solar Panel'
                    ? 'Enter wattage e.g. 565'
                    : cat === 'Inverter'
                      ? 'Enter kW e.g. 6.5'
                      : cat === 'Battery'
                        ? 'Enter Ah e.g. 160'
                        : 'Enter unit / spec'
                }
                className="mt-2 w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2 text-sm"
              />
            )}
          </div>

          <div>
            <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">Quantity *</label>
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={7}
              required
              value={qty}
              onChange={(e) => setQty(e.target.value.replace(/\D/g, ''))}
              placeholder="Enter quantity"
              className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">
              Vendor / Supplier *
            </label>
            <PartyDropdownPicker
              branch={branch}
              value={vendor}
              onChange={setVendor}
              refreshTrigger={refreshTrigger}
              placeholder="Select or type supplier..."
              inputClassName="w-full rounded-[11px] border border-[#dfe5ed] bg-white py-2.5 pl-3 pr-14 text-sm"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">
              Purchase Date
            </label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">
              Purchase / Invoice Number
            </label>
            <input
              value={invoice}
              onChange={(e) => setInvoice(e.target.value)}
              placeholder="Optional"
              className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm"
            />
          </div>

          {trackSerials && (
            <div>
              <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">
                {cat === 'Battery'
                  ? 'Battery Serial Number(s) (Optional)'
                  : 'Inverter Serial Number(s) (Optional)'}
              </label>
              <textarea
                rows={3}
                value={serialsText}
                onChange={(e) => setSerialsText(e.target.value)}
                placeholder="Optional — enter serial numbers on new lines if available"
                className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm"
              />
            </div>
          )}

          {cat === 'Battery' && (
            <div>
              <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">Entry Type</label>
              <select
                value={entryType}
                onChange={(e) => setEntryType(e.target.value as 'normal' | 'replacement')}
                className="w-full rounded-[11px] border border-[#dfe5ed] bg-white px-3 py-2.5 text-sm"
              >
                <option value="normal">Normal Purchase</option>
                <option value="replacement">Replacement Received</option>
              </select>
            </div>
          )}
          <div>
            <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">
              Total Purchase Amount (₹)
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={amountText}
              onChange={(e) => setAmountText(e.target.value.replace(/[^0-9.]/g, ''))}
              placeholder="Optional e.g. 45000"
              className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">
              Payment Status
            </label>
            <select
              value={paymentStatus}
              onChange={(e) => setPaymentStatus(e.target.value as PaymentStatus)}
              className="w-full rounded-[11px] border border-[#dfe5ed] bg-white px-3 py-2.5 text-sm"
            >
              <option value="Paid">Paid</option>
              <option value="Pending">Pending</option>
              <option value="Partial">Partial</option>
            </select>
          </div>
        </div>

        {matchedStock && (
          <div
            className={`mt-3 rounded-[10px] border px-3.5 py-2.5 text-[12.5px] font-medium ${
              Number(matchedStock.qty) === 0
                ? 'border-[#fca5a5] bg-[#fef2f2] text-[#991b1b]'
                : 'border-[#cde0fa] bg-[#f4f8ff] text-[#1e3a5f]'
            }`}
          >
            {Number(matchedStock.qty) === 0 ? (
              <>
                <strong>Out of Stock</strong> item matched:{' '}
                <strong>{buildProductLabel(matchedStock)}</strong> (
                <span className="font-bold tabular-nums">0 left</span>)
                {Number(qty) > 0 && (
                  <>
                    {' '}
                    → New stock isi product me add hoga:{' '}
                    <span className="font-bold tabular-nums text-[#15803d]">
                      {Number(qty)} units
                    </span>
                  </>
                )}
                <span className="ml-1.5 text-[11.5px] opacity-85">
                  (Alag duplicate SKU nahi banega · History date-wise save hogi)
                </span>
              </>
            ) : (
              <>
                Existing stock matched for <strong>{buildProductLabel(matchedStock)}</strong>:{' '}
                <span className="font-bold tabular-nums">{matchedStock.qty} units</span>
                {Number(qty) > 0 && (
                  <>
                    {' '}
                    → Total after save:{' '}
                    <span className="font-bold tabular-nums text-[#15803d]">
                      {matchedStock.qty + Number(qty)} units
                    </span>
                  </>
                )}
                <span className="ml-1.5 text-[11.5px] text-[#475569]">
                  (History me date-wise entry alag se save hogi)
                </span>
              </>
            )}
          </div>
        )}

        <div className="mt-4 flex flex-wrap gap-2.5">
          <button
            type="submit"
            disabled={saving}
            className="rounded-[10px] bg-[#347ee8] px-4 py-2.5 text-sm font-bold text-white shadow"
          >
            {saving
              ? 'Saving…'
              : matchedStock && Number(matchedStock.qty) === 0
                ? 'Restock Item (Save Inward)'
                : 'Save Inward'}
          </button>
          <button
            type="button"
            onClick={resetForm}
            className="rounded-[10px] bg-[#e9eef7] px-4 py-2.5 text-sm font-bold text-[#26364b]"
          >
            Clear
          </button>
        </div>
      </form>
    </div>
  );
};

interface OutwardRowDraft {
  uid: string;
  cat: ProductCategory;
  product: Product | null;
  qty: string;
  amount: string;
  serialsText: string;
  serialOptional: boolean;
  outType: 'normal' | 'replacement';
  oldBattery: string;
}

function makeOutwardRow(cat: ProductCategory, product: Product | null = null): OutwardRowDraft {
  return {
    uid: `row_${Math.random().toString(36).slice(2, 9)}`,
    cat,
    product,
    qty: '',
    amount: '',
    serialsText: '',
    serialOptional: true,
    outType: 'normal',
    oldBattery: '',
  };
}

const OutwardProductPicker: React.FC<{
  branch: BranchId;
  category: ProductCategory;
  selectedProduct: Product | null;
  refreshTrigger: number;
  onSelect: (product: Product | null) => void;
}> = ({ branch, category, selectedProduct, refreshTrigger, onSelect }) => {
  const [searchTerm, setSearchTerm] = useState('');
  const debounced = useDebouncedValue(searchTerm, 250);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [options, setOptions] = useState<Product[]>([]);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void searchInStockProducts({
      branch,
      category,
      search: debounced,
      maxResults: 20,
    })
      .then((res) => {
        if (cancelled) return;
        setOptions(res);
        // Auto-select first available item when row has no selected product yet & user hasn't typed search
        if (!debounced.trim() && !selectedProduct && res.length > 0) {
          onSelect(res[0]);
        }
      })
      .catch(() => {
        if (!cancelled) setOptions([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [branch, category, debounced, refreshTrigger]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-2 rounded-[10px] border border-[#dfe5ed] bg-white px-3 py-2 text-left text-sm text-[#1e293b] hover:border-[#93c5fd] focus:border-[#347ee8] focus:outline-none"
      >
        <span className="truncate font-semibold">
          {selectedProduct
            ? `${buildProductLabel(selectedProduct)} — ${selectedProduct.qty} avail`
            : loading
              ? `Loading ${category} stock…`
              : `Search & select ${category}…`}
        </span>
        <span className="shrink-0 text-xs text-[#64748b]">▾</span>
      </button>

      {open && (
        <div className="absolute left-0 right-0 z-30 mt-1 rounded-xl border border-[#cfdbe8] bg-white p-2 shadow-xl">
          <input
            autoFocus
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder={`Search ${category} brand, model, serial...`}
            className="mb-1.5 w-full rounded-lg border border-[#d6dfe9] px-2.5 py-1.5 text-xs focus:border-[#347ee8] focus:outline-none"
          />
          <div className="max-h-56 overflow-y-auto divide-y divide-[#f1f5f9]">
            {loading ? (
              <div className="px-2.5 py-3 text-center text-xs text-[#64748b]">
                Searching indexed stock…
              </div>
            ) : options.length === 0 ? (
              <div className="px-2.5 py-3 text-center text-xs text-[#64748b]">
                No in-stock {category} found matching &ldquo;{searchTerm || 'filter'}&rdquo;
              </div>
            ) : (
              options.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    onSelect(p);
                    setOpen(false);
                    setSearchTerm('');
                  }}
                  className={`flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left text-xs transition hover:bg-[#eff6ff] ${
                    selectedProduct?.id === p.id ? 'bg-[#eff6ff] font-bold text-[#1d4ed8]' : 'text-[#1e293b]'
                  }`}
                >
                  <span className="truncate">{buildProductLabel(p)}</span>
                  <span className="shrink-0 rounded-full bg-[#e8fbf3] px-2 py-0.5 text-[10px] font-bold text-[#15965b]">
                    {p.qty} avail
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export const OutwardPage: React.FC<{
  isAdmin: boolean;
  defaultBranch: BranchId;
  refreshTrigger?: number;
  onSaveOutward: (payload: OutwardPayload) => Promise<boolean | void>;
  onSaveOutwardBatch?: (payload: OutwardBatchPayload) => Promise<boolean | void>;
  onBulkResult: (title: string, lines: string[]) => void;
  onNotify: (msg: string) => void;
}> = ({
  isAdmin,
  defaultBranch,
  refreshTrigger = 0,
  onSaveOutward,
  onSaveOutwardBatch,
  onBulkResult,
  onNotify,
}) => {
  const branch = defaultBranch;

  const [vendor, setVendor] = useState('');
  const [date, setDate] = useState(todayISO());
  const [refNo, setRefNo] = useState('');
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('Paid');
  const [remarks, setRemarks] = useState('');
  const [rows, setRows] = useState<OutwardRowDraft[]>(() => [makeOutwardRow('Solar Panel')]);
  const [saving, setSaving] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const bulkInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setRows([makeOutwardRow('Solar Panel')]);
    setVendor('');
  }, [branch]);

  const updateRow = (uid: string, patch: Partial<OutwardRowDraft>) => {
    setRows((prev) => prev.map((r) => (r.uid === uid ? { ...r, ...patch } : r)));
  };

  const handleCategoryChange = (uid: string, nextCat: ProductCategory) => {
    updateRow(uid, {
      cat: nextCat,
      product: null,
      serialsText: '',
      serialOptional: true,
      outType: 'normal',
      oldBattery: '',
    });
  };

  const handleProductSelect = (uid: string, nextProd: Product | null) => {
    updateRow(uid, {
      product: nextProd,
      serialsText: '',
      serialOptional: true,
    });
  };

  const totalUnitsInForm = rows.reduce((sum, r) => sum + (Number(r.qty) || 0), 0);
  const totalAmountInForm = rows.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanVendor = clampStr(vendor, BLUEPRINT_LIMITS.PARTY_MAX);
    if (!cleanVendor) {
      onNotify('Please select or enter a Vendor / Customer name');
      return;
    }

    const preparedItems: OutwardLineItem[] = [];
    const runningProductQty = new Map<string, number>();

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const selectedProduct = r.product;
      const numQty = Number(r.qty);

      if (!selectedProduct || !Number.isInteger(numQty) || numQty < 1) {
        onNotify(`Item #${i + 1}: Please select a valid product and quantity`);
        return;
      }

      const alreadyUsed = runningProductQty.get(selectedProduct.id) || 0;
      if (alreadyUsed + numQty > selectedProduct.qty) {
        onNotify(
          `Item #${i + 1} (${buildProductLabel(selectedProduct)}): Only ${selectedProduct.qty - alreadyUsed} units left available`
        );
        return;
      }
      runningProductQty.set(selectedProduct.id, alreadyUsed + numQty);

      const serials = r.serialsText
        .split(/\n|,/)
        .map((s) => clampStr(s, BLUEPRINT_LIMITS.SERIAL_ITEM_MAX))
        .filter(Boolean);

      const strictBatterySerialCheck = r.cat === 'Battery' && !r.serialOptional;
      if (strictBatterySerialCheck) {
        if (serials.length !== numQty) {
          onNotify(`Item #${i + 1}: Enter one serial number for each Battery unit (or tick Serial Number Optional)`);
          return;
        }
        if (new Set(serials).size !== serials.length) {
          onNotify(`Item #${i + 1}: Duplicate serial numbers entered`);
          return;
        }
        const availSerials = Array.isArray(selectedProduct.serials) ? selectedProduct.serials : [];
        if (availSerials.length > 0 && serials.some((s) => !availSerials.includes(s))) {
          onNotify(`Item #${i + 1}: One or more serial numbers are not available in stock`);
          return;
        }
      } else if (serials.length > 0) {
        if (serials.length > numQty) {
          onNotify(`Item #${i + 1}: You entered ${serials.length} serial numbers for ${numQty} units`);
          return;
        }
        if (new Set(serials).size !== serials.length) {
          onNotify(`Item #${i + 1}: Duplicate serial numbers entered`);
          return;
        }
      }

      const parsedAmt = Number(r.amount);
      const cleanAmt =
        r.amount.trim() && Number.isFinite(parsedAmt) && parsedAmt >= 0
          ? Math.min(parsedAmt, BLUEPRINT_LIMITS.AMOUNT_MAX)
          : 0;

      preparedItems.push({
        productId: selectedProduct.id,
        branch: selectedProduct.branch ? normalizeBranch(selectedProduct.branch) : branch,
        qty: numQty,
        serials,
        serialsOptional: !strictBatterySerialCheck,
        replacement: selectedProduct.category === 'Battery' && r.outType === 'replacement',
        oldBattery: clampStr(r.oldBattery, 80),
        ...(cleanAmt > 0 ? { amount: cleanAmt } : {}),
      });
    }

    const cleanDate = BLUEPRINT_LIMITS.DATE_REGEX.test(date) ? date : todayISO();
    const cleanRef = clampStr(refNo, 120);
    const cleanRemarks = clampStr(remarks, 600);

    setSaving(true);
    try {
      let allSaved = true;
      if (onSaveOutwardBatch && preparedItems.length > 1) {
        const saved = await onSaveOutwardBatch({
          vendor: cleanVendor,
          date: cleanDate,
          ref: cleanRef,
          paymentStatus,
          remarks: cleanRemarks,
          items: preparedItems,
        });
        if (saved === false) allSaved = false;
      } else {
        for (const item of preparedItems) {
          const saved = await onSaveOutward({
            productId: item.productId,
            branch: item.branch,
            qty: item.qty,
            vendor: cleanVendor,
            date: cleanDate,
            ref: cleanRef,
            serials: item.serials,
            serialsOptional: item.serialsOptional,
            replacement: item.replacement,
            oldBattery: item.oldBattery,
            remarks: cleanRemarks,
            ...(item.amount ? { amount: item.amount, paymentStatus } : { paymentStatus }),
          });
          if (saved === false) {
            allSaved = false;
            break;
          }
        }
      }

      if (!allSaved) return;
      setRows([makeOutwardRow('Solar Panel')]);
      setVendor('');
      setRefNo('');
      setPaymentStatus('Paid');
      setRemarks('');
      setDate(todayISO());
    } catch (err) {
      onNotify(formatFirestoreWriteError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleBulkUpload = async () => {
    const file = bulkInputRef.current?.files?.[0];
    if (!file) {
      onNotify('Please select an Excel or CSV file');
      return;
    }
    setBulkBusy(true);
    try {
      let rows: Record<string, unknown>[];
      try {
        rows = await parseBulkRows(file);
      } catch {
        onNotify('File read nahi ho payi. CSV ya Excel file check karein.');
        return;
      }
      if (!rows.length) {
        onNotify('File has no data rows');
        return;
      }

      let done = 0;
      const errors: string[] = [];
      const productCache = new Map<string, Product | null>();
      const qtyRemaining = new Map<string, number>();
      const serialPool = new Map<string, string[]>();

      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const get = (k: string) => String(r[k] ?? '').trim();
        const rawBranch = get('Branch');
        const rBranch = rawBranch ? normalizeBranch(rawBranch) : branch;
        const rCat = get('Category') as ProductCategory;
        const rBrand = clampStr(get('Brand'), BLUEPRINT_LIMITS.BRAND_MAX);
        const rModel = clampStr(get('Model'), BLUEPRINT_LIMITS.MODEL_MAX);
        const rSpec = clampStr(get('Specification'), BLUEPRINT_LIMITS.SPEC_MAX);
        const rQty = Number(get('Quantity'));
        const rParty = clampStr(get('Party'), BLUEPRINT_LIMITS.PARTY_MAX);
        const rawDate = get('Date');
        const rDate = BLUEPRINT_LIMITS.DATE_REGEX.test(rawDate) ? rawDate : todayISO();
        const rRef = clampStr(get('Reference'), 120);
        const rRemarks = clampStr(get('Remarks'), 400);
        const rSerials = get('Serials')
          .split(/[;,\n]/)
          .map((x) => clampStr(x, BLUEPRINT_LIMITS.SERIAL_ITEM_MAX))
          .filter(Boolean);

        if (!CATEGORIES.includes(rCat) || !rBrand || !Number.isInteger(rQty) || rQty < 1 || !rParty) {
          errors.push(`Row ${i + 2}: required value missing or invalid`);
          continue;
        }

        const key = buildProductKey({
          category: rCat,
          brand: rBrand,
          model: rModel,
          spec: rSpec,
          branch: rBranch,
        });

        try {
          let matched = productCache.get(key);
          if (matched === undefined) {
            matched = await findProductByKey(rBranch, key);
            productCache.set(key, matched);
            if (matched) {
              qtyRemaining.set(matched.id, matched.qty);
              serialPool.set(matched.id, [...(Array.isArray(matched.serials) ? matched.serials : [])]);
            }
          }

          const avail = matched ? qtyRemaining.get(matched.id) ?? 0 : 0;
          if (!matched || avail < rQty) {
            errors.push(`Row ${i + 2}: stock not available for ${rBrand} ${rModel}`);
            continue;
          }

          const availSerials = serialPool.get(matched.id) || [];
          if (rSerials.length > rQty) {
            errors.push(`Row ${i + 2}: serial numbers exceed quantity`);
            continue;
          }
          if (rSerials.length > 0 && new Set(rSerials).size !== rSerials.length) {
            errors.push(`Row ${i + 2}: duplicate serial numbers in row`);
            continue;
          }

          const saved = await onSaveOutward({
            productId: matched.id,
            branch: matched.branch ? normalizeBranch(matched.branch) : rBranch,
            qty: rQty,
            vendor: rParty,
            date: rDate,
            ref: rRef,
            serials: rSerials,
            serialsOptional: true,
            replacement: false,
            oldBattery: '',
            remarks: `Bulk outward${rRemarks ? ` | ${rRemarks}` : ''}`,
          });
          if (saved === false) {
            errors.push(`Row ${i + 2}: save skipped`);
            continue;
          }

          qtyRemaining.set(matched.id, avail - rQty);
          serialPool.set(
            matched.id,
            availSerials.filter((s) => !rSerials.includes(s))
          );
          done++;
        } catch (rowErr) {
          errors.push(`Row ${i + 2}: ${formatFirestoreWriteError(rowErr)}`);
        }
      }

      if (bulkInputRef.current) bulkInputRef.current.value = '';
      onNotify(`${done} rows saved${errors.length ? ` | ${errors.length} rows skipped` : ''}`);
      if (errors.length > 0) {
        onBulkResult(`Bulk Outward Summary (${done} saved, ${errors.length} skipped)`, errors.slice(0, 20));
      }
    } catch (err) {
      onNotify(formatFirestoreWriteError(err));
    } finally {
      setBulkBusy(false);
    }
  };

  return (
    <div className="rounded-[17px] border border-[#e9eef4] bg-white p-5 shadow-[0_3px_14px_rgba(20,35,55,0.035)] space-y-5">
      {!isAdmin && (
        <div className="rounded-xl bg-[#eef5ff] p-3.5 text-[13px] text-[#315d96]">
          Staff can record stock outward. Quantity and serial number checks remain active.
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="m-0 text-xl font-extrabold text-[#202938]">
            Stock Outward — Single or Multi-Product Sale
          </h2>
          <p className="m-0 mt-0.5 text-xs text-[#64748b]">
            Active Branch: <strong>{getBranchLabel(branch)}</strong> · Ek hi customer ko Solar Panel, Inverter, Battery aur Other Items ek saath sell karein.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setRows((prev) => [...prev, makeOutwardRow('Solar Panel')])}
            className="rounded-[10px] bg-[#111c2b] px-3 py-2 text-xs font-bold text-white hover:bg-[#1e314b]"
          >
            + Add Another Item
          </button>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="rounded-[14px] border border-[#e3eaf2] bg-[#f8fafc] p-4">
          <h3 className="m-0 mb-3 text-sm font-extrabold text-[#1e293b]">
            Customer / Vendor &amp; Dispatch Details
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="lg:col-span-2">
              <label className="mb-1 block text-xs font-bold text-[#475569]">
                Customer / Vendor Name *
              </label>
              <PartyDropdownPicker
                branch={branch}
                value={vendor}
                onChange={setVendor}
                refreshTrigger={refreshTrigger}
                placeholder="Select or type customer/vendor..."
                inputClassName="w-full rounded-[10px] border border-[#dfe5ed] bg-white py-2 pl-3 pr-14 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-[#475569]">Date *</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-[10px] border border-[#dfe5ed] bg-white px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-[#475569]">
                Bill / Challan Ref
              </label>
              <input
                value={refNo}
                onChange={(e) => setRefNo(e.target.value)}
                placeholder="Optional"
                className="w-full rounded-[10px] border border-[#dfe5ed] bg-white px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-[#475569]">Payment Status</label>
              <select
                value={paymentStatus}
                onChange={(e) => setPaymentStatus(e.target.value as PaymentStatus)}
                className="w-full rounded-[10px] border border-[#dfe5ed] bg-white px-3 py-2 text-sm"
              >
                <option value="Paid">Paid</option>
                <option value="Pending">Pending</option>
                <option value="Partial">Partial</option>
              </select>
            </div>
          </div>

          <div className="mt-3">
            <label className="mb-1 block text-xs font-bold text-[#475569]">Remarks</label>
            <input
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Optional note for this dispatch / sale"
              className="w-full rounded-[10px] border border-[#dfe5ed] bg-white px-3 py-2 text-sm"
            />
          </div>
        </div>

        {/* Multi-Item Outward Rows with Searchable Product Picker */}
        <div className="space-y-3">
          {rows.map((r, idx) => {
            const selectedProd = r.product;
            const strictBatterySerialCheck = r.cat === 'Battery' && !r.serialOptional;
            return (
              <div
                key={r.uid}
                className="rounded-[14px] border border-[#dfe6ef] bg-white p-4 shadow-xs space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#f1f5f9] pb-2">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-[#315d96]">
                    Product #{idx + 1} — {r.cat}
                  </span>
                  {rows.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setRows((prev) => prev.filter((item) => item.uid !== r.uid))}
                      className="rounded-lg bg-[#fff0f0] px-2.5 py-1 text-xs font-bold text-[#c03939] hover:bg-[#ffe1e1]"
                    >
                      Remove Item
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label className="mb-1 block text-xs font-bold text-[#475569]">
                      Product Category *
                    </label>
                    <select
                      value={r.cat}
                      onChange={(e) =>
                        handleCategoryChange(r.uid, e.target.value as ProductCategory)
                      }
                      className="w-full rounded-[10px] border border-[#dfe5ed] bg-white px-3 py-2 text-sm"
                    >
                      {CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-bold text-[#475569]">
                      Select Product *
                    </label>
                    <OutwardProductPicker
                      branch={branch}
                      category={r.cat}
                      selectedProduct={selectedProd}
                      refreshTrigger={refreshTrigger}
                      onSelect={(p) => handleProductSelect(r.uid, p)}
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-bold text-[#475569]">
                      Quantity *
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={7}
                      required
                      value={r.qty}
                      onChange={(e) =>
                        updateRow(r.uid, { qty: e.target.value.replace(/\D/g, '') })
                      }
                      placeholder={
                        selectedProd ? `Type qty (max ${selectedProd.qty})` : 'Type quantity'
                      }
                      className="w-full rounded-[10px] border border-[#dfe5ed] bg-white px-3 py-2 text-sm text-[#1e293b]"
                    />
                    {selectedProd && (
                      <p className="mt-0.5 text-[11px] font-medium text-[#64748b]">
                        Available: {selectedProd.qty} units
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-bold text-[#475569]">
                      Amount (₹) (Optional)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={r.amount}
                      onChange={(e) =>
                        updateRow(r.uid, { amount: e.target.value.replace(/[^0-9.]/g, '') })
                      }
                      placeholder="e.g. 32000"
                      className="w-full rounded-[10px] border border-[#dfe5ed] bg-white px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                      <label className="block text-xs font-bold text-[#475569]">
                        {strictBatterySerialCheck
                          ? 'Battery Serial Number(s) *'
                          : 'Serial Number(s) (Optional)'}
                      </label>
                      <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-[#315d96]">
                        <input
                          type="checkbox"
                          checked={r.cat === 'Battery' ? r.serialOptional : true}
                          disabled={r.cat !== 'Battery'}
                          onChange={(e) =>
                            updateRow(r.uid, { serialOptional: e.target.checked })
                          }
                          className="h-3.5 w-3.5 rounded border-[#cbd5e1] accent-[#347ee8]"
                        />
                        <span>Serial Number Optional</span>
                      </label>
                    </div>
                    <textarea
                      rows={2}
                      value={r.serialsText}
                      onChange={(e) => updateRow(r.uid, { serialsText: e.target.value })}
                      placeholder={
                        strictBatterySerialCheck
                          ? 'Enter each serial number on a new line'
                          : 'Optional — enter serial numbers on new lines if available'
                      }
                      className="w-full rounded-[10px] border border-[#dfe5ed] px-3 py-2 text-sm"
                    />
                    {selectedProd && Array.isArray(selectedProd.serials) && selectedProd.serials.length > 0 && (
                      <p className="mt-0.5 text-[11px] text-[#7b8796]">
                        Available: {selectedProd.serials.slice(0, 6).join(', ')}
                        {selectedProd.serials.length > 6
                          ? ` (+${selectedProd.serials.length - 6} more)`
                          : ''}
                      </p>
                    )}
                  </div>

                  {r.cat === 'Battery' && (
                    <div className="space-y-2.5">
                      <div>
                        <label className="mb-1 block text-xs font-bold text-[#475569]">
                          Battery Outward Type
                        </label>
                        <select
                          value={r.outType}
                          onChange={(e) =>
                            updateRow(r.uid, {
                              outType: e.target.value as 'normal' | 'replacement',
                            })
                          }
                          className="w-full rounded-[10px] border border-[#dfe5ed] bg-white px-3 py-2 text-sm"
                        >
                          <option value="normal">Normal Sale / Issue</option>
                          <option value="replacement">Replacement Given</option>
                        </select>
                      </div>
                      {r.outType === 'replacement' && (
                        <div>
                          <label className="mb-1 block text-xs font-bold text-[#475569]">
                            Old Battery Serial Number
                          </label>
                          <input
                            value={r.oldBattery}
                            onChange={(e) => updateRow(r.uid, { oldBattery: e.target.value })}
                            placeholder="Enter old battery serial number"
                            className="w-full rounded-[10px] border border-[#dfe5ed] px-3 py-2 text-sm"
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Submit & Summary Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[#dce6f4] bg-[#f4f8ff] p-4">
          <div className="text-xs sm:text-sm font-bold text-[#1e3a5f]">
            Total: {rows.length} Product{rows.length > 1 ? 's' : ''} · {totalUnitsInForm} Units
            {totalAmountInForm > 0 ? ` · ₹ ${totalAmountInForm.toLocaleString('en-IN')}` : ''}
          </div>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="submit"
              disabled={saving}
              className="rounded-[10px] bg-[#347ee8] px-5 py-2.5 text-sm font-bold text-white shadow hover:bg-[#276ad1] disabled:opacity-60"
            >
              {saving
                ? 'Saving…'
                : rows.length > 1
                  ? `Save All (${rows.length} Products Outward)`
                  : 'Save Outward'}
            </button>
            <button
              type="button"
              onClick={() => {
                setRows([makeOutwardRow('Solar Panel')]);
                setVendor('');
                setRefNo('');
                setPaymentStatus('Paid');
                setRemarks('');
                setDate(todayISO());
              }}
              className="rounded-[10px] bg-white border border-[#dfe5ed] px-4 py-2.5 text-sm font-bold text-[#26364b]"
            >
              Clear
            </button>
          </div>
        </div>
      </form>

      {/* Bulk Outward Excel Upload */}
      <div className="rounded-[14px] border border-dashed border-[#9aa9bd] bg-[#f7f9fc] p-4 space-y-2.5">
        <h3 className="m-0 text-base font-bold text-[#202938]">Bulk Outward – Excel Upload</h3>
        <p className="m-0 text-[13px] text-[#7b8796]">
          Excel में नीचे दिए गए headers रखें और फाइल .xlsx या .csv में upload करें।
        </p>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={downloadBulkTemplate}
            className="rounded-lg bg-[#e9eef7] px-3 py-2 text-xs font-bold text-[#26364b]"
          >
            Download Excel Template
          </button>
          <input
            ref={bulkInputRef}
            type="file"
            accept=".xlsx,.xls,.csv,.tsv"
            className="max-w-full text-xs text-[#475569]"
          />
          <button
            type="button"
            disabled={bulkBusy}
            onClick={handleBulkUpload}
            className="rounded-[10px] bg-[#347ee8] px-4 py-2 text-xs font-bold text-white shadow"
          >
            {bulkBusy ? 'Uploading…' : 'Upload Bulk Outward'}
          </button>
        </div>
      </div>
    </div>
  );
};

import {
  CollectionReference,
  DocumentData,
  DocumentSnapshot,
  Query,
  QueryConstraint,
  QueryDocumentSnapshot,
  QuerySnapshot,
  collection,
  doc,
  getAggregateFromServer,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  sum,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import {
  BLUEPRINT_LIMITS,
  BranchId,
  BranchStats,
  PageSizeOption,
  Product,
  ProductCategory,
  StockHistoryEntry,
  Vendor,
  VendorType,
  buildProductKey,
  clampStr,
  createEmptyBranchStats,
  formatFirestoreDate,
  normalizeBranch,
  normalizeSpecForMatch,
  todayISO,
} from '../types/inventory';
import {
  buildHistorySearchTokens,
  buildProductSearchTokens,
  buildVendorSearchTokens,
  matchesHistoryQuery,
  matchesProductQuery,
  matchesVendorQuery,
  pickPrimarySearchToken,
} from '../utils/searchTokens';

export function isMissingIndexError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = 'code' in err ? String((err as { code?: unknown }).code || '') : '';
  const msg = 'message' in err ? String((err as { message?: unknown }).message || '') : '';
  return code === 'failed-precondition' || msg.toLowerCase().includes('requires an index');
}

export interface PaginatedResult<T> {
  items: T[];
  totalCount: number | null;
  hasNextPage: boolean;
  lastCursor: QueryDocumentSnapshot<DocumentData> | null;
  usedFallback?: boolean;
  totalQty?: number | null;
  totalAmount?: number | null;
}

export interface ProductRowMeta {
  todayIn: number;
  todayOut: number;
  lastPurchaseDate: string;
  lastVendor: string;
  replacementText: string;
}

// ---------- Branch Stats Atomic Computation Helpers ----------

export function normalizeStatsForToday(
  raw: Partial<BranchStats> | undefined,
  branch: BranchId,
  today = todayISO()
): BranchStats {
  const base = createEmptyBranchStats(branch, today);
  if (!raw) return base;
  const monthPrefix = today.slice(0, 7);
  const sameDay = raw.todayDate === today;
  const sameMonth = raw.monthPrefix === monthPrefix;

  return {
    ...base,
    ...raw,
    branch,
    totalProducts: Math.max(0, Number(raw.totalProducts) || 0),
    totalUnits: Math.max(0, Number(raw.totalUnits) || 0),
    lowStockCount: Math.max(0, Number(raw.lowStockCount) || 0),
    outOfStockCount: Math.max(0, Number(raw.outOfStockCount) || 0),
    todayDate: today,
    todayInQty: sameDay ? Math.max(0, Number(raw.todayInQty) || 0) : 0,
    todayOutQty: sameDay ? Math.max(0, Number(raw.todayOutQty) || 0) : 0,
    todayInAmt: sameDay ? Math.max(0, Number(raw.todayInAmt) || 0) : 0,
    todayOutAmt: sameDay ? Math.max(0, Number(raw.todayOutAmt) || 0) : 0,
    monthPrefix,
    monthInQty: sameMonth ? Math.max(0, Number(raw.monthInQty) || 0) : 0,
    monthOutQty: sameMonth ? Math.max(0, Number(raw.monthOutQty) || 0) : 0,
    monthInAmt: sameMonth ? Math.max(0, Number(raw.monthInAmt) || 0) : 0,
    monthOutAmt: sameMonth ? Math.max(0, Number(raw.monthOutAmt) || 0) : 0,
    pendingCount: Math.max(0, Number(raw.pendingCount) || 0),
    pendingAmount: Math.max(0, Number(raw.pendingAmount) || 0),
    solarPanelSkus: Math.max(0, Number(raw.solarPanelSkus) || 0),
    solarPanelQty: Math.max(0, Number(raw.solarPanelQty) || 0),
    solarPanelTodayIn: sameDay ? Math.max(0, Number(raw.solarPanelTodayIn) || 0) : 0,
    solarPanelTodayOut: sameDay ? Math.max(0, Number(raw.solarPanelTodayOut) || 0) : 0,
    solarPanelTotalIn: Math.max(0, Number(raw.solarPanelTotalIn) || 0),
    solarPanelTotalOut: Math.max(0, Number(raw.solarPanelTotalOut) || 0),
    batterySkus: Math.max(0, Number(raw.batterySkus) || 0),
    batteryQty: Math.max(0, Number(raw.batteryQty) || 0),
    batteryTodayIn: sameDay ? Math.max(0, Number(raw.batteryTodayIn) || 0) : 0,
    batteryTodayOut: sameDay ? Math.max(0, Number(raw.batteryTodayOut) || 0) : 0,
    batteryTotalIn: Math.max(0, Number(raw.batteryTotalIn) || 0),
    batteryTotalOut: Math.max(0, Number(raw.batteryTotalOut) || 0),
    inverterSkus: Math.max(0, Number(raw.inverterSkus) || 0),
    inverterQty: Math.max(0, Number(raw.inverterQty) || 0),
    inverterTodayIn: sameDay ? Math.max(0, Number(raw.inverterTodayIn) || 0) : 0,
    inverterTodayOut: sameDay ? Math.max(0, Number(raw.inverterTodayOut) || 0) : 0,
    inverterTotalIn: Math.max(0, Number(raw.inverterTotalIn) || 0),
    inverterTotalOut: Math.max(0, Number(raw.inverterTotalOut) || 0),
    otherItemSkus: Math.max(0, Number(raw.otherItemSkus) || 0),
    otherItemQty: Math.max(0, Number(raw.otherItemQty) || 0),
    otherItemTodayIn: sameDay ? Math.max(0, Number(raw.otherItemTodayIn) || 0) : 0,
    otherItemTodayOut: sameDay ? Math.max(0, Number(raw.otherItemTodayOut) || 0) : 0,
    otherItemTotalIn: Math.max(0, Number(raw.otherItemTotalIn) || 0),
    otherItemTotalOut: Math.max(0, Number(raw.otherItemTotalOut) || 0),
  };
}

function catPrefix(cat: ProductCategory): 'solarPanel' | 'battery' | 'inverter' | 'otherItem' {
  if (cat === 'Solar Panel') return 'solarPanel';
  if (cat === 'Battery') return 'battery';
  if (cat === 'Inverter') return 'inverter';
  return 'otherItem';
}

export function applyProductDeltaToStats(
  stats: BranchStats,
  opts: {
    category: ProductCategory;
    prevQty: number | null; // null if new product
    nextQty: number | null; // null if deleted product
  }
): BranchStats {
  const next = { ...stats };
  const p = catPrefix(opts.category);
  const skuKey = `${p}Skus` as keyof BranchStats;
  const qtyKey = `${p}Qty` as keyof BranchStats;

  const wasPresent = opts.prevQty !== null;
  const isPresent = opts.nextQty !== null;
  const oldQ = opts.prevQty ?? 0;
  const newQ = opts.nextQty ?? 0;

  const wasLow = wasPresent && oldQ <= 5 ? 1 : 0;
  const isLow = isPresent && newQ <= 5 ? 1 : 0;
  const wasOut = wasPresent && oldQ === 0 ? 1 : 0;
  const isOut = isPresent && newQ === 0 ? 1 : 0;

  if (!wasPresent && isPresent) {
    next.totalProducts += 1;
    (next[skuKey] as number) += 1;
  } else if (wasPresent && !isPresent) {
    next.totalProducts = Math.max(0, next.totalProducts - 1);
    (next[skuKey] as number) = Math.max(0, (next[skuKey] as number) - 1);
  }

  next.totalUnits = Math.max(0, next.totalUnits + (newQ - oldQ));
  (next[qtyKey] as number) = Math.max(0, (next[qtyKey] as number) + (newQ - oldQ));
  next.lowStockCount = Math.max(0, next.lowStockCount + (isLow - wasLow));
  next.outOfStockCount = Math.max(0, next.outOfStockCount + (isOut - wasOut));
  return next;
}

export function applyHistoryDeltaToStats(
  stats: BranchStats,
  opts: {
    type: 'IN' | 'OUT';
    category: ProductCategory;
    qty: number;
    amount?: number;
    paymentStatus?: string;
    date: string;
    sign?: 1 | -1;
  }
): BranchStats {
  const sign = opts.sign ?? 1;
  const next = { ...stats };
  const q = Math.max(0, Number(opts.qty) || 0) * sign;
  const amt = Math.max(0, Number(opts.amount) || 0) * sign;
  const p = catPrefix(opts.category);

  const isToday = opts.date === next.todayDate;
  const isMonth = (opts.date || '').startsWith(next.monthPrefix);
  const isPending = opts.paymentStatus === 'Pending' || opts.paymentStatus === 'Partial';

  if (opts.type === 'IN') {
    const totalInKey = `${p}TotalIn` as keyof BranchStats;
    (next[totalInKey] as number) = Math.max(0, (next[totalInKey] as number) + q);
    if (isToday) {
      next.todayInQty = Math.max(0, next.todayInQty + q);
      next.todayInAmt = Math.max(0, next.todayInAmt + amt);
      const tInKey = `${p}TodayIn` as keyof BranchStats;
      (next[tInKey] as number) = Math.max(0, (next[tInKey] as number) + q);
    }
    if (isMonth) {
      next.monthInQty = Math.max(0, next.monthInQty + q);
      next.monthInAmt = Math.max(0, next.monthInAmt + amt);
    }
  } else {
    const totalOutKey = `${p}TotalOut` as keyof BranchStats;
    (next[totalOutKey] as number) = Math.max(0, (next[totalOutKey] as number) + q);
    if (isToday) {
      next.todayOutQty = Math.max(0, next.todayOutQty + q);
      next.todayOutAmt = Math.max(0, next.todayOutAmt + amt);
      const tOutKey = `${p}TodayOut` as keyof BranchStats;
      (next[tOutKey] as number) = Math.max(0, (next[tOutKey] as number) + q);
    }
    if (isMonth) {
      next.monthOutQty = Math.max(0, next.monthOutQty + q);
      next.monthOutAmt = Math.max(0, next.monthOutAmt + amt);
    }
  }

  if (isPending) {
    next.pendingCount = Math.max(0, next.pendingCount + sign);
    next.pendingAmount = Math.max(0, next.pendingAmount + amt);
  }
  return next;
}

function safeStatInt(val: unknown): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(10000000000, Math.round(n)));
}

function safeStatAmount(val: unknown): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(10000000000, Math.round(n * 100) / 100));
}

export function toFirestoreBranchStatsPayload(stats: BranchStats, uid: string) {
  const fallbackToday = todayISO();
  const todayDate = BLUEPRINT_LIMITS.DATE_REGEX.test(stats.todayDate || '')
    ? stats.todayDate
    : fallbackToday;
  const monthPrefix = /^[0-9]{4}-[0-9]{2}$/.test(stats.monthPrefix || '')
    ? stats.monthPrefix
    : todayDate.slice(0, 7);

  return {
    branch: normalizeBranch(stats.branch),
    totalProducts: safeStatInt(stats.totalProducts),
    totalUnits: safeStatInt(stats.totalUnits),
    lowStockCount: safeStatInt(stats.lowStockCount),
    outOfStockCount: safeStatInt(stats.outOfStockCount),
    todayDate,
    todayInQty: safeStatInt(stats.todayInQty),
    todayOutQty: safeStatInt(stats.todayOutQty),
    todayInAmt: safeStatAmount(stats.todayInAmt),
    todayOutAmt: safeStatAmount(stats.todayOutAmt),
    monthPrefix,
    monthInQty: safeStatInt(stats.monthInQty),
    monthOutQty: safeStatInt(stats.monthOutQty),
    monthInAmt: safeStatAmount(stats.monthInAmt),
    monthOutAmt: safeStatAmount(stats.monthOutAmt),
    pendingCount: safeStatInt(stats.pendingCount),
    pendingAmount: safeStatAmount(stats.pendingAmount),
    solarPanelSkus: safeStatInt(stats.solarPanelSkus),
    solarPanelQty: safeStatInt(stats.solarPanelQty),
    solarPanelTodayIn: safeStatInt(stats.solarPanelTodayIn),
    solarPanelTodayOut: safeStatInt(stats.solarPanelTodayOut),
    solarPanelTotalIn: safeStatInt(stats.solarPanelTotalIn),
    solarPanelTotalOut: safeStatInt(stats.solarPanelTotalOut),
    batterySkus: safeStatInt(stats.batterySkus),
    batteryQty: safeStatInt(stats.batteryQty),
    batteryTodayIn: safeStatInt(stats.batteryTodayIn),
    batteryTodayOut: safeStatInt(stats.batteryTodayOut),
    batteryTotalIn: safeStatInt(stats.batteryTotalIn),
    batteryTotalOut: safeStatInt(stats.batteryTotalOut),
    inverterSkus: safeStatInt(stats.inverterSkus),
    inverterQty: safeStatInt(stats.inverterQty),
    inverterTodayIn: safeStatInt(stats.inverterTodayIn),
    inverterTodayOut: safeStatInt(stats.inverterTodayOut),
    inverterTotalIn: safeStatInt(stats.inverterTotalIn),
    inverterTotalOut: safeStatInt(stats.inverterTotalOut),
    otherItemSkus: safeStatInt(stats.otherItemSkus),
    otherItemQty: safeStatInt(stats.otherItemQty),
    otherItemTodayIn: safeStatInt(stats.otherItemTodayIn),
    otherItemTodayOut: safeStatInt(stats.otherItemTodayOut),
    otherItemTotalIn: safeStatInt(stats.otherItemTotalIn),
    otherItemTotalOut: safeStatInt(stats.otherItemTotalOut),
    updatedBy: uid,
    updatedAt: serverTimestamp(),
  };
}

/**
 * Recomputes BranchStats (and optionally backfills missing branch/searchTokens on legacy docs)
 * using bounded 350-doc cursor chunks so memory never spikes even at 100k records.
 */
export async function rebuildBranchStatsAndSyncLegacy(opts: {
  branch: BranchId;
  uid: string;
  isAdmin: boolean;
  backfillLegacyTokens?: boolean;
  onProgress?: (msg: string) => void;
}): Promise<BranchStats> {
  const today = todayISO();
  const stats = createEmptyBranchStats(opts.branch, today);
  const CHUNK_SIZE = 350;

  // 1. Scan products in bounded cursor chunks
  let lastProdDoc: DocumentSnapshot<DocumentData> | null = null;
  let scannedProds = 0;

  while (true) {
    const q: Query<DocumentData> = lastProdDoc
      ? query(collection(db, 'products'), limit(CHUNK_SIZE), startAfter(lastProdDoc))
      : query(collection(db, 'products'), limit(CHUNK_SIZE));
    const snap: QuerySnapshot<DocumentData> = await getDocs(q);
    if (snap.empty) break;

    const batch = opts.backfillLegacyTokens ? writeBatch(db) : null;
    let batchWrites = 0;

    for (const d of snap.docs) {
      const data = d.data() as Omit<Product, 'id'>;
      const itemBranch = normalizeBranch(data.branch);
      if (itemBranch === opts.branch) {
        const qty = Math.max(0, Number(data.qty) || 0);
        const p = catPrefix(data.category);
        stats.totalProducts += 1;
        stats.totalUnits += qty;
        if (qty <= 5) stats.lowStockCount += 1;
        if (qty === 0) stats.outOfStockCount += 1;
        (stats[`${p}Skus` as keyof BranchStats] as number) += 1;
        (stats[`${p}Qty` as keyof BranchStats] as number) += qty;
      }

      if (batch && (!data.branch || !Array.isArray(data.searchTokens) || data.searchTokens.length === 0)) {
        const tokens = buildProductSearchTokens({
          category: data.category,
          brand: data.brand,
          model: data.model,
          spec: data.spec,
          serials: data.serials || [],
        });
        if (opts.isAdmin || !data.branch) {
          batch.update(d.ref, {
            branch: itemBranch,
            searchTokens: tokens,
            updatedAt: serverTimestamp(),
          });
          batchWrites += 1;
        }
      }
    }

    if (batch && batchWrites > 0) {
      await batch.commit();
    }

    scannedProds += snap.docs.length;
    opts.onProgress?.(`Synced ${scannedProds.toLocaleString('en-IN')} products…`);
    if (snap.docs.length < CHUNK_SIZE) break;
    lastProdDoc = snap.docs[snap.docs.length - 1];
  }

  // 2. Scan history in bounded cursor chunks
  let lastHistDoc: DocumentSnapshot<DocumentData> | null = null;
  let scannedHist = 0;

  while (true) {
    const q: Query<DocumentData> = lastHistDoc
      ? query(collection(db, 'history'), limit(CHUNK_SIZE), startAfter(lastHistDoc))
      : query(collection(db, 'history'), limit(CHUNK_SIZE));
    const snap: QuerySnapshot<DocumentData> = await getDocs(q);
    if (snap.empty) break;

    const batch = opts.isAdmin && opts.backfillLegacyTokens ? writeBatch(db) : null;
    let batchWrites = 0;

    for (const d of snap.docs) {
      const data = d.data() as Omit<StockHistoryEntry, 'id'>;
      const itemBranch = normalizeBranch(data.branch);
      if (itemBranch === opts.branch) {
        const updated = applyHistoryDeltaToStats(stats, {
          type: data.type === 'OUT' ? 'OUT' : 'IN',
          category: data.category,
          qty: Number(data.qty) || 0,
          amount: Number(data.amount) || 0,
          paymentStatus: data.paymentStatus,
          date: data.date || '',
          sign: 1,
        });
        Object.assign(stats, updated);
      }

      if (batch && (!data.branch || !Array.isArray(data.searchTokens) || data.searchTokens.length === 0)) {
        const tokens = buildHistorySearchTokens({
          type: data.type,
          category: data.category,
          product: data.product,
          brand: data.brand,
          party: data.party,
          date: data.date,
          details: data.details,
          paymentStatus: data.paymentStatus,
        });
        batch.update(d.ref, {
          branch: itemBranch,
          searchTokens: tokens,
          updatedAt: serverTimestamp(),
        });
        batchWrites += 1;
      }
    }

    if (batch && batchWrites > 0) {
      await batch.commit();
    }

    scannedHist += snap.docs.length;
    opts.onProgress?.(`Synced ${scannedHist.toLocaleString('en-IN')} transactions…`);
    if (snap.docs.length < CHUNK_SIZE) break;
    lastHistDoc = snap.docs[snap.docs.length - 1];
  }

  // 3. Optionally backfill vendors searchTokens/branch if Admin requested sync
  if (opts.isAdmin && opts.backfillLegacyTokens) {
    let lastVendDoc: DocumentSnapshot<DocumentData> | null = null;
    while (true) {
      const q: Query<DocumentData> = lastVendDoc
        ? query(collection(db, 'vendors'), limit(CHUNK_SIZE), startAfter(lastVendDoc))
        : query(collection(db, 'vendors'), limit(CHUNK_SIZE));
      const snap: QuerySnapshot<DocumentData> = await getDocs(q);
      if (snap.empty) break;
      const batch = writeBatch(db);
      let writes = 0;
      for (const d of snap.docs) {
        const data = d.data() as Omit<Vendor, 'id'>;
        if (!data.branch || !Array.isArray(data.searchTokens) || data.searchTokens.length === 0) {
          batch.update(d.ref, {
            branch: normalizeBranch(data.branch),
            searchTokens: buildVendorSearchTokens({
              name: data.name,
              phone: data.phone,
              type: data.type,
            }),
          });
          writes += 1;
        }
      }
      if (writes > 0) await batch.commit();
      if (snap.docs.length < CHUNK_SIZE) break;
      lastVendDoc = snap.docs[snap.docs.length - 1];
    }
  }

  await setDoc(doc(db, 'branchStats', opts.branch), toFirestoreBranchStatsPayload(stats, opts.uid));
  return stats;
}

// ---------- Paginated Product Queries (limit + startAfter + getCountFromServer) ----------

async function resolveCursorForPage(
  buildBaseConstraints: () => QueryConstraint[],
  colRef: CollectionReference<DocumentData>,
  page: number,
  pageSize: number,
  cursorMap: Map<number, QueryDocumentSnapshot<DocumentData>>
): Promise<QueryDocumentSnapshot<DocumentData> | null> {
  if (page <= 1) return null;
  const cachedPrev = cursorMap.get(page - 1);
  if (cachedPrev) return cachedPrev;

  // Walk cleanly from the nearest known prior cursor using limit(pageSize)
  let startPage = 1;
  let currentCursor: QueryDocumentSnapshot<DocumentData> | null = null;
  for (let p = page - 1; p >= 1; p -= 1) {
    const c = cursorMap.get(p);
    if (c) {
      startPage = p + 1;
      currentCursor = c;
      break;
    }
  }

  for (let p = startPage; p < page; p += 1) {
    const constraints = buildBaseConstraints();
    if (currentCursor) constraints.push(startAfter(currentCursor));
    constraints.push(limit(pageSize));
    const snap = await getDocs(query(colRef, ...constraints));
    if (snap.empty) return null;
    const last = snap.docs[snap.docs.length - 1];
    cursorMap.set(p, last);
    currentCursor = last;
    if (snap.docs.length < pageSize) break;
  }

  return currentCursor;
}

export async function fetchProductsPage(opts: {
  branch: BranchId;
  category?: string;
  mode?: 'all' | 'available' | 'low';
  search?: string;
  page: number;
  pageSize: PageSizeOption;
  cursorMap: Map<number, QueryDocumentSnapshot<DocumentData>>;
  knownTotalCount?: number | null;
}): Promise<PaginatedResult<Product>> {
  const cleanSearch = (opts.search || '').trim();
  const primaryToken = cleanSearch ? pickPrimarySearchToken(cleanSearch) : null;
  const colRef = collection(db, 'products');

  const buildConstraints = (): QueryConstraint[] => {
    const c: QueryConstraint[] = [where('branch', '==', opts.branch)];
    if (opts.category) {
      c.push(where('category', '==', opts.category));
    }
    if (primaryToken) {
      c.push(where('searchTokens', 'array-contains', primaryToken));
    }
    if (opts.mode === 'low' && !primaryToken) {
      c.push(where('qty', '<=', 5), orderBy('qty', 'asc'));
    } else if (opts.mode === 'available' && !primaryToken) {
      c.push(orderBy('qty', 'desc'));
    } else {
      c.push(orderBy('updatedAt', 'desc'));
    }
    return c;
  };

  try {
    let totalCount = opts.knownTotalCount ?? null;
    if (totalCount === null && !cleanSearch) {
      const countSnap = await getCountFromServer(query(colRef, ...buildConstraints()));
      totalCount = countSnap.data().count;
    }

    const startCursor = await resolveCursorForPage(
      buildConstraints,
      colRef,
      opts.page,
      opts.pageSize,
      opts.cursorMap
    );

    const isMultiTermSearch = Boolean(cleanSearch && cleanSearch.split(/\s+/).length > 1);
    const fetchLimit = isMultiTermSearch || (cleanSearch && opts.mode === 'low') ? Math.min(120, opts.pageSize * 3) : opts.pageSize + 1;

    const pageConstraints = [...buildConstraints()];
    if (startCursor) pageConstraints.push(startAfter(startCursor));
    pageConstraints.push(limit(fetchLimit));

    const snap = await getDocs(query(colRef, ...pageConstraints));
    let docs = snap.docs;
    let hasNextPage = !isMultiTermSearch && docs.length > opts.pageSize;
    if (!isMultiTermSearch && docs.length > opts.pageSize) {
      docs = docs.slice(0, opts.pageSize);
    }

    let items = docs.map((d) => {
      const data = d.data() as Omit<Product, 'id'>;
      return {
        ...data,
        id: d.id,
        qty: Math.max(0, Number(data.qty) || 0),
        serials: Array.isArray(data.serials) ? data.serials : [],
      };
    });

    if (cleanSearch) {
      items = items.filter((p) => matchesProductQuery(p, cleanSearch));
      if (opts.mode === 'low') {
        items = items.filter((p) => (Number(p.qty) || 0) <= 5).sort((a, b) => a.qty - b.qty);
      } else if (opts.mode === 'available') {
        items = items.sort((a, b) => b.qty - a.qty);
      }
      if (items.length > opts.pageSize) {
        hasNextPage = true;
        items = items.slice(0, opts.pageSize);
      }
      if (opts.page === 1 && !hasNextPage) {
        totalCount = items.length;
      }
    }

    const lastCursor = docs.length > 0 ? docs[docs.length - 1] : null;
    if (lastCursor) {
      opts.cursorMap.set(opts.page, lastCursor);
    }

    return { items, totalCount, hasNextPage, lastCursor };
  } catch (err) {
    if (!isMissingIndexError(err)) throw err;
    console.info('Firestore index pending for products query; using bounded single-field fallback.', err);

    // Bounded single-field fallback (zero composite index required)
    const fallbackQuery = primaryToken
      ? query(colRef, where('searchTokens', 'array-contains', primaryToken), limit(250))
      : opts.category
        ? query(colRef, where('category', '==', opts.category), limit(Math.min(500, Math.max(opts.pageSize * 5, 250))))
        : query(colRef, where('branch', '==', opts.branch), limit(Math.min(500, Math.max(opts.pageSize * 5, 250))));

    const snap = await getDocs(fallbackQuery);
    let list = snap.docs
      .map((d) => {
        const data = d.data() as Omit<Product, 'id'>;
        return {
          ...data,
          id: d.id,
          qty: Math.max(0, Number(data.qty) || 0),
          serials: Array.isArray(data.serials) ? data.serials : [],
        };
      })
      .filter((p) => normalizeBranch(p.branch) === opts.branch);

    if (opts.category) list = list.filter((p) => p.category === opts.category);
    if (cleanSearch) list = list.filter((p) => matchesProductQuery(p, cleanSearch));
    if (opts.mode === 'low') {
      list = list.filter((p) => (Number(p.qty) || 0) <= 5).sort((a, b) => a.qty - b.qty);
    } else if (opts.mode === 'available') {
      list.sort((a, b) => b.qty - a.qty);
    }

    const start = (opts.page - 1) * opts.pageSize;
    const paged = list.slice(start, start + opts.pageSize);
    return {
      items: paged,
      totalCount: list.length,
      hasNextPage: start + opts.pageSize < list.length,
      lastCursor: null,
      usedFallback: true,
    };
  }
}

export async function fetchProductRowMetaMap(products: Product[]): Promise<Map<string, ProductRowMeta>> {
  const map = new Map<string, ProductRowMeta>();
  const today = todayISO();

  products.forEach((p) => {
    const fallbackDate = p.createdAt ? formatFirestoreDate(p.createdAt).split(',')[0] : '—';
    map.set(p.id, {
      todayIn: 0,
      todayOut: 0,
      lastPurchaseDate: fallbackDate === 'Never logged in' ? '—' : fallbackDate,
      lastVendor: '',
      replacementText: '—',
    });
  });

  if (products.length === 0) return map;

  const ids = products.map((p) => p.id);
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += 10) {
    chunks.push(ids.slice(i, i + 10));
  }

  await Promise.all(
    chunks.map(async (chunkIds) => {
      try {
        let snap;
        try {
          snap = await getDocs(
            query(
              collection(db, 'history'),
              where('productId', 'in', chunkIds),
              orderBy('createdAt', 'desc'),
              limit(60)
            )
          );
        } catch (err) {
          if (!isMissingIndexError(err)) throw err;
          snap = await getDocs(
            query(collection(db, 'history'), where('productId', 'in', chunkIds), limit(60))
          );
        }

        const latestInDate = new Map<string, string>();
        const repNotes = new Map<string, string[]>();

        snap.docs.forEach((d) => {
          const h = d.data() as StockHistoryEntry;
          const entry = map.get(h.productId);
          if (!entry) return;
          const qty = Number(h.qty) || 0;
          if (h.date === today) {
            if (h.type === 'IN') entry.todayIn += qty;
            else entry.todayOut += qty;
          }
          if (h.type === 'IN') {
            const prevD = latestInDate.get(h.productId) || '';
            if (!prevD || (h.date && h.date > prevD)) {
              latestInDate.set(h.productId, h.date || '');
              entry.lastPurchaseDate = h.date || entry.lastPurchaseDate;
              entry.lastVendor = h.party || '';
            }
          }
          if ((h.details || '').toLowerCase().includes('replacement')) {
            const arr = repNotes.get(h.productId) || [];
            arr.push(
              `${h.type === 'IN' ? 'Received' : 'Given'} (${qty}): ${(h.details || '').split('|')[0].trim()}`
            );
            repNotes.set(h.productId, arr);
          }
        });

        repNotes.forEach((notes, pid) => {
          const entry = map.get(pid);
          if (entry && notes.length > 0) {
            entry.replacementText = notes.slice(0, 3).join(' | ');
          }
        });
      } catch {
        // Non-blocking row meta enrichment
      }
    })
  );

  return map;
}

// ---------- Paginated History Queries ----------

export async function fetchHistoryPage(opts: {
  branch: BranchId;
  type?: '' | 'IN' | 'OUT';
  category?: string;
  dateScope?: '' | 'today' | 'month' | 'custom';
  customFrom?: string;
  customTo?: string;
  payment?: '' | 'pending';
  search?: string;
  page: number;
  pageSize: PageSizeOption;
  cursorMap: Map<number, QueryDocumentSnapshot<DocumentData>>;
  knownTotalCount?: number | null;
}): Promise<PaginatedResult<StockHistoryEntry>> {
  const cleanSearch = (opts.search || '').trim();
  const primaryToken = cleanSearch ? pickPrimarySearchToken(cleanSearch) : null;
  const colRef = collection(db, 'history');
  const today = todayISO();
  const monthStart = `${today.slice(0, 7)}-01`;
  const rangeFrom =
    opts.dateScope === 'custom' && opts.customFrom ? opts.customFrom : '';
  const rangeTo =
    opts.dateScope === 'custom' && opts.customTo ? opts.customTo : '';
  const normFrom = rangeFrom && rangeTo ? (rangeFrom <= rangeTo ? rangeFrom : rangeTo) : rangeFrom || rangeTo;
  const normTo = rangeFrom && rangeTo ? (rangeFrom <= rangeTo ? rangeTo : rangeFrom) : rangeTo || rangeFrom;

  const buildConstraints = (): QueryConstraint[] => {
    const c: QueryConstraint[] = [where('branch', '==', opts.branch)];
    if (opts.type) c.push(where('type', '==', opts.type));
    if (opts.category) c.push(where('category', '==', opts.category));
    if (opts.payment === 'pending') {
      c.push(where('paymentStatus', 'in', ['Pending', 'Partial']));
    }
    if (opts.dateScope === 'today') {
      c.push(where('date', '==', today));
    } else if (opts.dateScope === 'month') {
      c.push(where('date', '>=', monthStart));
    } else if (opts.dateScope === 'custom' && normFrom && normTo) {
      c.push(where('date', '>=', normFrom), where('date', '<=', normTo));
    }
    if (primaryToken) {
      c.push(where('searchTokens', 'array-contains', primaryToken));
    }
    c.push(orderBy('createdAt', 'desc'));
    return c;
  };

  try {
    let totalCount = opts.knownTotalCount ?? null;
    let totalQty: number | null = null;
    let totalAmount: number | null = null;

    if (totalCount === null && !cleanSearch) {
      const baseQ = query(colRef, ...buildConstraints());
      try {
        const [countSnap, aggSnap] = await Promise.all([
          getCountFromServer(baseQ),
          getAggregateFromServer(baseQ, {
            totalQty: sum('qty'),
            totalAmount: sum('amount'),
          }),
        ]);
        totalCount = countSnap.data().count;
        totalQty = Number(aggSnap.data().totalQty || 0);
        totalAmount = Number(aggSnap.data().totalAmount || 0);
      } catch {
        const countSnap = await getCountFromServer(baseQ);
        totalCount = countSnap.data().count;
      }
    }

    const startCursor = await resolveCursorForPage(
      buildConstraints,
      colRef,
      opts.page,
      opts.pageSize,
      opts.cursorMap
    );

    const isMultiTerm = Boolean(cleanSearch && cleanSearch.split(/\s+/).length > 1);
    const fetchLimit = isMultiTerm ? Math.min(120, opts.pageSize * 3) : opts.pageSize + 1;
    const pageConstraints = [...buildConstraints()];
    if (startCursor) pageConstraints.push(startAfter(startCursor));
    pageConstraints.push(limit(fetchLimit));

    const snap = await getDocs(query(colRef, ...pageConstraints));
    let docs = snap.docs;
    let hasNextPage = !isMultiTerm && docs.length > opts.pageSize;
    if (!isMultiTerm && docs.length > opts.pageSize) {
      docs = docs.slice(0, opts.pageSize);
    }

    let items = docs.map((d) => ({ ...(d.data() as Omit<StockHistoryEntry, 'id'>), id: d.id }));
    if (cleanSearch) {
      items = items.filter((h) => matchesHistoryQuery(h, cleanSearch));
      if (items.length > opts.pageSize) {
        hasNextPage = true;
        items = items.slice(0, opts.pageSize);
      }
      if (opts.page === 1 && !hasNextPage) {
        totalCount = items.length;
      }
    }

    const lastCursor = docs.length > 0 ? docs[docs.length - 1] : null;
    if (lastCursor) opts.cursorMap.set(opts.page, lastCursor);

    return { items, totalCount, hasNextPage, lastCursor, totalQty, totalAmount };
  } catch (err) {
    if (!isMissingIndexError(err)) throw err;
    console.info('Firestore index pending for history query; using bounded fallback.', err);

    const fallbackQ = primaryToken
      ? query(colRef, where('searchTokens', 'array-contains', primaryToken), limit(250))
      : query(colRef, where('branch', '==', opts.branch), limit(Math.min(500, Math.max(opts.pageSize * 5, 250))));

    const snap = await getDocs(fallbackQ);
    let list = snap.docs
      .map((d) => ({ ...(d.data() as Omit<StockHistoryEntry, 'id'>), id: d.id }))
      .filter((h) => normalizeBranch(h.branch) === opts.branch);

    if (opts.type) list = list.filter((h) => h.type === opts.type);
    if (opts.category) list = list.filter((h) => h.category === opts.category);
    if (opts.dateScope === 'today') list = list.filter((h) => h.date === today);
    if (opts.dateScope === 'month') list = list.filter((h) => (h.date || '').startsWith(today.slice(0, 7)));
    if (opts.dateScope === 'custom' && normFrom && normTo) {
      list = list.filter((h) => {
        const d = h.date || '';
        return d >= normFrom && d <= normTo;
      });
    }
    if (opts.payment === 'pending') {
      list = list.filter((h) => h.paymentStatus === 'Pending' || h.paymentStatus === 'Partial');
    }
    if (cleanSearch) list = list.filter((h) => matchesHistoryQuery(h, cleanSearch));

    list.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    const start = (opts.page - 1) * opts.pageSize;
    return {
      items: list.slice(start, start + opts.pageSize),
      totalCount: list.length,
      hasNextPage: start + opts.pageSize < list.length,
      lastCursor: null,
      usedFallback: true,
    };
  }
}

// ---------- Paginated Vendors Queries ----------

export async function fetchVendorsPage(opts: {
  branch: BranchId;
  type?: '' | VendorType;
  search?: string;
  page: number;
  pageSize: PageSizeOption;
  cursorMap: Map<number, QueryDocumentSnapshot<DocumentData>>;
  knownTotalCount?: number | null;
}): Promise<PaginatedResult<Vendor>> {
  const cleanSearch = (opts.search || '').trim();
  const primaryToken = cleanSearch ? pickPrimarySearchToken(cleanSearch) : null;
  const colRef = collection(db, 'vendors');

  const buildConstraints = (): QueryConstraint[] => {
    const c: QueryConstraint[] = [where('branch', '==', opts.branch)];
    if (opts.type) c.push(where('type', '==', opts.type));
    if (primaryToken) c.push(where('searchTokens', 'array-contains', primaryToken));
    c.push(orderBy('name', 'asc'));
    return c;
  };

  try {
    let totalCount = opts.knownTotalCount ?? null;
    if (totalCount === null && !cleanSearch) {
      const countSnap = await getCountFromServer(query(colRef, ...buildConstraints()));
      totalCount = countSnap.data().count;
    }

    const startCursor = await resolveCursorForPage(
      buildConstraints,
      colRef,
      opts.page,
      opts.pageSize,
      opts.cursorMap
    );

    const isMultiTerm = Boolean(cleanSearch && cleanSearch.split(/\s+/).length > 1);
    const fetchLimit = isMultiTerm ? Math.min(120, opts.pageSize * 3) : opts.pageSize + 1;
    const pageConstraints = [...buildConstraints()];
    if (startCursor) pageConstraints.push(startAfter(startCursor));
    pageConstraints.push(limit(fetchLimit));

    const snap = await getDocs(query(colRef, ...pageConstraints));
    let docs = snap.docs;
    let hasNextPage = !isMultiTerm && docs.length > opts.pageSize;
    if (!isMultiTerm && docs.length > opts.pageSize) {
      docs = docs.slice(0, opts.pageSize);
    }

    let items = docs.map((d) => ({ ...(d.data() as Omit<Vendor, 'id'>), id: d.id }));
    if (cleanSearch) {
      items = items.filter((v) => matchesVendorQuery(v, cleanSearch));
      if (items.length > opts.pageSize) {
        hasNextPage = true;
        items = items.slice(0, opts.pageSize);
      }
      if (opts.page === 1 && !hasNextPage) {
        totalCount = items.length;
      }
    }

    const lastCursor = docs.length > 0 ? docs[docs.length - 1] : null;
    if (lastCursor) opts.cursorMap.set(opts.page, lastCursor);

    return { items, totalCount, hasNextPage, lastCursor };
  } catch (err) {
    if (!isMissingIndexError(err)) throw err;
    console.info('Firestore index pending for vendors query; using bounded fallback.', err);

    const fallbackQ = primaryToken
      ? query(colRef, where('searchTokens', 'array-contains', primaryToken), limit(250))
      : query(colRef, where('branch', '==', opts.branch), limit(Math.min(500, Math.max(opts.pageSize * 5, 250))));

    const snap = await getDocs(fallbackQ);
    let list = snap.docs
      .map((d) => ({ ...(d.data() as Omit<Vendor, 'id'>), id: d.id }))
      .filter((v) => normalizeBranch(v.branch) === opts.branch);
    if (opts.type) list = list.filter((v) => v.type === opts.type);
    if (cleanSearch) list = list.filter((v) => matchesVendorQuery(v, cleanSearch));
    list.sort((a, b) => a.name.localeCompare(b.name));

    const start = (opts.page - 1) * opts.pageSize;
    return {
      items: list.slice(start, start + opts.pageSize),
      totalCount: list.length,
      hasNextPage: start + opts.pageSize < list.length,
      lastCursor: null,
      usedFallback: true,
    };
  }
}

// ---------- On-Demand Bounded Lookups (Pickers, Duplicate Checks, Dashboard Search) ----------

function mapSafeProduct(id: string, raw: Omit<Product, 'id'>): Product {
  return {
    ...raw,
    id,
    qty: Math.max(0, Number(raw.qty) || 0),
    serials: Array.isArray(raw.serials) ? raw.serials : [],
  };
}

export async function searchInStockProducts(opts: {
  branch: BranchId;
  category?: ProductCategory;
  search?: string;
  maxResults?: number;
}): Promise<Product[]> {
  const max = opts.maxResults ?? 20;
  const cleanSearch = (opts.search || '').trim();
  const primaryToken = cleanSearch ? pickPrimarySearchToken(cleanSearch) : null;
  const colRef = collection(db, 'products');

  try {
    const constraints: QueryConstraint[] = [where('branch', '==', opts.branch)];
    if (opts.category) constraints.push(where('category', '==', opts.category));
    if (primaryToken) {
      constraints.push(where('searchTokens', 'array-contains', primaryToken));
      constraints.push(orderBy('updatedAt', 'desc'));
    } else {
      constraints.push(where('qty', '>', 0), orderBy('qty', 'desc'));
    }
    constraints.push(limit(primaryToken ? max * 2 : max));
    const snap = await getDocs(query(colRef, ...constraints));
    let items = snap.docs
      .map((d) => mapSafeProduct(d.id, d.data() as Omit<Product, 'id'>))
      .filter((p) => (Number(p.qty) || 0) > 0);
    if (cleanSearch) items = items.filter((p) => matchesProductQuery(p, cleanSearch));
    if (items.length > 0 || opts.branch !== 'gursahaiganj') {
      return items.slice(0, max);
    }
  } catch (err) {
    if (!isMissingIndexError(err)) throw err;
  }

  // Fallback for pending composite index or legacy Gursahaiganj docs missing `branch`
  const snap = await getDocs(
    primaryToken
      ? query(colRef, where('searchTokens', 'array-contains', primaryToken), limit(80))
      : opts.category
        ? query(colRef, where('category', '==', opts.category), limit(150))
        : query(colRef, where('branch', '==', opts.branch), limit(150))
  );
  let items = snap.docs
    .map((d) => mapSafeProduct(d.id, d.data() as Omit<Product, 'id'>))
    .filter((p) => normalizeBranch(p.branch) === opts.branch && (Number(p.qty) || 0) > 0);
  if (opts.category) items = items.filter((p) => p.category === opts.category);
  if (cleanSearch) items = items.filter((p) => matchesProductQuery(p, cleanSearch));
  return items.slice(0, max);
}

export async function searchBranchVendors(opts: {
  branch: BranchId;
  search?: string;
  maxResults?: number;
}): Promise<Vendor[]> {
  const max = opts.maxResults ?? 25;
  const cleanSearch = (opts.search || '').trim();
  const primaryToken = cleanSearch ? pickPrimarySearchToken(cleanSearch) : null;
  const colRef = collection(db, 'vendors');

  try {
    const constraints: QueryConstraint[] = [where('branch', '==', opts.branch)];
    if (primaryToken) {
      constraints.push(where('searchTokens', 'array-contains', primaryToken));
    }
    constraints.push(orderBy('name', 'asc'), limit(cleanSearch ? max * 2 : max));
    const snap = await getDocs(query(colRef, ...constraints));
    let items = snap.docs.map((d) => ({ ...(d.data() as Omit<Vendor, 'id'>), id: d.id }));
    if (cleanSearch) items = items.filter((v) => matchesVendorQuery(v, cleanSearch));
    if (items.length > 0 || opts.branch !== 'gursahaiganj') {
      return items.slice(0, max);
    }
  } catch (err) {
    if (!isMissingIndexError(err)) throw err;
  }

  const snap = await getDocs(
    primaryToken
      ? query(colRef, where('searchTokens', 'array-contains', primaryToken), limit(60))
      : query(colRef, limit(100))
  );
  let items = snap.docs
    .map((d) => ({ ...(d.data() as Omit<Vendor, 'id'>), id: d.id }))
    .filter((v) => normalizeBranch(v.branch) === opts.branch);
  items.sort((a, b) => a.name.localeCompare(b.name));
  if (cleanSearch) items = items.filter((v) => matchesVendorQuery(v, cleanSearch));
  return items.slice(0, max);
}

export async function findProductByKey(
  branch: BranchId,
  productKey: string
): Promise<Product | null> {
  const colRef = collection(db, 'products');
  try {
    const snap = await getDocs(
      query(colRef, where('branch', '==', branch), where('productKey', '==', productKey), limit(1))
    );
    if (!snap.empty) {
      const d = snap.docs[0];
      return mapSafeProduct(d.id, d.data() as Omit<Product, 'id'>);
    }
  } catch (err) {
    if (!isMissingIndexError(err)) throw err;
  }

  // Fallback for pending composite index or legacy Gursahaiganj docs missing `branch`
  const fallbackSnap = await getDocs(query(colRef, where('productKey', '==', productKey), limit(5)));
  const match = fallbackSnap.docs.find((d) => normalizeBranch(d.data().branch) === branch);
  return match ? mapSafeProduct(match.id, match.data() as Omit<Product, 'id'>) : null;
}

const brandCache = new Map<string, { ts: number; brands: string[] }>();

export async function fetchDistinctBranchBrands(
  branch: BranchId,
  refreshKey = 0
): Promise<string[]> {
  const cacheKey = `${branch}:${refreshKey}`;
  const cached = brandCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < 120_000) {
    return cached.brands;
  }

  const colRef = collection(db, 'products');
  let docs;
  try {
    const snap = await getDocs(query(colRef, where('branch', '==', branch), limit(250)));
    docs = snap.docs;
  } catch {
    const snap = await getDocs(query(colRef, limit(250)));
    docs = snap.docs.filter((d) => normalizeBranch(d.data().branch) === branch);
  }

  const seen = new Map<string, string>();
  for (const d of docs) {
    const raw = String(d.data().brand || '').trim();
    if (!raw) continue;
    const key = raw.toLowerCase();
    if (!seen.has(key)) seen.set(key, raw);
  }
  const brands = Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
  brandCache.set(cacheKey, { ts: Date.now(), brands });
  return brands;
}

/**
 * Matches an existing product SKU for inward stock aggregation:
 * 1. Exact productKey match (fast indexed 1-doc lookup).
 * 2. Case-insensitive brand + normalized wattage/capacity/spec match within the same branch & category
 *    (preferring matching model first, otherwise merging by brand + wattage so quantities entered on
 *    any date sum into one stock total while history continues keeping separate date-wise entries).
 */
export async function findProductForInwardAggregation(opts: {
  branch: BranchId;
  category: ProductCategory;
  brand: string;
  model?: string;
  spec?: string;
}): Promise<Product | null> {
  const cleanBrand = opts.brand.trim();
  const cleanModel = (opts.model || '').trim();
  const cleanSpec = (opts.spec || '').trim();
  if (!cleanBrand) return null;

  const exactKey = buildProductKey({
    branch: opts.branch,
    category: opts.category,
    brand: cleanBrand,
    model: cleanModel,
    spec: cleanSpec,
  });
  const exact = await findProductByKey(opts.branch, exactKey);
  if (exact) return exact;

  const normBrand = cleanBrand.toLowerCase();
  const normModel = cleanModel.toLowerCase();
  const normSpec = normalizeSpecForMatch(opts.category, cleanSpec);

  const colRef = collection(db, 'products');
  let candidateDocs;
  try {
    const snap = await getDocs(
      query(
        colRef,
        where('branch', '==', opts.branch),
        where('category', '==', opts.category),
        limit(250)
      )
    );
    candidateDocs = snap.docs;
  } catch (err) {
    if (!isMissingIndexError(err)) throw err;
    const snap = await getDocs(query(colRef, where('branch', '==', opts.branch), limit(250)));
    candidateDocs = snap.docs.filter((d) => d.data().category === opts.category);
  }

  // Also cover legacy docs missing `branch` when targeting gursahaiganj
  const candidates = candidateDocs
    .map((d) => mapSafeProduct(d.id, d.data() as Omit<Product, 'id'>))
    .filter(
      (p) =>
        normalizeBranch(p.branch) === opts.branch &&
        p.category === opts.category &&
        p.brand.trim().toLowerCase() === normBrand
    );

  if (candidates.length === 0) return null;

  // Priority 1: matching brand + normalized spec + normalized model
  const exactBrandSpecModel = candidates.find(
    (p) =>
      normalizeSpecForMatch(p.category, p.spec) === normSpec &&
      (p.model || '').trim().toLowerCase() === normModel
  );
  if (exactBrandSpecModel) return exactBrandSpecModel;

  // Priority 2: when wattage/capacity/spec is specified, aggregate by brand + wattage
  // (prefer highest qty SKU if multiple legacy rows existed)
  if (normSpec) {
    const sameBrandAndSpec = candidates
      .filter((p) => normalizeSpecForMatch(p.category, p.spec) === normSpec)
      .sort((a, b) => (Number(b.qty) || 0) - (Number(a.qty) || 0));
    if (sameBrandAndSpec.length > 0) return sameBrandAndSpec[0];
  }

  return null;
}

export async function getProductById(productId: string): Promise<Product | null> {
  const snap = await getDoc(doc(db, 'products', productId));
  return snap.exists() ? mapSafeProduct(snap.id, snap.data() as Omit<Product, 'id'>) : null;
}

const catProductsCache = new Map<string, { ts: number; items: Product[] }>();

export async function fetchBranchCategoryProducts(opts: {
  branch: BranchId;
  category: ProductCategory;
  refreshKey?: number;
}): Promise<Product[]> {
  const key = `${opts.branch}:${opts.category}:${opts.refreshKey ?? 0}`;
  const cached = catProductsCache.get(key);
  if (cached && Date.now() - cached.ts < 60_000) {
    return cached.items;
  }

  const colRef = collection(db, 'products');
  let docs;
  try {
    const snap = await getDocs(
      query(
        colRef,
        where('branch', '==', opts.branch),
        where('category', '==', opts.category),
        limit(250)
      )
    );
    docs = snap.docs;
  } catch {
    try {
      const snap = await getDocs(query(colRef, where('branch', '==', opts.branch), limit(250)));
      docs = snap.docs.filter((d) => d.data().category === opts.category);
    } catch {
      const snap = await getDocs(query(colRef, limit(250)));
      docs = snap.docs.filter(
        (d) =>
          normalizeBranch(d.data().branch) === opts.branch && d.data().category === opts.category
      );
    }
  }

  const items = docs
    .map((d) => mapSafeProduct(d.id, d.data() as Omit<Product, 'id'>))
    .filter((p) => normalizeBranch(p.branch) === opts.branch && p.category === opts.category)
    .sort((a, b) => {
      const qa = Number(a.qty) || 0;
      const qb = Number(b.qty) || 0;
      if (qa === 0 && qb > 0) return -1;
      if (qb === 0 && qa > 0) return 1;
      return `${a.brand} ${a.spec}`.localeCompare(`${b.brand} ${b.spec}`);
    });

  catProductsCache.set(key, { ts: Date.now(), items });
  return items;
}

export async function getCategoryTotalsSummary(opts: {
  branch: BranchId;
  category: ProductCategory;
}): Promise<{ available: number; totalIn: number; totalOut: number; skus: number }> {
  const prodCol = collection(db, 'products');
  const histCol = collection(db, 'history');

  try {
    const prodQ = query(prodCol, where('branch', '==', opts.branch), where('category', '==', opts.category));
    const inQ = query(
      histCol,
      where('branch', '==', opts.branch),
      where('category', '==', opts.category),
      where('type', '==', 'IN')
    );
    const outQ = query(
      histCol,
      where('branch', '==', opts.branch),
      where('category', '==', opts.category),
      where('type', '==', 'OUT')
    );

    const [prodAgg, prodCount, inAgg, outAgg] = await Promise.all([
      getAggregateFromServer(prodQ, { total: sum('qty') }),
      getCountFromServer(prodQ),
      getAggregateFromServer(inQ, { total: sum('qty') }),
      getAggregateFromServer(outQ, { total: sum('qty') }),
    ]);

    return {
      available: Number(prodAgg.data().total || 0),
      skus: prodCount.data().count,
      totalIn: Number(inAgg.data().total || 0),
      totalOut: Number(outAgg.data().total || 0),
    };
  } catch {
    // Fallback to branchStats doc if aggregate index is pending
    const statsSnap = await getDoc(doc(db, 'branchStats', opts.branch));
    if (statsSnap.exists()) {
      const s = normalizeStatsForToday(statsSnap.data() as BranchStats, opts.branch);
      const p = catPrefix(opts.category);
      return {
        available: Number(s[`${p}Qty` as keyof BranchStats] || 0),
        skus: Number(s[`${p}Skus` as keyof BranchStats] || 0),
        totalIn: Number(s[`${p}TotalIn` as keyof BranchStats] || 0),
        totalOut: Number(s[`${p}TotalOut` as keyof BranchStats] || 0),
      };
    }
    return { available: 0, totalIn: 0, totalOut: 0, skus: 0 };
  }
}

export async function fetchBoundedHistoryForReports(opts: {
  branch: BranchId;
  startDate: string;
  endDate: string;
  category?: 'ALL' | ProductCategory;
  maxRows?: number;
}): Promise<{ rows: StockHistoryEntry[]; truncated: boolean }> {
  const cap = opts.maxRows ?? 1500;
  const colRef = collection(db, 'history');
  try {
    const constraints: QueryConstraint[] = [
      where('branch', '==', opts.branch),
      where('date', '>=', opts.startDate),
      where('date', '<=', opts.endDate),
    ];
    if (opts.category && opts.category !== 'ALL') {
      constraints.push(where('category', '==', opts.category));
    }
    constraints.push(orderBy('date', 'desc'), limit(cap + 1));
    const snap = await getDocs(query(colRef, ...constraints));
    const truncated = snap.docs.length > cap;
    const rows = snap.docs
      .slice(0, cap)
      .map((d) => ({ ...(d.data() as Omit<StockHistoryEntry, 'id'>), id: d.id }));
    return { rows, truncated };
  } catch (err) {
    if (!isMissingIndexError(err)) throw err;
    const snap = await getDocs(query(colRef, where('branch', '==', opts.branch), limit(cap)));
    const rows = snap.docs
      .map((d) => ({ ...(d.data() as Omit<StockHistoryEntry, 'id'>), id: d.id }))
      .filter((h) => {
        if (opts.category && opts.category !== 'ALL' && h.category !== opts.category) return false;
        const d = h.date || '';
        return d >= opts.startDate && d <= opts.endDate;
      });
    return { rows, truncated: snap.docs.length >= cap };
  }
}

export async function fetchAllCollectionChunked<T extends { id: string }>(opts: {
  collectionName: 'products' | 'history' | 'vendors';
  branch?: BranchId;
  chunkSize?: number;
  onChunkProgress?: (loadedCount: number) => void;
}): Promise<T[]> {
  const size = opts.chunkSize ?? 450;
  const colRef = collection(db, opts.collectionName);
  const out: T[] = [];
  let cursor: DocumentSnapshot<DocumentData> | null = null;

  while (true) {
    const constraints: QueryConstraint[] = [];
    if (opts.branch) constraints.push(where('branch', '==', opts.branch));
    if (cursor) constraints.push(startAfter(cursor));
    constraints.push(limit(size));

    const snap = await getDocs(query(colRef, ...constraints));
    if (snap.empty) break;

    for (const d of snap.docs) {
      out.push({ ...(d.data() as Omit<T, 'id'>), id: d.id } as T);
    }
    opts.onChunkProgress?.(out.length);
    if (snap.docs.length < size) break;
    cursor = snap.docs[snap.docs.length - 1];
  }

  return out;
}

export async function getBranchCountsOverview(branch: BranchId): Promise<{
  branchProducts: number;
  branchHistory: number;
  branchVendors: number;
  allProducts: number;
}> {
  const [bp, bh, bv, ap] = await Promise.all([
    getCountFromServer(query(collection(db, 'products'), where('branch', '==', branch))),
    getCountFromServer(query(collection(db, 'history'), where('branch', '==', branch))),
    getCountFromServer(query(collection(db, 'vendors'), where('branch', '==', branch))),
    getCountFromServer(collection(db, 'products')),
  ]);
  return {
    branchProducts: bp.data().count,
    branchHistory: bh.data().count,
    branchVendors: bv.data().count,
    allProducts: ap.data().count,
  };
}

export async function findDuplicateHistoryEntry(opts: {
  branch: BranchId;
  type: 'IN' | 'OUT';
  date: string;
  party: string;
  productId?: string;
  refNeedle: string;
}): Promise<boolean> {
  const needle = opts.refNeedle.trim().toLowerCase();
  if (!needle) return false;
  try {
    const constraints: QueryConstraint[] = [
      where('branch', '==', opts.branch),
      where('date', '==', opts.date),
      where('type', '==', opts.type),
      limit(25),
    ];
    const snap = await getDocs(query(collection(db, 'history'), ...constraints));
    return snap.docs.some((d) => {
      const h = d.data() as StockHistoryEntry;
      if (opts.productId && h.productId !== opts.productId) return false;
      return (
        h.party.toLowerCase() === opts.party.trim().toLowerCase() &&
        (h.details || '').toLowerCase().includes(needle)
      );
    });
  } catch {
    return false;
  }
}

export async function findVendorByExactName(
  branch: BranchId,
  name: string
): Promise<Vendor | null> {
  const token = pickPrimarySearchToken(name);
  if (!token) return null;
  try {
    const snap = await getDocs(
      query(
        collection(db, 'vendors'),
        where('branch', '==', branch),
        where('searchTokens', 'array-contains', token),
        limit(20)
      )
    );
    const clean = name.trim().toLowerCase();
    const hit = snap.docs.find((d) => String(d.data().name || '').trim().toLowerCase() === clean);
    return hit ? { ...(hit.data() as Omit<Vendor, 'id'>), id: hit.id } : null;
  } catch {
    const snap = await getDocs(
      query(collection(db, 'vendors'), where('branch', '==', branch), limit(100))
    );
    const clean = name.trim().toLowerCase();
    const hit = snap.docs.find((d) => String(d.data().name || '').trim().toLowerCase() === clean);
    return hit ? { ...(hit.data() as Omit<Vendor, 'id'>), id: hit.id } : null;
  }
}

export function normalizeProductPayload(input: {
  category: ProductCategory;
  brand: string;
  model?: string;
  spec?: string;
  serials?: string[];
  branch: BranchId;
}) {
  const brand = clampStr(input.brand, BLUEPRINT_LIMITS.BRAND_MAX);
  const model = clampStr(input.model || '', BLUEPRINT_LIMITS.MODEL_MAX);
  const spec = clampStr(input.spec || '', BLUEPRINT_LIMITS.SPEC_MAX);
  const serials = (input.serials || [])
    .map((s) => clampStr(s, BLUEPRINT_LIMITS.SERIAL_ITEM_MAX))
    .filter(Boolean)
    .slice(0, BLUEPRINT_LIMITS.SERIALS_MAX_COUNT);
  const productKey = buildProductKey({
    category: input.category,
    brand,
    model,
    spec,
    branch: input.branch,
  });
  const searchTokens = buildProductSearchTokens({
    category: input.category,
    brand,
    model,
    spec,
    serials,
  });
  return { brand, model, spec, serials, productKey, searchTokens };
}

// ---------- Dashboard Stock Alert Pagination (Out of Stock & Low Stock) ----------

export async function fetchAlertProductsPage(opts: {
  branch: BranchId;
  alertType: 'out' | 'low';
  page: number;
  pageSize?: number;
  cursorMap: Map<number, QueryDocumentSnapshot<DocumentData>>;
  knownTotalCount?: number | null;
}): Promise<PaginatedResult<Product>> {
  const size = Math.max(1, opts.pageSize ?? 5);
  const colRef = collection(db, 'products');

  const buildConstraints = (): QueryConstraint[] => {
    const c: QueryConstraint[] = [where('branch', '==', opts.branch)];
    if (opts.alertType === 'out') {
      c.push(where('qty', '==', 0));
    } else {
      c.push(where('qty', '>', 0), where('qty', '<=', 5), orderBy('qty', 'asc'));
    }
    return c;
  };

  try {
    let totalCount = opts.knownTotalCount ?? null;
    if (totalCount === null) {
      const countSnap = await getCountFromServer(query(colRef, ...buildConstraints()));
      totalCount = countSnap.data().count;
    }

    const startCursor = await resolveCursorForPage(
      buildConstraints,
      colRef,
      opts.page,
      size,
      opts.cursorMap
    );

    const pageConstraints = [...buildConstraints()];
    if (startCursor) pageConstraints.push(startAfter(startCursor));
    pageConstraints.push(limit(size + 1));

    const snap = await getDocs(query(colRef, ...pageConstraints));
    let docs = snap.docs;
    const hasNextPage = docs.length > size;
    if (hasNextPage) {
      docs = docs.slice(0, size);
    }

    const items = docs.map((d) => ({ ...(d.data() as Omit<Product, 'id'>), id: d.id }));
    const lastCursor = docs.length > 0 ? docs[docs.length - 1] : null;
    if (lastCursor) {
      opts.cursorMap.set(opts.page, lastCursor);
    }

    return { items, totalCount, hasNextPage, lastCursor };
  } catch (err) {
    if (!isMissingIndexError(err)) throw err;
    const snap = await getDocs(query(colRef, where('branch', '==', opts.branch), limit(250)));
    const filtered = snap.docs
      .map((d) => ({ ...(d.data() as Omit<Product, 'id'>), id: d.id }))
      .filter((p) => {
        if (normalizeBranch(p.branch) !== opts.branch) return false;
        const q = Number(p.qty) || 0;
        return opts.alertType === 'out' ? q === 0 : q > 0 && q <= 5;
      })
      .sort((a, b) => (Number(a.qty) || 0) - (Number(b.qty) || 0));

    const start = (opts.page - 1) * size;
    return {
      items: filtered.slice(start, start + size),
      totalCount: filtered.length,
      hasNextPage: start + size < filtered.length,
      lastCursor: null,
      usedFallback: true,
    };
  }
}

// ---------- Dashboard Monthly Sales vs Purchase Summary (Cached & Bounded) ----------

export interface MonthlySalesPurchasePoint {
  monthKey: string;
  label: string;
  salesQty: number;
  purchaseQty: number;
  salesAmt: number;
  purchaseAmt: number;
}

export interface DashboardPeriodTotals {
  salesQty: number;
  salesAmt: number;
  purchaseQty: number;
  purchaseAmt: number;
}

const MONTH_SHORT_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function buildRecentMonthsMeta(monthsCount: number, todayIso: string) {
  const [yStr, mStr] = todayIso.split('-');
  const baseYear = Number(yStr) || new Date().getFullYear();
  const baseMonthIdx = (Number(mStr) || new Date().getMonth() + 1) - 1;
  const out: { monthKey: string; label: string; start: string; end: string }[] = [];

  for (let offset = -(monthsCount - 1); offset <= 0; offset += 1) {
    const startDt = new Date(baseYear, baseMonthIdx + offset, 1);
    const endDt = new Date(startDt.getFullYear(), startDt.getMonth() + 1, 0);
    const y = startDt.getFullYear();
    const m = startDt.getMonth();
    const monthKey = `${y}-${String(m + 1).padStart(2, '0')}`;
    const start = `${monthKey}-01`;
    const end = `${monthKey}-${String(endDt.getDate()).padStart(2, '0')}`;
    out.push({
      monthKey,
      label: MONTH_SHORT_NAMES[m] || monthKey.slice(5),
      start,
      end,
    });
  }
  return out;
}

const monthlySeriesCache = new Map<
  string,
  { ts: number; basePoints: MonthlySalesPurchasePoint[] }
>();

const periodTotalsCache = new Map<string, { ts: number; totals: DashboardPeriodTotals }>();

export async function fetchMonthlySalesVsPurchaseSeries(opts: {
  branch: BranchId;
  currentStats: BranchStats;
  refreshKey?: number;
  monthsCount?: number;
}): Promise<MonthlySalesPurchasePoint[]> {
  const monthsCount = opts.monthsCount ?? 6;
  const today = todayISO();
  const s = normalizeStatsForToday(opts.currentStats, opts.branch, today);
  const months = buildRecentMonthsMeta(monthsCount, today);
  const currentMonthKey = today.slice(0, 7);
  const cacheKey = `${opts.branch}:${monthsCount}:${opts.refreshKey ?? 0}`;

  const cached = monthlySeriesCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < 60_000) {
    return cached.basePoints.map((pt) =>
      pt.monthKey === currentMonthKey
        ? {
            ...pt,
            salesQty: s.monthOutQty,
            purchaseQty: s.monthInQty,
            salesAmt: s.monthOutAmt,
            purchaseAmt: s.monthInAmt,
          }
        : pt
    );
  }

  const priorMonths = months.slice(0, -1);
  const priorMap = new Map<
    string,
    { salesQty: number; purchaseQty: number; salesAmt: number; purchaseAmt: number }
  >();
  priorMonths.forEach((m) =>
    priorMap.set(m.monthKey, { salesQty: 0, purchaseQty: 0, salesAmt: 0, purchaseAmt: 0 })
  );

  if (priorMonths.length > 0) {
    const histCol = collection(db, 'history');

    const aggregateMonthPair = async (m: {
      monthKey: string;
      start: string;
      end: string;
    }) => {
      const outQ = query(
        histCol,
        where('branch', '==', opts.branch),
        where('type', '==', 'OUT'),
        where('date', '>=', m.start),
        where('date', '<=', m.end)
      );
      const inQ = query(
        histCol,
        where('branch', '==', opts.branch),
        where('type', '==', 'IN'),
        where('date', '>=', m.start),
        where('date', '<=', m.end)
      );
      const [outAgg, inAgg] = await Promise.all([
        getAggregateFromServer(outQ, { qty: sum('qty'), amount: sum('amount') }),
        getAggregateFromServer(inQ, { qty: sum('qty'), amount: sum('amount') }),
      ]);
      return {
        monthKey: m.monthKey,
        salesQty: Math.max(0, Number(outAgg.data().qty || 0)),
        salesAmt: Math.max(0, Number(outAgg.data().amount || 0)),
        purchaseQty: Math.max(0, Number(inAgg.data().qty || 0)),
        purchaseAmt: Math.max(0, Number(inAgg.data().amount || 0)),
      };
    };

    try {
      // Probe first prior month; if composite (branch, type, date) index exists, run remaining months in parallel
      const firstRes = await aggregateMonthPair(priorMonths[0]);
      priorMap.set(firstRes.monthKey, {
        salesQty: firstRes.salesQty,
        salesAmt: firstRes.salesAmt,
        purchaseQty: firstRes.purchaseQty,
        purchaseAmt: firstRes.purchaseAmt,
      });

      const rest = await Promise.all(priorMonths.slice(1).map((m) => aggregateMonthPair(m)));
      rest.forEach((r) => {
        priorMap.set(r.monthKey, {
          salesQty: r.salesQty,
          salesAmt: r.salesAmt,
          purchaseQty: r.purchaseQty,
          purchaseAmt: r.purchaseAmt,
        });
      });
    } catch (err) {
      if (!isMissingIndexError(err)) throw err;
      // Bounded single-query fallback using existing (branch ASC, date DESC) index
      const rangeStart = priorMonths[0].start;
      const rangeEnd = priorMonths[priorMonths.length - 1].end;
      let snap: QuerySnapshot<DocumentData>;
      try {
        snap = await getDocs(
          query(
            histCol,
            where('branch', '==', opts.branch),
            where('date', '>=', rangeStart),
            where('date', '<=', rangeEnd),
            orderBy('date', 'desc'),
            limit(800)
          )
        );
      } catch (innerErr) {
        if (!isMissingIndexError(innerErr)) throw innerErr;
        snap = await getDocs(query(histCol, where('branch', '==', opts.branch), limit(500)));
      }

      snap.docs.forEach((d) => {
        const h = d.data() as StockHistoryEntry;
        if (normalizeBranch(h.branch) !== opts.branch) return;
        const mKey = (h.date || '').slice(0, 7);
        const bucket = priorMap.get(mKey);
        if (!bucket) return;
        const q = Math.max(0, Number(h.qty) || 0);
        const a = Math.max(0, Number(h.amount) || 0);
        if (h.type === 'OUT') {
          bucket.salesQty += q;
          bucket.salesAmt += a;
        } else {
          bucket.purchaseQty += q;
          bucket.purchaseAmt += a;
        }
      });
    }
  }

  const basePoints: MonthlySalesPurchasePoint[] = months.map((m) => {
    if (m.monthKey === currentMonthKey) {
      return {
        monthKey: m.monthKey,
        label: m.label,
        salesQty: s.monthOutQty,
        purchaseQty: s.monthInQty,
        salesAmt: s.monthOutAmt,
        purchaseAmt: s.monthInAmt,
      };
    }
    const bucket = priorMap.get(m.monthKey) || {
      salesQty: 0,
      purchaseQty: 0,
      salesAmt: 0,
      purchaseAmt: 0,
    };
    return {
      monthKey: m.monthKey,
      label: m.label,
      ...bucket,
    };
  });

  monthlySeriesCache.set(cacheKey, { ts: Date.now(), basePoints });
  return basePoints;
}

export async function fetchDashboardPeriodTotals(opts: {
  branch: BranchId;
  dateScope: 'today' | 'month' | '30d' | 'all' | 'custom';
  customFrom?: string;
  customTo?: string;
  currentStats: BranchStats;
  refreshKey?: number;
}): Promise<DashboardPeriodTotals> {
  const today = todayISO();
  const s = normalizeStatsForToday(opts.currentStats, opts.branch, today);

  if (opts.dateScope === 'today') {
    return {
      salesQty: s.todayOutQty,
      salesAmt: s.todayOutAmt,
      purchaseQty: s.todayInQty,
      purchaseAmt: s.todayInAmt,
    };
  }
  if (opts.dateScope === 'month') {
    return {
      salesQty: s.monthOutQty,
      salesAmt: s.monthOutAmt,
      purchaseQty: s.monthInQty,
      purchaseAmt: s.monthInAmt,
    };
  }

  const thirtyDaysDt = new Date(`${today}T00:00:00`);
  thirtyDaysDt.setDate(thirtyDaysDt.getDate() - 29);
  const thirtyStart = thirtyDaysDt.toISOString().slice(0, 10);

  const rangeFrom =
    opts.dateScope === 'custom'
      ? opts.customFrom && opts.customFrom <= (opts.customTo || today)
        ? opts.customFrom
        : opts.customTo || today
      : thirtyStart;
  const rangeTo =
    opts.dateScope === 'custom'
      ? opts.customTo && opts.customTo >= (opts.customFrom || opts.customTo)
        ? opts.customTo
        : opts.customFrom || today
      : today;

  const hasDateRange = opts.dateScope === '30d' || opts.dateScope === 'custom';
  const cacheKey = hasDateRange
    ? `${opts.branch}:${opts.dateScope}:${rangeFrom}:${rangeTo}:${opts.refreshKey ?? 0}`
    : `${opts.branch}:${opts.dateScope}:${opts.refreshKey ?? 0}`;
  const cached = periodTotalsCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < 60_000) {
    return cached.totals;
  }

  const histCol = collection(db, 'history');

  const allStatsOutQty =
    s.solarPanelTotalOut + s.batteryTotalOut + s.inverterTotalOut + s.otherItemTotalOut;
  const allStatsInQty =
    s.solarPanelTotalIn + s.batteryTotalIn + s.inverterTotalIn + s.otherItemTotalIn;

  try {
    const outConstraints: QueryConstraint[] = [
      where('branch', '==', opts.branch),
      where('type', '==', 'OUT'),
    ];
    const inConstraints: QueryConstraint[] = [
      where('branch', '==', opts.branch),
      where('type', '==', 'IN'),
    ];
    if (hasDateRange) {
      outConstraints.push(where('date', '>=', rangeFrom), where('date', '<=', rangeTo));
      inConstraints.push(where('date', '>=', rangeFrom), where('date', '<=', rangeTo));
    }

    const [outAgg, inAgg] = await Promise.all([
      getAggregateFromServer(query(histCol, ...outConstraints), {
        qty: sum('qty'),
        amount: sum('amount'),
      }),
      getAggregateFromServer(query(histCol, ...inConstraints), {
        qty: sum('qty'),
        amount: sum('amount'),
      }),
    ]);

    const totals: DashboardPeriodTotals = {
      salesQty:
        opts.dateScope === 'all' && allStatsOutQty > 0
          ? allStatsOutQty
          : Math.max(0, Number(outAgg.data().qty || 0)),
      salesAmt: Math.max(0, Number(outAgg.data().amount || 0)),
      purchaseQty:
        opts.dateScope === 'all' && allStatsInQty > 0
          ? allStatsInQty
          : Math.max(0, Number(inAgg.data().qty || 0)),
      purchaseAmt: Math.max(0, Number(inAgg.data().amount || 0)),
    };
    periodTotalsCache.set(cacheKey, { ts: Date.now(), totals });
    return totals;
  } catch (err) {
    console.info('Falling back to bounded date-scoped history query for dashboard totals.', err);
    let snap: QuerySnapshot<DocumentData>;
    try {
      snap = await getDocs(
        hasDateRange
          ? query(
              histCol,
              where('branch', '==', opts.branch),
              where('date', '>=', rangeFrom),
              where('date', '<=', rangeTo),
              orderBy('date', 'desc'),
              limit(800)
            )
          : query(histCol, where('branch', '==', opts.branch), limit(800))
      );
    } catch {
      snap = await getDocs(query(histCol, where('branch', '==', opts.branch), limit(500)));
    }

    let salesQty = 0;
    let salesAmt = 0;
    let purchaseQty = 0;
    let purchaseAmt = 0;

    snap.docs.forEach((d) => {
      const h = d.data() as StockHistoryEntry;
      if (normalizeBranch(h.branch) !== opts.branch) return;
      if (hasDateRange && ((h.date || '') < rangeFrom || (h.date || '') > rangeTo)) {
        return;
      }
      const q = Math.max(0, Number(h.qty) || 0);
      const a = Math.max(0, Number(h.amount) || 0);
      if (h.type === 'OUT') {
        salesQty += q;
        salesAmt += a;
      } else {
        purchaseQty += q;
        purchaseAmt += a;
      }
    });

    const totals: DashboardPeriodTotals = {
      salesQty: opts.dateScope === 'all' && allStatsOutQty > 0 ? allStatsOutQty : salesQty,
      salesAmt,
      purchaseQty: opts.dateScope === 'all' && allStatsInQty > 0 ? allStatsInQty : purchaseQty,
      purchaseAmt,
    };
    periodTotalsCache.set(cacheKey, { ts: Date.now(), totals });
    return totals;
  }
}

// ---------- Cached Instant Dashboard Search (Serial, kW, Invoice/Challan, Party, Model) ----------

interface CachedSearchIndex {
  ts: number;
  products: Product[];
  history: StockHistoryEntry[];
}

const DASHBOARD_SEARCH_CACHE_TTL_MS = 2 * 60 * 1000;
const dashboardSearchCache = new Map<string, CachedSearchIndex>();

export async function searchDashboardInstant(opts: {
  branch: BranchId;
  query: string;
  refreshKey?: number;
  maxProducts?: number;
  maxHistory?: number;
}): Promise<{ products: Product[]; history: StockHistoryEntry[] }> {
  const clean = opts.query.trim();
  if (!clean) return { products: [], history: [] };

  const cacheKey = `${opts.branch}:${opts.refreshKey ?? 0}`;
  let idx = dashboardSearchCache.get(cacheKey);
  if (!idx || Date.now() - idx.ts > DASHBOARD_SEARCH_CACHE_TTL_MS) {
    const prodSnap = await getDocs(
      query(collection(db, 'products'), where('branch', '==', opts.branch), limit(500))
    );
    let histSnap: QuerySnapshot<DocumentData>;
    try {
      histSnap = await getDocs(
        query(
          collection(db, 'history'),
          where('branch', '==', opts.branch),
          orderBy('createdAt', 'desc'),
          limit(500)
        )
      );
    } catch {
      histSnap = await getDocs(
        query(collection(db, 'history'), where('branch', '==', opts.branch), limit(500))
      );
    }

    const products: Product[] = prodSnap.docs.map((d) => {
      const data = d.data() as Omit<Product, 'id'>;
      return { ...data, id: d.id, branch: normalizeBranch(data.branch) };
    });
    const history: StockHistoryEntry[] = histSnap.docs.map((d) => {
      const data = d.data() as Omit<StockHistoryEntry, 'id'>;
      return { ...data, id: d.id, branch: normalizeBranch(data.branch) };
    });

    idx = { ts: Date.now(), products, history };
    dashboardSearchCache.set(cacheKey, idx);
  }

  const maxP = opts.maxProducts ?? 15;
  const maxH = opts.maxHistory ?? 15;
  const products = idx.products.filter((p) => matchesProductQuery(p, clean)).slice(0, maxP);
  const history = idx.history.filter((h) => matchesHistoryQuery(h, clean)).slice(0, maxH);

  return { products, history };
}

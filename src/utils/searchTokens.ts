import {
  BLUEPRINT_LIMITS,
  Product,
  StockHistoryEntry,
  Vendor,
  buildProductLabel,
  getBranchLabel,
} from '../types/inventory';

function cleanToken(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .slice(0, BLUEPRINT_LIMITS.SEARCH_TOKEN_MAX);
}

function addWordWithPrefixes(
  set: Set<string>,
  rawWord: string,
  maxTokens: number,
  minPrefix = 2,
  maxPrefix = 8
) {
  if (set.size >= maxTokens) return;
  const full = cleanToken(rawWord);
  if (!full) return;
  set.add(full);

  const alnum = cleanToken(full.replace(/[^a-z0-9]/g, ''));
  if (alnum && alnum !== full && set.size < maxTokens) {
    set.add(alnum);
  }

  const base = alnum || full;
  const upper = Math.min(base.length, maxPrefix);
  for (let len = minPrefix; len <= upper; len += 1) {
    if (set.size >= maxTokens) break;
    set.add(base.slice(0, len));
  }
}

function addTextTokens(
  set: Set<string>,
  text: string | undefined | null,
  maxTokens: number,
  minPrefix = 2,
  maxPrefix = 8
) {
  if (!text || set.size >= maxTokens) return;
  const parts = String(text)
    .toLowerCase()
    .split(/[\s,;|/\\()]+/)
    .map((x) => x.trim())
    .filter(Boolean);

  for (const part of parts) {
    if (set.size >= maxTokens) break;
    addWordWithPrefixes(set, part, maxTokens, minPrefix, maxPrefix);
    // Also index hyphenated sub-segments (e.g. NXG-1850 -> nxg, 1850)
    if (part.includes('-')) {
      for (const sub of part.split('-').filter(Boolean)) {
        if (set.size >= maxTokens) break;
        addWordWithPrefixes(set, sub, maxTokens, minPrefix, maxPrefix);
      }
    }
  }
}

function addSerialTokens(set: Set<string>, serials: string[] | undefined, maxTokens: number) {
  if (!Array.isArray(serials) || serials.length === 0) return;
  for (const raw of serials) {
    if (set.size >= maxTokens) break;
    const s = cleanToken(String(raw || ''));
    if (!s) continue;
    set.add(s);
    const alnum = cleanToken(s.replace(/[^a-z0-9]/g, ''));
    if (alnum && alnum !== s && set.size < maxTokens) {
      set.add(alnum);
    }
    const target = alnum || s;
    for (let len = 3; len <= Math.min(target.length, 6); len += 1) {
      if (set.size >= maxTokens) break;
      set.add(target.slice(0, len));
    }
    if (target.length >= 4 && set.size < maxTokens) {
      set.add(target.slice(-4));
    }
    if (target.length >= 5 && set.size < maxTokens) {
      set.add(target.slice(-5));
    }
  }
}

export function buildProductSearchTokens(input: {
  category: string;
  brand: string;
  model?: string;
  spec?: string;
  serials?: string[];
}): string[] {
  const max = BLUEPRINT_LIMITS.PRODUCT_SEARCH_TOKENS_MAX;
  const set = new Set<string>();
  // Index exact serials first so serial search always works even for items with many serials
  addSerialTokens(set, input.serials, Math.min(28, max));
  addTextTokens(set, input.brand, max, 2, 8);
  addTextTokens(set, input.model, max, 2, 8);
  addTextTokens(set, input.spec, max, 2, 6);
  addTextTokens(set, input.category, max, 2, 6);
  return Array.from(set).slice(0, max);
}

export function buildHistorySearchTokens(input: {
  type: string;
  category: string;
  product: string;
  brand: string;
  party: string;
  date: string;
  details?: string;
  paymentStatus?: string;
}): string[] {
  const max = BLUEPRINT_LIMITS.HISTORY_SEARCH_TOKENS_MAX;
  const set = new Set<string>();
  addTextTokens(set, input.party, max, 2, 8);
  addTextTokens(set, input.brand, max, 2, 8);
  addTextTokens(set, input.product, max, 2, 7);
  addTextTokens(set, input.category, max, 2, 6);
  if (input.date) {
    set.add(cleanToken(input.date));
    if (input.date.length >= 7) set.add(cleanToken(input.date.slice(0, 7)));
  }
  if (input.type) set.add(cleanToken(input.type));
  if (input.paymentStatus) set.add(cleanToken(input.paymentStatus));
  addTextTokens(set, input.details, max, 3, 6);
  return Array.from(set).slice(0, max);
}

export function buildVendorSearchTokens(input: {
  name: string;
  phone?: string;
  type: string;
}): string[] {
  const max = BLUEPRINT_LIMITS.VENDOR_SEARCH_TOKENS_MAX;
  const set = new Set<string>();
  addTextTokens(set, input.name, max, 2, 8);
  addTextTokens(set, input.phone, max, 3, 10);
  if (input.phone) {
    const cleanPhone = input.phone.replace(/\D/g, '');
    if (cleanPhone.length >= 4 && set.size < max) {
      set.add(cleanPhone.slice(-4));
    }
  }
  addTextTokens(set, input.type, max, 3, 6);
  return Array.from(set).slice(0, max);
}

/**
 * Picks the strongest index lookup token for Firestore `array-contains` queries.
 */
export function pickPrimarySearchToken(rawQuery: string): string | null {
  const clean = rawQuery.trim().toLowerCase();
  if (!clean) return null;
  const parts = clean
    .split(/[\s,;|/\\]+/)
    .map((p) => p.replace(/[^a-z0-9._-]/g, ''))
    .filter(Boolean);

  if (parts.length === 0) return null;
  // Prefer longest term (most selective index lookup in Firestore)
  const best = parts.reduce((a, b) => (b.length > a.length ? b : a), parts[0]);
  if (best.length >= 10) {
    // Either full token/serial or 8-char prefix will match; prefer 8-char prefix only if not serial-like
    // Returning exact token matches full words and full serials, while <=8 matches prefixes too
    return best.slice(0, BLUEPRINT_LIMITS.SEARCH_TOKEN_MAX);
  }
  return best;
}

function compactAlnum(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function matchesProductQuery(p: Product, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  const terms = q.split(/\s+/).filter(Boolean);
  const rawHaystack = [
    p.brand,
    p.model,
    p.spec,
    p.category,
    buildProductLabel(p),
    getBranchLabel(p.branch),
    ...(p.serials || []),
  ]
    .join(' ')
    .toLowerCase();
  const compactHaystack = compactAlnum(rawHaystack);
  return terms.every((t) => {
    if (rawHaystack.includes(t)) return true;
    const ct = compactAlnum(t);
    return ct.length > 0 && compactHaystack.includes(ct);
  });
}

export function matchesHistoryQuery(h: StockHistoryEntry, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  const terms = q.split(/\s+/).filter(Boolean);
  const rawHaystack = [
    h.date,
    h.type,
    h.category,
    h.product,
    h.brand,
    h.party,
    h.details,
    h.user,
    h.paymentStatus || '',
    getBranchLabel(h.branch),
  ]
    .join(' ')
    .toLowerCase();
  const compactHaystack = compactAlnum(rawHaystack);
  return terms.every((t) => {
    if (rawHaystack.includes(t)) return true;
    const ct = compactAlnum(t);
    return ct.length > 0 && compactHaystack.includes(ct);
  });
}

export function matchesVendorQuery(v: Vendor, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  const terms = q.split(/\s+/).filter(Boolean);
  const haystack = [v.name, v.phone, v.type, getBranchLabel(v.branch)].join(' ').toLowerCase();
  return terms.every((t) => haystack.includes(t));
}

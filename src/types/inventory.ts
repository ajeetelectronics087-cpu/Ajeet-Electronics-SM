export type ProductCategory = 'Solar Panel' | 'Inverter' | 'Battery' | 'Other Item';
export type UserRole = 'Admin' | 'Manager' | 'Staff';
export type ApprovalStatus = 'pending' | 'approved' | 'rejected';
export type TransactionType = 'IN' | 'OUT';
export type PaymentStatus = 'Paid' | 'Pending' | 'Partial';
export type VendorType = 'Vendor' | 'Supplier' | 'Customer' | 'Other';
export type BranchId = 'gursahaiganj' | 'kanpur';
export type BranchFilter = BranchId | 'all';

export const BRANCHES: {
  id: BranchId;
  label: string;
  shortLabel: string;
  defaultAddress: string;
}[] = [
  {
    id: 'gursahaiganj',
    label: 'Gursahaiganj Branch',
    shortLabel: 'Gursahaiganj',
    defaultAddress: 'Fatehgarh road, Gursahaiganj, Kannauj 209722',
  },
  {
    id: 'kanpur',
    label: 'Kanpur Branch',
    shortLabel: 'Kanpur',
    defaultAddress: 'Kanpur, Uttar Pradesh',
  },
];

export function normalizeBranch(raw?: string | null): BranchId {
  const clean = String(raw ?? '').trim().toLowerCase();
  if (clean === 'kanpur' || clean.includes('kanpur')) return 'kanpur';
  return 'gursahaiganj';
}

export function getBranchLabel(raw?: string | null): string {
  return normalizeBranch(raw) === 'kanpur' ? 'Kanpur Branch' : 'Gursahaiganj Branch';
}

export function getBranchShortLabel(raw?: string | null): string {
  return normalizeBranch(raw) === 'kanpur' ? 'Kanpur' : 'Gursahaiganj';
}

export type PageId =
  | 'dashboard'
  | 'stock'
  | 'categoryDetails'
  | 'otherItems'
  | 'inward'
  | 'outward'
  | 'recentTransactions'
  | 'history'
  | 'reports'
  | 'vendors'
  | 'quotation'
  | 'export'
  | 'approvals'
  | 'profile'
  | 'settings';

export const PRIMARY_ADMIN_EMAIL = 'ajeetelectronics087@gmail.com';
export const SYNTHETIC_MOBILE_EMAIL_DOMAIN = 'mobile.ajeetelectronics.internal';

export function makeSyntheticMobileEmail(mobile: string, suffix?: string): string {
  const digits = String(mobile || '').replace(/\D/g, '').slice(-10);
  const local = suffix ? `${digits}-${suffix.replace(/[^a-zA-Z0-9]/g, '')}` : digits;
  return `${local}@${SYNTHETIC_MOBILE_EMAIL_DOMAIN}`;
}

export function isSyntheticMobileEmail(email?: string | null): boolean {
  return String(email || '')
    .trim()
    .toLowerCase()
    .endsWith(`@${SYNTHETIC_MOBILE_EMAIL_DOMAIN}`);
}

export const CATEGORIES: ProductCategory[] = [
  'Solar Panel',
  'Inverter',
  'Battery',
  'Other Item',
];

export const VENDOR_TYPES: VendorType[] = ['Vendor', 'Supplier', 'Customer', 'Other'];

export const INDIA_STATES_UT: string[] = [
  'Andaman and Nicobar Islands',
  'Andhra Pradesh',
  'Arunachal Pradesh',
  'Assam',
  'Bihar',
  'Chandigarh',
  'Chhattisgarh',
  'Dadra and Nagar Haveli and Daman and Diu',
  'Delhi',
  'Goa',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jammu and Kashmir',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Ladakh',
  'Lakshadweep',
  'Madhya Pradesh',
  'Maharashtra',
  'Manipur',
  'Meghalaya',
  'Mizoram',
  'Nagaland',
  'Odisha',
  'Puducherry',
  'Punjab',
  'Rajasthan',
  'Sikkim',
  'Tamil Nadu',
  'Telangana',
  'Tripura',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
];

// Synchronized verbatim with firebase-blueprint.json boundaries & patterns
export const BLUEPRINT_LIMITS = {
  ID_REGEX: /^[a-zA-Z0-9_-]+$/,
  MOBILE_REGEX: /^[0-9]{10}$/,
  DATE_REGEX: /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/,
  ID_MAX: 128,
  NAME_MAX: 100,
  EMAIL_MAX: 160,
  MOBILE_MAX: 15,
  PRODUCT_KEY_MAX: 260,
  BRAND_MAX: 100,
  MODEL_MAX: 120,
  SPEC_MAX: 80,
  SERIALS_MAX_COUNT: 500,
  SERIAL_ITEM_MAX: 80,
  PRODUCT_LABEL_MAX: 220,
  PARTY_MAX: 120,
  DETAILS_MAX: 2000,
  USER_LABEL_MAX: 120,
  VENDOR_NAME_MAX: 120,
  VENDOR_PHONE_MAX: 20,
  COMPANY_NAME_MAX: 140,
  COMPANY_ADDRESS_MAX: 300,
  COMPANY_GST_MAX: 15,
  COMPANY_WEBSITE_MAX: 200,
  QTY_MAX: 1000000,
  AMOUNT_MAX: 100000000,
  PRODUCT_SEARCH_TOKENS_MAX: 60,
  HISTORY_SEARCH_TOKENS_MAX: 45,
  VENDOR_SEARCH_TOKENS_MAX: 30,
  SEARCH_TOKEN_MAX: 48,
} as const;

export const PAGE_SIZE_OPTIONS = [20, 50, 100] as const;
export type PageSizeOption = (typeof PAGE_SIZE_OPTIONS)[number];

export interface UserPermissions {
  canAddInward: boolean;
  canAddOutward: boolean;
  canEditProducts: boolean;
  canDeleteProducts: boolean;
  canAdjustStock: boolean;
  canViewReports: boolean;
  canManageVendors: boolean;
  canExportData: boolean;
}

export interface UserProfile {
  uid: string;
  name: string;
  email: string;
  mobile: string;
  role: UserRole;
  approved: boolean;
  status: ApprovalStatus;
  disabled?: boolean;
  replacedByUid?: string;
  permissions?: UserPermissions;
  lastLogin?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ReuseNumberPermission {
  mobile: string;
  createdBy: string;
  createdAt?: unknown;
}

export interface Product {
  id: string;
  productKey: string;
  category: ProductCategory;
  brand: string;
  model: string;
  spec: string;
  qty: number;
  serials: string[];
  branch?: BranchId;
  searchTokens?: string[];
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StockHistoryEntry {
  id: string;
  type: TransactionType;
  category: ProductCategory;
  productId: string;
  product: string;
  brand: string;
  qty: number;
  party: string;
  date: string;
  details: string;
  user: string;
  userUid: string;
  userMobile: string;
  status: 'Verified' | 'Corrected';
  branch?: BranchId;
  amount?: number;
  paymentStatus?: PaymentStatus;
  searchTokens?: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Vendor {
  id: string;
  name: string;
  phone: string;
  type: VendorType;
  branch?: BranchId;
  searchTokens?: string[];
  createdBy: string;
  createdAt?: unknown;
}

export interface BranchStats {
  branch: BranchId;
  totalProducts: number;
  totalUnits: number;
  lowStockCount: number;
  outOfStockCount: number;
  todayDate: string;
  todayInQty: number;
  todayOutQty: number;
  todayInAmt: number;
  todayOutAmt: number;
  monthPrefix: string;
  monthInQty: number;
  monthOutQty: number;
  monthInAmt: number;
  monthOutAmt: number;
  pendingCount: number;
  pendingAmount: number;
  solarPanelSkus: number;
  solarPanelQty: number;
  solarPanelTodayIn: number;
  solarPanelTodayOut: number;
  solarPanelTotalIn: number;
  solarPanelTotalOut: number;
  batterySkus: number;
  batteryQty: number;
  batteryTodayIn: number;
  batteryTodayOut: number;
  batteryTotalIn: number;
  batteryTotalOut: number;
  inverterSkus: number;
  inverterQty: number;
  inverterTodayIn: number;
  inverterTodayOut: number;
  inverterTotalIn: number;
  inverterTotalOut: number;
  otherItemSkus: number;
  otherItemQty: number;
  otherItemTodayIn: number;
  otherItemTodayOut: number;
  otherItemTotalIn: number;
  otherItemTotalOut: number;
  updatedBy?: string;
  updatedAt?: unknown;
}

export function createEmptyBranchStats(branch: BranchId, today = todayISO()): BranchStats {
  return {
    branch,
    totalProducts: 0,
    totalUnits: 0,
    lowStockCount: 0,
    outOfStockCount: 0,
    todayDate: today,
    todayInQty: 0,
    todayOutQty: 0,
    todayInAmt: 0,
    todayOutAmt: 0,
    monthPrefix: today.slice(0, 7),
    monthInQty: 0,
    monthOutQty: 0,
    monthInAmt: 0,
    monthOutAmt: 0,
    pendingCount: 0,
    pendingAmount: 0,
    solarPanelSkus: 0,
    solarPanelQty: 0,
    solarPanelTodayIn: 0,
    solarPanelTodayOut: 0,
    solarPanelTotalIn: 0,
    solarPanelTotalOut: 0,
    batterySkus: 0,
    batteryQty: 0,
    batteryTodayIn: 0,
    batteryTodayOut: 0,
    batteryTotalIn: 0,
    batteryTotalOut: 0,
    inverterSkus: 0,
    inverterQty: 0,
    inverterTodayIn: 0,
    inverterTodayOut: 0,
    inverterTotalIn: 0,
    inverterTotalOut: 0,
    otherItemSkus: 0,
    otherItemQty: 0,
    otherItemTodayIn: 0,
    otherItemTodayOut: 0,
    otherItemTotalIn: 0,
    otherItemTotalOut: 0,
  };
}

export interface CompanyProfile {
  name: string;
  address: string;
  gst: string;
  email: string;
  phone: string;
  website: string;
  adminMobile: string;
  kanpurAddress?: string;
  kanpurPhone?: string;
  logoDataUrl?: string;
  updatedBy?: string;
  updatedAt?: unknown;
}

export const DEFAULT_COMPANY_PROFILE: CompanyProfile = {
  name: 'Ajeet Electronics',
  address: 'Fatehgarh road, Gursahaiganj, Kannauj 209722',
  gst: '09AMEPK4466A1Z8',
  email: 'ajeetelectronics87@gmail.com',
  phone: '9839682360',
  website: '',
  adminMobile: '',
  kanpurAddress: 'Kanpur, Uttar Pradesh',
  kanpurPhone: '9839682360',
};

export const BANK_DETAILS = {
  name: 'STATE BANK OF INDIA',
  holder: 'M/S AJEET ELECTRONICS',
  account: '40701411938',
  ifsc: 'SBIN0063738',
  branch: 'SME GURSAHAIGANJ',
};

export function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

export function clampStr(val: string | undefined | null, max: number): string {
  return String(val ?? '').trim().slice(0, max);
}

export function normalizePhoneNumber(raw: string): string {
  let digits = String(raw ?? '').replace(/\D/g, '');
  while (digits.length > 10 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  }
  while (digits.length > 10 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  return digits;
}

export function maskEmailAddress(email: string): string {
  const clean = email.trim();
  const atIndex = clean.indexOf('@');
  if (atIndex <= 0) return clean;
  const local = clean.slice(0, atIndex);
  const domain = clean.slice(atIndex + 1);
  if (local.length <= 2) return `${local[0] || '*'}***@${domain}`;
  return `${local.slice(0, 2)}${'*'.repeat(Math.min(5, Math.max(3, local.length - 2)))}@${domain}`;
}

export function normalizeSpecForMatch(
  category: ProductCategory,
  rawSpec?: string | null
): string {
  let clean = String(rawSpec ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  if (!clean) return '';

  if (category === 'Solar Panel') {
    clean = clean.replace(/\s*(watts?|wp|w)$/i, '').trim();
    // Collapse decimal trailing zeros like "550.0" -> "550"
    if (/^\d+(\.\d+)?$/.test(clean)) {
      clean = String(Number(clean));
    }
    return clean;
  }

  if (category === 'Battery') {
    clean = clean.replace(/\s*(amp(?:ere)?s?|ah)$/i, '').trim();
    if (/^\d+(\.\d+)?$/.test(clean)) {
      clean = String(Number(clean));
    }
    return clean;
  }

  if (category === 'Inverter') {
    if (/\bkva\b/i.test(clean)) {
      return clean.replace(/\s*kva$/i, 'kva').trim();
    }
    clean = clean.replace(/\s*(kilowatts?|kw)$/i, '').trim();
    if (/^\d+(\.\d+)?$/.test(clean)) {
      clean = `${Number(clean)}kw`;
    }
    return clean;
  }

  return clean;
}

export function buildProductKey(p: {
  category: ProductCategory;
  brand: string;
  model?: string;
  spec?: string;
  branch?: BranchId;
}): string {
  const branchPrefix = p.branch === 'kanpur' ? 'kanpur|' : '';
  const raw = [
    p.category,
    p.brand.trim().toLowerCase(),
    (p.model || '').trim().toLowerCase(),
    (p.spec || '').trim(),
  ].join('|');
  return `${branchPrefix}${raw}`.slice(0, BLUEPRINT_LIMITS.PRODUCT_KEY_MAX);
}

export function buildProductLabel(p: {
  category: ProductCategory;
  brand: string;
  model?: string;
  spec?: string;
}): string {
  const extra =
    p.category === 'Solar Panel'
      ? `${p.spec || '-'} W`
      : p.category === 'Battery'
        ? `${p.spec || '-'} Ah`
        : p.category === 'Inverter'
          ? `${p.spec || '-'} kW`
          : `${p.spec || '-'}`;
  return `${p.brand} ${p.model || ''} · ${extra}`.trim().slice(0, BLUEPRINT_LIMITS.PRODUCT_LABEL_MAX);
}

export function makeSafeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
}

export function csvCell(value: unknown): string {
  let v = String(value ?? '');
  if (/^[=+@\-]/.test(v)) v = "'" + v;
  return `"${v.replace(/"/g, '""')}"`;
}

export function numberToWordsINR(num: number): string {
  const a = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
    'Seventeen', 'Eighteen', 'Nineteen',
  ];
  const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const two = (x: number) =>
    x < 20 ? a[x] : b[Math.floor(x / 10)] + (x % 10 ? ' ' + a[x % 10] : '');
  const three = (x: number) =>
    (x > 99 ? a[Math.floor(x / 100)] + ' Hundred' + (x % 100 ? ' ' : '') : '') +
    (x % 100 ? two(x % 100) : '');

  let n = Math.floor(Math.max(0, num));
  if (!n) return 'Zero';
  const out: string[] = [];
  const c = Math.floor(n / 10000000);
  n %= 10000000;
  const l = Math.floor(n / 100000);
  n %= 100000;
  const t = Math.floor(n / 1000);
  n %= 1000;
  if (c) out.push(`${three(c)} Crore`);
  if (l) out.push(`${three(l)} Lakh`);
  if (t) out.push(`${three(t)} Thousand`);
  if (n) out.push(three(n));
  return out.join(' ');
}

export function formatFirestoreDate(val: unknown): string {
  if (!val) return 'Never logged in';
  if (typeof val === 'object' && val !== null && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toLocaleString();
  }
  if (typeof val === 'string') {
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? val : d.toLocaleString();
  }
  return 'Recently';
}

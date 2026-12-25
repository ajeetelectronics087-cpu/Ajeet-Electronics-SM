import type { BranchId, PageSizeOption, UserPermissions, UserRole } from './inventory';

export type SettingsSectionId =
  | 'company'
  | 'users'
  | 'products'
  | 'inventory'
  | 'invoice'
  | 'notifications'
  | 'backup'
  | 'security'
  | 'logs'
  | 'theme'
  | 'general';

export const CORE_PROTECTED_CATEGORIES = [
  'Solar Panel',
  'Battery',
  'Inverter',
  'Other Item',
] as const;

export interface ProductCategoryConfig {
  name: string;
  protected: boolean;
  defaultUnit: string;
  lowStockThreshold: number;
}

export interface ProductSettingsConfig {
  categories: ProductCategoryConfig[];
  brands: string[];
  categoryBrands: Record<string, string[]>;
  units: string[];
  productCodePrefix: string;
  serialPrefix: string;
  serialMinLength: number;
  serialRequiredForCategories: string[];
  allowDuplicateSerials: boolean;
  lowStockThreshold: number;
}

export interface InventorySettingsConfig {
  minimumStockAlert: number;
  enableLowStockAlert: boolean;
  enableOutOfStockAlert: boolean;
  stockAdjustmentRoles: UserRole[];
  enableDamagedStockTracking: boolean;
  openingStockMode: 'allow_anytime' | 'admin_only' | 'locked';
  trackStockMovements: boolean;
  requirePartyOnMovement: boolean;
}

export interface InvoiceSettingsConfig {
  invoicePrefix: string;
  salesInvoicePrefix: string;
  purchaseInvoicePrefix: string;
  nextInvoiceNumber: number;
  defaultGstRate: number;
  enableGst: boolean;
  gstCalculationMode: 'exclusive' | 'inclusive';
  defaultPaymentMode: 'Cash' | 'UPI' | 'Bank Transfer' | 'Credit' | 'Cheque';
  printFormat: 'A4' | 'A5' | 'Thermal 80mm';
  showLogoOnInvoice: boolean;
  showBankDetailsOnInvoice: boolean;
  termsAndConditions: string;
}

export interface NotificationSettingsConfig {
  lowStockNotifications: boolean;
  outOfStockAlerts: boolean;
  newProductAlerts: boolean;
  stockInwardNotifications: boolean;
  stockOutwardNotifications: boolean;
  inAppBannerEnabled: boolean;
  lowStockDigestFrequency: 'instant' | 'daily' | 'weekly';
}

export interface SecuritySettingsConfig {
  loginOtpEnabled: boolean;
  otpProviderMode: 'firebase_sms' | 'email_verification' | 'both';
  otpLength: 6;
  sessionTimeoutMinutes: number;
  requireStrongPasswords: boolean;
  logAllAdminActions: boolean;
  restrictSettingsToAdmin: boolean;
}

export type DashboardDateFilterOption = 'today' | '7days' | '30days' | 'thisMonth' | 'all';
export type DateFormatOption = 'DD/MM/YYYY' | 'DD-MM-YYYY' | 'YYYY-MM-DD' | 'MM/DD/YYYY';
export type AppLanguageOption = 'en' | 'hi' | 'hinglish';

export interface GeneralSettingsConfig {
  dateFormat: DateFormatOption;
  timeZone: string;
  language: AppLanguageOption;
  defaultItemsPerPage: PageSizeOption;
  defaultDashboardDateFilter: DashboardDateFilterOption;
}

export interface AppSettings {
  products: ProductSettingsConfig;
  inventory: InventorySettingsConfig;
  invoice: InvoiceSettingsConfig;
  notifications: NotificationSettingsConfig;
  security: SecuritySettingsConfig;
  general: GeneralSettingsConfig;
  updatedBy?: string;
  updatedAt?: unknown;
}

export const SETTINGS_LIMITS = {
  LOGO_DATA_URL_MAX: 150000,
  CATEGORIES_MAX: 40,
  BRANDS_MAX: 120,
  UNITS_MAX: 40,
  PREFIX_MAX: 20,
  TERMS_MAX: 1200,
  LOG_TEXT_MAX: 400,
  LOG_VALUE_MAX: 500,
  NOTES_MAX: 400,
  DEVICE_MAX: 200,
} as const;

export const DEFAULT_ROLE_PERMISSIONS: Record<UserRole, UserPermissions> = {
  Admin: {
    canAddInward: true,
    canAddOutward: true,
    canEditProducts: true,
    canDeleteProducts: true,
    canAdjustStock: true,
    canViewReports: true,
    canManageVendors: true,
    canExportData: true,
  },
  Manager: {
    canAddInward: true,
    canAddOutward: true,
    canEditProducts: true,
    canDeleteProducts: false,
    canAdjustStock: true,
    canViewReports: true,
    canManageVendors: true,
    canExportData: true,
  },
  Staff: {
    canAddInward: true,
    canAddOutward: true,
    canEditProducts: false,
    canDeleteProducts: false,
    canAdjustStock: false,
    canViewReports: true,
    canManageVendors: true,
    canExportData: false,
  },
};

export function resolveUserPermissions(
  role: UserRole,
  custom?: Partial<UserPermissions> | null
): UserPermissions {
  const base = DEFAULT_ROLE_PERMISSIONS[role] || DEFAULT_ROLE_PERMISSIONS.Staff;
  if (role === 'Admin') return { ...DEFAULT_ROLE_PERMISSIONS.Admin };
  return {
    canAddInward: custom?.canAddInward ?? base.canAddInward,
    canAddOutward: custom?.canAddOutward ?? base.canAddOutward,
    canEditProducts: custom?.canEditProducts ?? base.canEditProducts,
    canDeleteProducts: custom?.canDeleteProducts ?? base.canDeleteProducts,
    canAdjustStock: custom?.canAdjustStock ?? base.canAdjustStock,
    canViewReports: custom?.canViewReports ?? base.canViewReports,
    canManageVendors: custom?.canManageVendors ?? base.canManageVendors,
    canExportData: custom?.canExportData ?? base.canExportData,
  };
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  products: {
    categories: [
      { name: 'Solar Panel', protected: true, defaultUnit: 'Pcs', lowStockThreshold: 5 },
      { name: 'Battery', protected: true, defaultUnit: 'Pcs', lowStockThreshold: 5 },
      { name: 'Inverter', protected: true, defaultUnit: 'Pcs', lowStockThreshold: 5 },
      { name: 'Other Item', protected: true, defaultUnit: 'Pcs', lowStockThreshold: 5 },
    ],
    brands: [
      'Luminous',
      'Microtek',
      'UTL',
      'Exide',
      'Amaron',
      'Adani Solar',
      'Waaree',
      'Vikram Solar',
      'Tata Power Solar',
      'Eastman',
      'Okaya',
      'Livguard',
    ],
    categoryBrands: {
      'Solar Panel': [
        'Adani Solar',
        'Waaree',
        'Vikram Solar',
        'Tata Power Solar',
        'Luminous',
        'Eastman',
        'UTL',
        'Livguard',
      ],
      Inverter: ['Luminous', 'Microtek', 'UTL', 'Eastman', 'Livguard'],
      Battery: ['Exide', 'Amaron', 'Luminous', 'Microtek', 'UTL', 'Eastman', 'Okaya', 'Livguard'],
      'Other Item': [],
    },
    units: ['Pcs', 'Set', 'Box', 'Meter', 'Roll', 'Kg', 'Pair', 'Nos'],
    productCodePrefix: 'AE-',
    serialPrefix: 'SN-',
    serialMinLength: 4,
    serialRequiredForCategories: ['Inverter', 'Battery'],
    allowDuplicateSerials: false,
    lowStockThreshold: 5,
  },
  inventory: {
    minimumStockAlert: 5,
    enableLowStockAlert: true,
    enableOutOfStockAlert: true,
    stockAdjustmentRoles: ['Admin', 'Manager'],
    enableDamagedStockTracking: true,
    openingStockMode: 'allow_anytime',
    trackStockMovements: true,
    requirePartyOnMovement: true,
  },
  invoice: {
    invoicePrefix: 'AE-INV-',
    salesInvoicePrefix: 'AE-SL-',
    purchaseInvoicePrefix: 'AE-PR-',
    nextInvoiceNumber: 1,
    defaultGstRate: 18,
    enableGst: true,
    gstCalculationMode: 'exclusive',
    defaultPaymentMode: 'UPI',
    printFormat: 'A4',
    showLogoOnInvoice: true,
    showBankDetailsOnInvoice: true,
    termsAndConditions:
      'Goods once sold will be covered under manufacturer warranty terms only. Subject to Kannauj jurisdiction.',
  },
  notifications: {
    lowStockNotifications: true,
    outOfStockAlerts: true,
    newProductAlerts: true,
    stockInwardNotifications: true,
    stockOutwardNotifications: true,
    inAppBannerEnabled: true,
    lowStockDigestFrequency: 'instant',
  },
  security: {
    loginOtpEnabled: true,
    otpProviderMode: 'both',
    otpLength: 6,
    sessionTimeoutMinutes: 120,
    requireStrongPasswords: false,
    logAllAdminActions: true,
    restrictSettingsToAdmin: true,
  },
  general: {
    dateFormat: 'DD/MM/YYYY',
    timeZone: 'Asia/Kolkata',
    language: 'en',
    defaultItemsPerPage: 20,
    defaultDashboardDateFilter: 'thisMonth',
  },
};

export type ActivityAction =
  | 'Product Added'
  | 'Product Edited'
  | 'Product Deleted'
  | 'Stock Inward'
  | 'Stock Outward'
  | 'Transaction Deleted'
  | 'User Created'
  | 'User Updated'
  | 'User Approved'
  | 'User Rejected'
  | 'User Deleted'
  | 'Role Changed'
  | 'Settings Updated'
  | 'Company Profile Updated'
  | 'Damaged Stock Recorded'
  | 'Backup Restored'
  | 'Products Imported';

export interface ActivityLogEntry {
  id: string;
  userUid: string;
  userName: string;
  userEmail: string;
  userRole: UserRole;
  action: ActivityAction;
  productName: string;
  previousValue: string;
  updatedValue: string;
  branch?: BranchId;
  timestamp?: unknown;
}

export interface LoginHistoryEntry {
  id: string;
  userUid: string;
  userName: string;
  userEmail: string;
  userRole: UserRole;
  method: string;
  device: string;
  branch?: BranchId;
  timestamp?: unknown;
}

export interface UserSessionEntry {
  id: string;
  userUid: string;
  userName: string;
  userEmail: string;
  userRole: UserRole;
  device: string;
  branch?: BranchId;
  active: boolean;
  startedAt?: unknown;
  lastSeenAt?: unknown;
}

export interface DamagedStockEntry {
  id: string;
  productId: string;
  productLabel: string;
  category: string;
  qty: number;
  serials: string[];
  reason: string;
  status: 'Open' | 'Under Warranty' | 'Scrapped' | 'Repaired';
  branch: BranchId;
  reportedBy: string;
  reportedByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export function mergeAppSettings(raw?: Partial<AppSettings> | null): AppSettings {
  if (!raw || typeof raw !== 'object') return structuredClone(DEFAULT_APP_SETTINGS);

  const rawCategories = Array.isArray(raw.products?.categories) ? raw.products!.categories : [];
  const mergedCategories: ProductCategoryConfig[] = CORE_PROTECTED_CATEGORIES.map((name) => {
    const existing = rawCategories.find(
      (c) => c && typeof c.name === 'string' && c.name.trim().toLowerCase() === name.toLowerCase()
    );
    return {
      name,
      protected: true,
      defaultUnit: existing?.defaultUnit || 'Pcs',
      lowStockThreshold:
        typeof existing?.lowStockThreshold === 'number' && existing.lowStockThreshold >= 0
          ? Math.floor(existing.lowStockThreshold)
          : 5,
    };
  });
  for (const cat of rawCategories) {
    if (!cat || typeof cat.name !== 'string') continue;
    const trimmed = cat.name.trim();
    if (!trimmed) continue;
    const exists = mergedCategories.some((c) => c.name.toLowerCase() === trimmed.toLowerCase());
    if (!exists && mergedCategories.length < SETTINGS_LIMITS.CATEGORIES_MAX) {
      mergedCategories.push({
        name: trimmed,
        protected: false,
        defaultUnit: cat.defaultUnit || 'Pcs',
        lowStockThreshold:
          typeof cat.lowStockThreshold === 'number' && cat.lowStockThreshold >= 0
            ? Math.floor(cat.lowStockThreshold)
            : 5,
      });
    }
  }

  const safeBrands =
    Array.isArray(raw.products?.brands) && raw.products!.brands.length > 0
      ? raw.products!.brands.filter((b): b is string => typeof b === 'string' && b.trim().length > 0)
      : [...DEFAULT_APP_SETTINGS.products.brands];

  const rawCategoryBrands = raw.products?.categoryBrands;
  const mergedCategoryBrands: Record<string, string[]> = {};

  if (rawCategoryBrands && typeof rawCategoryBrands === 'object') {
    for (const cat of CORE_PROTECTED_CATEGORIES) {
      const list = rawCategoryBrands[cat];
      if (Array.isArray(list)) {
        const dedup = new Map<string, string>();
        for (const item of list) {
          if (typeof item !== 'string') continue;
          const clean = item.trim();
          if (clean && !dedup.has(clean.toLowerCase())) dedup.set(clean.toLowerCase(), clean);
        }
        mergedCategoryBrands[cat] = Array.from(dedup.values());
      } else {
        mergedCategoryBrands[cat] = [...(DEFAULT_APP_SETTINGS.products.categoryBrands[cat] || [])];
      }
    }
    for (const [k, list] of Object.entries(rawCategoryBrands)) {
      if (k in mergedCategoryBrands || !Array.isArray(list)) continue;
      mergedCategoryBrands[k] = list.filter(
        (item): item is string => typeof item === 'string' && item.trim().length > 0
      );
    }
  } else {
    // Legacy Firestore doc without categoryBrands: map known defaults filtered by saved brands
    const savedBrandSet = new Set(safeBrands.map((b) => b.trim().toLowerCase()));
    const placedBrands = new Set<string>();
    for (const cat of CORE_PROTECTED_CATEGORIES) {
      const defaultForCat = DEFAULT_APP_SETTINGS.products.categoryBrands[cat] || [];
      const kept = defaultForCat.filter((b) => savedBrandSet.has(b.toLowerCase()));
      mergedCategoryBrands[cat] = kept;
      kept.forEach((b) => placedBrands.add(b.toLowerCase()));
    }
    // Keep any custom brand saved previously in Other Item so nothing is lost
    const unplaced = safeBrands.filter((b) => !placedBrands.has(b.trim().toLowerCase()));
    if (unplaced.length > 0) {
      mergedCategoryBrands['Other Item'] = [
        ...(mergedCategoryBrands['Other Item'] || []),
        ...unplaced,
      ];
    }
  }

  return {
    products: {
      ...DEFAULT_APP_SETTINGS.products,
      ...(raw.products || {}),
      categories: mergedCategories,
      brands: safeBrands,
      categoryBrands: mergedCategoryBrands,
      units:
        Array.isArray(raw.products?.units) && raw.products!.units.length > 0
          ? raw.products!.units.filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
          : [...DEFAULT_APP_SETTINGS.products.units],
      serialRequiredForCategories: Array.isArray(raw.products?.serialRequiredForCategories)
        ? raw.products!.serialRequiredForCategories.filter((c): c is string => typeof c === 'string')
        : [...DEFAULT_APP_SETTINGS.products.serialRequiredForCategories],
    },
    inventory: {
      ...DEFAULT_APP_SETTINGS.inventory,
      ...(raw.inventory || {}),
      stockAdjustmentRoles:
        Array.isArray(raw.inventory?.stockAdjustmentRoles) &&
        raw.inventory!.stockAdjustmentRoles.length > 0
          ? raw.inventory!.stockAdjustmentRoles
          : [...DEFAULT_APP_SETTINGS.inventory.stockAdjustmentRoles],
    },
    invoice: {
      ...DEFAULT_APP_SETTINGS.invoice,
      ...(raw.invoice || {}),
    },
    notifications: {
      ...DEFAULT_APP_SETTINGS.notifications,
      ...(raw.notifications || {}),
    },
    security: {
      ...DEFAULT_APP_SETTINGS.security,
      ...(raw.security || {}),
    },
    general: {
      ...DEFAULT_APP_SETTINGS.general,
      ...(raw.general || {}),
    },
    updatedBy: raw.updatedBy,
    updatedAt: raw.updatedAt,
  };
}

export function getBrandsForCategory(
  categoryBrands: Record<string, string[]> | undefined,
  category: string
): string[] {
  const map = categoryBrands || DEFAULT_APP_SETTINGS.products.categoryBrands;
  const list = map[category];
  if (!Array.isArray(list)) return [];
  const seen = new Map<string, string>();
  for (const raw of list) {
    const clean = String(raw || '').trim();
    if (clean && !seen.has(clean.toLowerCase())) {
      seen.set(clean.toLowerCase(), clean);
    }
  }
  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
}

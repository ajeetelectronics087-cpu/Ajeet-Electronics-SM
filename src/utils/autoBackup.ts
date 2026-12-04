import { CompanyProfile, Product, StockHistoryEntry, UserProfile, Vendor } from '../types/inventory';

export interface AutoBackupRecord {
  dateKey: string; // YYYY-MM-DD
  createdAt: string; // ISO timestamp
  productsCount: number;
  historyCount: number;
  vendorsCount: number;
  snapshot: {
    version: number;
    exportedAt: string;
    branchScope: string;
    products: Product[];
    history: StockHistoryEntry[];
    vendors: Vendor[];
    companyProfile: CompanyProfile;
    users: { name: string; email: string; mobile: string; role: string }[];
    adminMobile: string;
  };
}

const DB_NAME = 'ae_cloud_auto_backups';
const STORE_NAME = 'daily_snapshots';
const DB_VERSION = 1;
const MAX_SNAPSHOTS = 7;

function openBackupDB(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'dateKey' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveDailyAutoBackup(params: {
  dateKey: string;
  products: Product[];
  history: StockHistoryEntry[];
  vendors: Vendor[];
  company: CompanyProfile;
  users: UserProfile[];
  adminMobile: string;
}): Promise<AutoBackupRecord | null> {
  const db = await openBackupDB();
  if (!db) return null;

  const nowIso = new Date().toISOString();
  const record: AutoBackupRecord = {
    dateKey: params.dateKey,
    createdAt: nowIso,
    productsCount: params.products.length,
    historyCount: params.history.length,
    vendorsCount: params.vendors.length,
    snapshot: {
      version: 2,
      exportedAt: nowIso,
      branchScope: 'All Branches (Gursahaiganj & Kanpur)',
      products: params.products,
      history: params.history,
      vendors: params.vendors,
      companyProfile: params.company,
      users: params.users.map((u) => ({
        name: u.name,
        email: u.email,
        mobile: u.mobile,
        role: u.role,
      })),
      adminMobile: params.adminMobile,
    },
  };

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(record);

      const getAllReq = store.getAllKeys();
      getAllReq.onsuccess = () => {
        const keys = (getAllReq.result as string[]).sort();
        if (keys.length > MAX_SNAPSHOTS) {
          keys.slice(0, keys.length - MAX_SNAPSHOTS).forEach((k) => store.delete(k));
        }
      };

      tx.oncomplete = () => {
        db.close();
        resolve(record);
      };
      tx.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function listDailyAutoBackups(): Promise<AutoBackupRecord[]> {
  const db = await openBackupDB();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const list = ((req.result as AutoBackupRecord[]) || []).sort((a, b) =>
          b.dateKey.localeCompare(a.dateKey)
        );
        db.close();
        resolve(list);
      };
      req.onerror = () => {
        db.close();
        resolve([]);
      };
    } catch {
      db.close();
      resolve([]);
    }
  });
}

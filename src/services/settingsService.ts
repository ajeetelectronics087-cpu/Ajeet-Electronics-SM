import { deleteApp, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  sendEmailVerification,
  sendPasswordResetEmail,
  signOut,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import * as XLSX from 'xlsx';
import firebaseConfig from '../../firebase-applet-config.json';
import { OperationType, auth, db, handleFirestoreError } from '../firebase';
import {
  BLUEPRINT_LIMITS,
  BranchId,
  CATEGORIES,
  CompanyProfile,
  Product,
  ProductCategory,
  StockHistoryEntry,
  UserPermissions,
  UserProfile,
  UserRole,
  Vendor,
  buildProductKey,
  clampStr,
  isSyntheticMobileEmail,
  makeSafeDocId,
  makeSyntheticMobileEmail,
  normalizeBranch,
  normalizePhoneNumber,
  todayISO,
} from '../types/inventory';
import {
  ActivityAction,
  ActivityLogEntry,
  AppSettings,
  DamagedStockEntry,
  LoginHistoryEntry,
  SETTINGS_LIMITS,
  UserSessionEntry,
  resolveUserPermissions,
} from '../types/settings';
import { buildProductSearchTokens } from '../utils/searchTokens';
import { hashEmailForResetLookup } from '../utils/resetLookup';
import {
  fetchAllCollectionChunked,
  findProductByKey,
} from './firestoreQueries';

// ---------------------------------------------------------------------------
// App Settings Persistence
// ---------------------------------------------------------------------------
export async function saveAppSettings(settings: AppSettings, uid: string): Promise<void> {
  try {
    await setDoc(
      doc(db, 'settings', 'appSettings'),
      {
        products: settings.products,
        inventory: settings.inventory,
        invoice: settings.invoice,
        notifications: settings.notifications,
        security: settings.security,
        general: settings.general,
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/appSettings');
  }
}

// ---------------------------------------------------------------------------
// Logo Compression (fits safely inside Firestore 1MB doc limit)
// ---------------------------------------------------------------------------
export async function compressLogoFileToDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please upload a valid image file (PNG, JPG, or WebP).');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Logo image must be smaller than 5 MB before compression.');
  }

  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Selected file could not be decoded as an image.'));
      img.onload = () => {
        const maxDim = 256;
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const width = Math.max(1, Math.round((img.width || 1) * scale));
        const height = Math.max(1, Math.round((img.height || 1) * scale));

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas is unavailable in this browser.'));
          return;
        }
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        let dataUrl = canvas.toDataURL('image/webp', 0.82);
        if (!dataUrl.startsWith('data:image/webp') || dataUrl.length > SETTINGS_LIMITS.LOGO_DATA_URL_MAX) {
          dataUrl = canvas.toDataURL('image/png');
        }
        if (dataUrl.length > SETTINGS_LIMITS.LOGO_DATA_URL_MAX) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.72);
        }
        if (dataUrl.length > SETTINGS_LIMITS.LOGO_DATA_URL_MAX) {
          reject(new Error('Compressed logo is still too large. Please choose a simpler/smaller image.'));
          return;
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

// ---------------------------------------------------------------------------
// Activity Logs (Immutable Append-Only Audit Trail)
// ---------------------------------------------------------------------------
export async function logActivity(params: {
  actor: { uid: string; name: string; email?: string; role: UserRole };
  action: ActivityAction;
  productName?: string;
  previousValue?: string;
  updatedValue?: string;
  branch?: BranchId;
}): Promise<void> {
  try {
    const id = makeSafeDocId('log');
    await setDoc(doc(db, 'activityLogs', id), {
      userUid: params.actor.uid,
      userName: clampStr(params.actor.name || params.actor.email || 'User', BLUEPRINT_LIMITS.USER_LABEL_MAX) || 'User',
      userEmail: clampStr(params.actor.email || '', BLUEPRINT_LIMITS.EMAIL_MAX),
      userRole: params.actor.role,
      action: clampStr(params.action, 80),
      productName: clampStr(params.productName || '-', SETTINGS_LIMITS.LOG_TEXT_MAX),
      previousValue: clampStr(params.previousValue || '-', SETTINGS_LIMITS.LOG_VALUE_MAX),
      updatedValue: clampStr(params.updatedValue || '-', SETTINGS_LIMITS.LOG_VALUE_MAX),
      branch: params.branch || 'gursahaiganj',
      timestamp: serverTimestamp(),
    });
  } catch (err) {
    // Non-blocking so core inventory/stock saves never fail if audit logging fails
    console.warn('Activity log write skipped:', err);
  }
}

export async function fetchActivityLogs(maxItems = 200): Promise<ActivityLogEntry[]> {
  try {
    const q = query(
      collection(db, 'activityLogs'),
      orderBy('timestamp', 'desc'),
      limit(Math.min(500, Math.max(10, maxItems)))
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ActivityLogEntry, 'id'>) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'activityLogs');
  }
}

export async function deleteActivityLogEntry(logId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'activityLogs', logId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `activityLogs/${logId}`);
  }
}

export async function clearAllActivityLogs(ids: string[]): Promise<number> {
  const uniqueIds = Array.from(new Set(ids.filter((id) => typeof id === 'string' && id.trim().length > 0)));
  if (uniqueIds.length === 0) return 0;
  try {
    let deleted = 0;
    for (let i = 0; i < uniqueIds.length; i += 400) {
      const chunk = uniqueIds.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const id of chunk) {
        batch.delete(doc(db, 'activityLogs', id));
      }
      await batch.commit();
      deleted += chunk.length;
    }
    return deleted;
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, 'activityLogs');
  }
}

// ---------------------------------------------------------------------------
// Security: Device Summary, Login History, Active Sessions
// ---------------------------------------------------------------------------
export function getCurrentDeviceSummary(): string {
  if (typeof navigator === 'undefined') return 'Unknown device';
  const ua = navigator.userAgent || '';
  let os = 'Desktop';
  if (/android/i.test(ua)) os = 'Android';
  else if (/iphone|ipad|ipod/i.test(ua)) os = 'iOS';
  else if (/windows/i.test(ua)) os = 'Windows';
  else if (/macintosh|mac os/i.test(ua)) os = 'macOS';
  else if (/linux/i.test(ua)) os = 'Linux';

  let browser = 'Browser';
  if (/edg\//i.test(ua)) browser = 'Edge';
  else if (/chrome\//i.test(ua) && !/edg\//i.test(ua)) browser = 'Chrome';
  else if (/firefox\//i.test(ua)) browser = 'Firefox';
  else if (/safari\//i.test(ua) && !/chrome\//i.test(ua)) browser = 'Safari';

  return clampStr(`${browser} on ${os}`, SETTINGS_LIMITS.DEVICE_MAX);
}

export function getOrCreateLocalSessionId(): string {
  if (typeof window === 'undefined') return makeSafeDocId('sess');
  const key = 'ae_session_id';
  const existing = window.sessionStorage.getItem(key);
  if (existing && BLUEPRINT_LIMITS.ID_REGEX.test(existing)) return existing;
  const created = makeSafeDocId('sess');
  window.sessionStorage.setItem(key, created);
  return created;
}

export async function recordLoginHistory(params: {
  uid: string;
  name: string;
  email: string;
  role: UserRole;
  method: string;
  branch: BranchId;
}): Promise<void> {
  try {
    const id = makeSafeDocId('login');
    await setDoc(doc(db, 'loginHistory', id), {
      userUid: params.uid,
      userName: clampStr(params.name || params.email || 'User', BLUEPRINT_LIMITS.USER_LABEL_MAX) || 'User',
      userEmail: clampStr(params.email || '', BLUEPRINT_LIMITS.EMAIL_MAX),
      userRole: params.role,
      method: clampStr(params.method || 'Session', 60),
      device: getCurrentDeviceSummary(),
      branch: params.branch,
      timestamp: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Login history write skipped:', err);
  }
}

export async function upsertActiveSession(params: {
  sessionId: string;
  uid: string;
  name: string;
  email: string;
  role: UserRole;
  branch: BranchId;
}): Promise<void> {
  try {
    await setDoc(
      doc(db, 'userSessions', params.sessionId),
      {
        userUid: params.uid,
        userName: clampStr(params.name || params.email || 'User', BLUEPRINT_LIMITS.USER_LABEL_MAX) || 'User',
        userEmail: clampStr(params.email || '', BLUEPRINT_LIMITS.EMAIL_MAX),
        userRole: params.role,
        device: getCurrentDeviceSummary(),
        branch: params.branch,
        active: true,
        startedAt: serverTimestamp(),
        lastSeenAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    console.warn('Session upsert skipped:', err);
  }
}

export async function removeActiveSession(sessionId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'userSessions', sessionId));
  } catch {
    // Non-blocking on sign out
  }
}

const LOGIN_HISTORY_RETENTION_MS = 24 * 60 * 60 * 1000;

function extractTimestampMs(raw: unknown): number {
  if (!raw) return 0;
  if (typeof raw === 'object' && raw !== null) {
    if ('toMillis' in raw && typeof (raw as { toMillis?: unknown }).toMillis === 'function') {
      return Number((raw as { toMillis: () => number }).toMillis()) || 0;
    }
    if ('seconds' in raw && typeof (raw as { seconds?: unknown }).seconds === 'number') {
      return (raw as { seconds: number }).seconds * 1000;
    }
  }
  if (raw instanceof Date) return raw.getTime();
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  return 0;
}

export async function pruneExpiredLoginHistory(): Promise<number> {
  try {
    const cutoffMs = Date.now() - LOGIN_HISTORY_RETENTION_MS;
    const q = query(
      collection(db, 'loginHistory'),
      orderBy('timestamp', 'asc'),
      limit(250)
    );
    const snap = await getDocs(q);
    const expiredIds = snap.docs
      .filter((d) => {
        const ms = extractTimestampMs(d.data()?.timestamp);
        return ms > 0 && ms < cutoffMs;
      })
      .map((d) => d.id);

    if (expiredIds.length === 0) return 0;

    let deleted = 0;
    for (let i = 0; i < expiredIds.length; i += 400) {
      const chunk = expiredIds.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const id of chunk) {
        batch.delete(doc(db, 'loginHistory', id));
      }
      await batch.commit();
      deleted += chunk.length;
    }
    return deleted;
  } catch (err) {
    console.warn('Login history 24h cleanup skipped:', err);
    return 0;
  }
}

export async function fetchLoginHistory(maxItems = 100): Promise<LoginHistoryEntry[]> {
  try {
    const cutoffMs = Date.now() - LOGIN_HISTORY_RETENTION_MS;
    const q = query(
      collection(db, 'loginHistory'),
      orderBy('timestamp', 'desc'),
      limit(Math.min(300, Math.max(10, maxItems)))
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<LoginHistoryEntry, 'id'>) }))
      .filter((entry) => {
        const ms = extractTimestampMs(entry.timestamp);
        return ms === 0 || ms >= cutoffMs;
      });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'loginHistory');
  }
}

export async function fetchActiveSessions(maxItems = 100): Promise<UserSessionEntry[]> {
  try {
    const q = query(
      collection(db, 'userSessions'),
      orderBy('lastSeenAt', 'desc'),
      limit(Math.min(200, Math.max(10, maxItems)))
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<UserSessionEntry, 'id'>) }))
      .filter((s) => s.active !== false);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'userSessions');
  }
}

export async function terminateUserSession(sessionId: string): Promise<void> {
  try {
    // First mark active: false so any online device's real-time listener immediately logs out
    await updateDoc(doc(db, 'userSessions', sessionId), {
      active: false,
      revokedAt: serverTimestamp(),
    }).catch(() => {});
    // Then remove the session record cleanly so offline devices also log out on reconnect
    await deleteDoc(doc(db, 'userSessions', sessionId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `userSessions/${sessionId}`);
  }
}

// ---------------------------------------------------------------------------
// Admin User Management (uses secondary Firebase app so Admin stays signed in)
// ---------------------------------------------------------------------------
export async function createUserByAdmin(params: {
  name: string;
  email: string;
  mobile: string;
  password: string;
  role: UserRole;
  permissions: UserPermissions;
}): Promise<UserProfile> {
  const cleanName = clampStr(params.name, BLUEPRINT_LIMITS.NAME_MAX);
  const rawEmail = clampStr(params.email, BLUEPRINT_LIMITS.EMAIL_MAX).toLowerCase();
  const cleanMobile = params.mobile ? normalizePhoneNumber(params.mobile) : '';
  const hasRealEmail = rawEmail.length > 0 && !isSyntheticMobileEmail(rawEmail);

  if (!cleanName) throw new Error('Full name is required.');
  if (hasRealEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
    throw new Error('Enter a valid email address or leave email blank.');
  }
  if (cleanMobile && !BLUEPRINT_LIMITS.MOBILE_REGEX.test(cleanMobile)) {
    throw new Error('Enter a valid 10-digit mobile number.');
  }
  if (!hasRealEmail && !BLUEPRINT_LIMITS.MOBILE_REGEX.test(cleanMobile)) {
    throw new Error('Email is optional, please enter a 10-digit mobile number to create the account.');
  }
  if (params.password.length < 6) throw new Error('Initial password must be at least 6 characters.');

  const authEmail = hasRealEmail ? rawEmail : makeSyntheticMobileEmail(cleanMobile);
  const storedEmail = hasRealEmail ? rawEmail : '';

  const secondaryAppName = `ae_user_creator_${Date.now()}`;
  const secondaryApp = initializeApp(firebaseConfig, secondaryAppName);
  const secondaryAuth = getAuth(secondaryApp);
  let newUid = '';

  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, authEmail, params.password);
    newUid = cred.user.uid;
    if (hasRealEmail) {
      try {
        await sendEmailVerification(cred.user);
      } catch {
        // Verification email best-effort
      }
    }
    await signOut(secondaryAuth);
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    if (!hasRealEmail && code === 'auth/email-already-in-use') {
      throw new Error(
        'This mobile number already has a login account. Use "Set Password" on the user row to reset their password.'
      );
    }
    throw err;
  } finally {
    await deleteApp(secondaryApp).catch(() => {});
  }

  const resolvedPerms = resolveUserPermissions(params.role, params.permissions);
  const batch = writeBatch(db);
  batch.set(doc(db, 'users', newUid), {
    uid: newUid,
    name: cleanName,
    email: storedEmail,
    mobile: cleanMobile,
    role: params.role,
    approved: true,
    status: 'approved',
    disabled: false,
    permissions: resolvedPerms,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  if (params.role === 'Admin') {
    batch.set(doc(db, 'admins', newUid), {
      uid: newUid,
      email: storedEmail,
      name: cleanName,
      mobile: cleanMobile,
      createdAt: serverTimestamp(),
    });
  }

  if (BLUEPRINT_LIMITS.MOBILE_REGEX.test(cleanMobile)) {
    batch.set(doc(db, 'mobileClaims', cleanMobile), {
      mobile: cleanMobile,
      uid: newUid,
      role: params.role,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'phone_lookup', cleanMobile), {
      email: authEmail,
      uid: newUid,
    });
  }

  if (hasRealEmail) {
    const emailHash = await hashEmailForResetLookup(rawEmail);
    batch.set(doc(db, 'reset_lookup', emailHash), {
      active: true,
      uid: newUid,
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${newUid}`);
  }

  return {
    uid: newUid,
    name: cleanName,
    email: storedEmail,
    mobile: cleanMobile,
    role: params.role,
    approved: true,
    status: 'approved',
    disabled: false,
    permissions: resolvedPerms,
  };
}

export async function updateUserByAdmin(params: {
  target: UserProfile;
  name: string;
  mobile: string;
  role: UserRole;
  disabled: boolean;
  permissions: UserPermissions;
  isPrimaryAdminTarget: boolean;
}): Promise<void> {
  const cleanName = clampStr(params.name, BLUEPRINT_LIMITS.NAME_MAX);
  const cleanMobile = params.mobile ? normalizePhoneNumber(params.mobile) : '';
  if (!cleanName) throw new Error('Name is required.');
  if (cleanMobile && !BLUEPRINT_LIMITS.MOBILE_REGEX.test(cleanMobile)) {
    throw new Error('Enter a valid 10-digit mobile number or leave it blank.');
  }

  const nextRole: UserRole = params.isPrimaryAdminTarget ? 'Admin' : params.role;
  const nextDisabled = params.isPrimaryAdminTarget ? false : params.disabled;
  const resolvedPerms = resolveUserPermissions(nextRole, params.permissions);
  const prevMobile = normalizePhoneNumber(params.target.mobile || '');

  const batch = writeBatch(db);
  batch.update(doc(db, 'users', params.target.uid), {
    name: cleanName,
    mobile: cleanMobile,
    role: nextRole,
    disabled: nextDisabled,
    approved: nextDisabled ? false : params.target.approved,
    status: nextDisabled ? 'rejected' : params.target.approved ? 'approved' : params.target.status,
    permissions: resolvedPerms,
    updatedAt: serverTimestamp(),
  });

  if (nextRole === 'Admin' && !nextDisabled) {
    batch.set(doc(db, 'admins', params.target.uid), {
      uid: params.target.uid,
      email: params.target.email,
      name: cleanName,
      mobile: cleanMobile,
      createdAt: serverTimestamp(),
    });
  } else if (!params.isPrimaryAdminTarget && (nextRole !== 'Admin' || nextDisabled)) {
    batch.delete(doc(db, 'admins', params.target.uid));
  }

  let existingLookupEmail = '';
  if (prevMobile && BLUEPRINT_LIMITS.MOBILE_REGEX.test(prevMobile)) {
    try {
      const prevLookupSnap = await getDoc(doc(db, 'phone_lookup', prevMobile));
      if (prevLookupSnap.exists()) {
        existingLookupEmail = String(prevLookupSnap.data()?.email || '').trim().toLowerCase();
      }
    } catch {
      // Fall back to deterministic email below
    }
  }

  if (prevMobile && prevMobile !== cleanMobile && BLUEPRINT_LIMITS.MOBILE_REGEX.test(prevMobile)) {
    batch.delete(doc(db, 'mobileClaims', prevMobile));
    batch.delete(doc(db, 'phone_lookup', prevMobile));
  }
  if (BLUEPRINT_LIMITS.MOBILE_REGEX.test(cleanMobile)) {
    const targetEmail = (params.target.email || '').trim().toLowerCase();
    const lookupEmail =
      targetEmail && !isSyntheticMobileEmail(targetEmail)
        ? targetEmail
        : existingLookupEmail || makeSyntheticMobileEmail(prevMobile || cleanMobile);
    batch.set(doc(db, 'mobileClaims', cleanMobile), {
      mobile: cleanMobile,
      uid: params.target.uid,
      role: nextRole,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'phone_lookup', cleanMobile), {
      email: lookupEmail,
      uid: params.target.uid,
    });
  }

  if (
    params.target.email &&
    params.target.email.includes('@') &&
    !isSyntheticMobileEmail(params.target.email)
  ) {
    const emailHash = await hashEmailForResetLookup(params.target.email);
    const isActiveForReset = !nextDisabled && params.target.approved;
    if (isActiveForReset) {
      batch.set(doc(db, 'reset_lookup', emailHash), {
        active: true,
        uid: params.target.uid,
      });
    } else {
      batch.delete(doc(db, 'reset_lookup', emailHash));
    }
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${params.target.uid}`);
  }
}

export async function sendUserPasswordReset(email: string): Promise<void> {
  if (!email || !email.includes('@')) throw new Error('Valid user email is required.');
  await sendPasswordResetEmail(auth, email.trim().toLowerCase());
}

/**
 * Allows an Admin to set/reset the login password for a mobile-only Staff/Manager
 * account without requiring server-side Firebase Admin SDK or IAM privileges.
 * Creates a fresh Firebase Auth credential on an isolated secondary app,
 * atomically moves phone_lookup/mobileClaims to the new UID, disables the old
 * user document, and terminates the old UID's active sessions.
 * Passwords are never written to Firestore or local storage.
 */
export async function resetMobileUserPasswordByAdmin(params: {
  target: UserProfile;
  newPassword: string;
}): Promise<UserProfile> {
  const { target, newPassword } = params;
  const hasRealEmail = Boolean(
    target.email && target.email.includes('@') && !isSyntheticMobileEmail(target.email)
  );
  if (hasRealEmail) {
    throw new Error('This account has a real email. Use the Reset button to send a reset email.');
  }
  const cleanMobile = normalizePhoneNumber(target.mobile || '');
  if (!BLUEPRINT_LIMITS.MOBILE_REGEX.test(cleanMobile)) {
    throw new Error('A valid 10-digit mobile number is required to reset this account password.');
  }
  if (!newPassword || newPassword.length < 6) {
    throw new Error('New password must be at least 6 characters.');
  }
  if (target.role === 'Admin') {
    throw new Error('Admin accounts cannot be reset via mobile-only credential rotation.');
  }

  const suffix = `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  const newAuthEmail = makeSyntheticMobileEmail(cleanMobile, suffix);

  const secondaryAppName = `ae_pwd_reset_${Date.now()}`;
  const secondaryApp = initializeApp(firebaseConfig, secondaryAppName);
  const secondaryAuth = getAuth(secondaryApp);
  let newUid = '';

  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, newAuthEmail, newPassword);
    newUid = cred.user.uid;
    await signOut(secondaryAuth);
  } finally {
    await deleteApp(secondaryApp).catch(() => {});
  }

  const resolvedPerms = resolveUserPermissions(target.role, target.permissions);
  const isDisabled = Boolean(target.disabled) || target.status === 'rejected';
  const nextApproved = isDisabled ? false : Boolean(target.approved);
  const nextStatus = isDisabled ? 'rejected' : target.approved ? 'approved' : target.status;

  const batch = writeBatch(db);
  batch.set(doc(db, 'users', newUid), {
    uid: newUid,
    name: clampStr(target.name || 'Staff', BLUEPRINT_LIMITS.NAME_MAX),
    email: '',
    mobile: cleanMobile,
    role: target.role,
    approved: nextApproved,
    status: nextStatus,
    disabled: isDisabled,
    permissions: resolvedPerms,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Immediately revoke the old UID's access & hide it from User Management
  batch.update(doc(db, 'users', target.uid), {
    disabled: true,
    approved: false,
    status: 'rejected',
    replacedByUid: newUid,
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'mobileClaims', cleanMobile), {
    mobile: cleanMobile,
    uid: newUid,
    role: target.role,
    createdAt: serverTimestamp(),
  });

  batch.set(doc(db, 'phone_lookup', cleanMobile), {
    email: newAuthEmail,
    uid: newUid,
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${newUid}`);
  }

  // Best-effort revoke active sessions belonging to the old UID
  try {
    const oldSessionsSnap = await getDocs(
      query(collection(db, 'userSessions'), where('userUid', '==', target.uid), limit(50))
    );
    await Promise.all(oldSessionsSnap.docs.map((d) => terminateUserSession(d.id)));
  } catch {
    // Non-blocking best-effort cleanup
  }

  return {
    ...target,
    uid: newUid,
    email: '',
    mobile: cleanMobile,
    permissions: resolvedPerms,
    approved: nextApproved,
    status: nextStatus,
    disabled: isDisabled,
  };
}

export async function deleteUserRecordByAdmin(target: UserProfile): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'users', target.uid));
  batch.delete(doc(db, 'admins', target.uid));
  const cleanMobile = normalizePhoneNumber(target.mobile || '');
  if (BLUEPRINT_LIMITS.MOBILE_REGEX.test(cleanMobile)) {
    batch.delete(doc(db, 'mobileClaims', cleanMobile));
    batch.delete(doc(db, 'phone_lookup', cleanMobile));
  }
  if (
    target.email &&
    target.email.includes('@') &&
    !isSyntheticMobileEmail(target.email)
  ) {
    const emailHash = await hashEmailForResetLookup(target.email);
    batch.delete(doc(db, 'reset_lookup', emailHash));
  }
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${target.uid}`);
  }
}

// ---------------------------------------------------------------------------
// Damaged Stock Management
// ---------------------------------------------------------------------------
export async function fetchDamagedStock(branch?: BranchId): Promise<DamagedStockEntry[]> {
  try {
    const q = query(collection(db, 'damagedStock'), orderBy('createdAt', 'desc'), limit(200));
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<DamagedStockEntry, 'id'>),
    }));
    return branch ? items.filter((i) => normalizeBranch(i.branch) === branch) : items;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'damagedStock');
  }
}

export async function createDamagedStockEntry(params: {
  productId: string;
  productLabel: string;
  category: string;
  qty: number;
  serials: string[];
  reason: string;
  status: DamagedStockEntry['status'];
  branch: BranchId;
  actor: { uid: string; name: string };
}): Promise<DamagedStockEntry> {
  const id = makeSafeDocId('dmg');
  const payload = {
    productId: clampStr(params.productId, BLUEPRINT_LIMITS.ID_MAX),
    productLabel: clampStr(params.productLabel, BLUEPRINT_LIMITS.PRODUCT_LABEL_MAX),
    category: clampStr(params.category, 80),
    qty: Math.max(1, Math.min(BLUEPRINT_LIMITS.QTY_MAX, Math.floor(Number(params.qty) || 1))),
    serials: params.serials.map((s) => clampStr(s, BLUEPRINT_LIMITS.SERIAL_ITEM_MAX)).filter(Boolean).slice(0, 100),
    reason: clampStr(params.reason, SETTINGS_LIMITS.NOTES_MAX),
    status: params.status,
    branch: params.branch,
    reportedBy: clampStr(params.actor.name || 'User', BLUEPRINT_LIMITS.USER_LABEL_MAX),
    reportedByUid: params.actor.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'damagedStock', id), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `damagedStock/${id}`);
  }
  return { id, ...payload };
}

export async function updateDamagedStockStatus(
  id: string,
  status: DamagedStockEntry['status']
): Promise<void> {
  try {
    await updateDoc(doc(db, 'damagedStock', id), { status, updatedAt: serverTimestamp() });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `damagedStock/${id}`);
  }
}

export async function deleteDamagedStockEntry(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'damagedStock', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `damagedStock/${id}`);
  }
}

// ---------------------------------------------------------------------------
// Excel (.xlsx) Export, JSON Backup, and Excel/CSV Product Import
// ---------------------------------------------------------------------------
export async function exportProductsToExcel(branch: BranchId): Promise<number> {
  const products = await fetchAllCollectionChunked<Product>({
    collectionName: 'products',
    branch,
  });
  const rows = products.map((p) => ({
    ID: p.id,
    Branch: normalizeBranch(p.branch),
    Category: p.category,
    Brand: p.brand,
    Model: p.model || '',
    Spec: p.spec || '',
    Quantity: p.qty,
    Serials: (p.serials || []).join(', '),
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Products');
  XLSX.writeFile(wb, `Ajeet_Electronics_Products_${branch}_${todayISO()}.xlsx`);
  return rows.length;
}

export async function exportTransactionsToExcel(branch: BranchId): Promise<number> {
  const history = await fetchAllCollectionChunked<StockHistoryEntry>({
    collectionName: 'history',
    branch,
  });
  const rows = history.map((h) => ({
    ID: h.id,
    Date: h.date,
    Type: h.type,
    Branch: normalizeBranch(h.branch),
    Category: h.category,
    Brand: h.brand,
    Product: h.product,
    Quantity: h.qty,
    Party: h.party,
    Amount: h.amount ?? '',
    PaymentStatus: h.paymentStatus ?? '',
    Details: h.details,
    User: h.user,
    Status: h.status,
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Transactions');
  XLSX.writeFile(wb, `Ajeet_Electronics_Transactions_${branch}_${todayISO()}.xlsx`);
  return rows.length;
}

export async function exportStockHistoryToExcel(branch: BranchId): Promise<number> {
  const history = await fetchAllCollectionChunked<StockHistoryEntry>({
    collectionName: 'history',
    branch,
  });
  const rows = history.map((h) => ({
    Date: h.date,
    Movement: h.type === 'IN' ? 'Stock Inward' : 'Stock Outward',
    Product: h.product,
    Category: h.category,
    Brand: h.brand,
    Qty: h.qty,
    Party: h.party,
    RecordedBy: h.user,
    Notes: h.details,
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Stock History');
  XLSX.writeFile(wb, `Ajeet_Electronics_Stock_History_${branch}_${todayISO()}.xlsx`);
  return rows.length;
}

export async function downloadFullFirestoreBackupJson(params: {
  branch: BranchId;
  company: CompanyProfile;
  settings: AppSettings;
  users: UserProfile[];
}): Promise<{ products: number; history: number; vendors: number }> {
  const [products, history, vendors] = await Promise.all([
    fetchAllCollectionChunked<Product>({ collectionName: 'products' }),
    fetchAllCollectionChunked<StockHistoryEntry>({ collectionName: 'history' }),
    fetchAllCollectionChunked<Vendor>({ collectionName: 'vendors' }),
  ]);

  const payload = {
    meta: {
      app: 'Ajeet Electronics SM',
      exportedAt: new Date().toISOString(),
      branch: params.branch,
      version: 2,
    },
    company: params.company,
    appSettings: params.settings,
    users: params.users.map((u) => ({
      uid: u.uid,
      name: u.name,
      email: u.email,
      mobile: u.mobile,
      role: u.role,
      approved: u.approved,
      status: u.status,
      disabled: Boolean(u.disabled),
    })),
    products,
    history,
    vendors,
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Ajeet_Electronics_Backup_${todayISO()}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);

  return { products: products.length, history: history.length, vendors: vendors.length };
}

export interface ParsedImportProduct {
  rowNum: number;
  category: ProductCategory;
  brand: string;
  model: string;
  spec: string;
  qty: number;
  serials: string[];
  branch: BranchId;
  valid: boolean;
  error?: string;
}

function normalizeCategoryInput(raw: unknown): ProductCategory | null {
  const clean = String(raw ?? '').trim().toLowerCase();
  if (clean === 'solar panel' || clean === 'solar panels' || clean === 'panel') return 'Solar Panel';
  if (clean === 'battery' || clean === 'batteries') return 'Battery';
  if (clean === 'inverter' || clean === 'inverters') return 'Inverter';
  if (clean === 'other item' || clean === 'other items' || clean === 'other') return 'Other Item';
  return null;
}

export async function parseProductImportFile(
  file: File,
  defaultBranch: BranchId
): Promise<ParsedImportProduct[]> {
  const nameLower = file.name.toLowerCase();
  if (!nameLower.endsWith('.xlsx') && !nameLower.endsWith('.xls') && !nameLower.endsWith('.csv')) {
    throw new Error('Only .xlsx, .xls, or .csv files are supported.');
  }
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const firstSheet = wb.SheetNames[0];
  if (!firstSheet) throw new Error('The uploaded file contains no sheets.');
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[firstSheet], {
    defval: '',
  });
  if (rawRows.length === 0) throw new Error('The uploaded file has no data rows.');
  if (rawRows.length > 500) {
    throw new Error('Import is limited to 500 rows per batch. Please split larger files.');
  }

  const pick = (row: Record<string, unknown>, keys: string[]) => {
    for (const k of Object.keys(row)) {
      const normalized = k.trim().toLowerCase();
      if (keys.includes(normalized)) return row[k];
    }
    return '';
  };

  return rawRows.map((row, idx) => {
    const rawCat = pick(row, ['category', 'type', 'product category']);
    const cat = normalizeCategoryInput(rawCat);
    const brand = clampStr(String(pick(row, ['brand', 'company', 'make'])), BLUEPRINT_LIMITS.BRAND_MAX);
    const model = clampStr(String(pick(row, ['model', 'name', 'item name', 'model name'])), BLUEPRINT_LIMITS.MODEL_MAX);
    const spec = clampStr(String(pick(row, ['spec', 'watt', 'wattage', 'ah', 'kw', 'unit', 'capacity'])), BLUEPRINT_LIMITS.SPEC_MAX);
    const rawQty = Number(pick(row, ['qty', 'quantity', 'stock', 'opening stock']));
    const rawSerials = String(pick(row, ['serials', 'serial', 'serial numbers', 'sn']) || '');
    const rawBranch = String(pick(row, ['branch', 'location']) || '').trim();
    const branch = rawBranch ? normalizeBranch(rawBranch) : defaultBranch;
    const serials = Array.from(
      new Set(
        rawSerials
          .split(/[\n,;]+/)
          .map((s) => clampStr(s, BLUEPRINT_LIMITS.SERIAL_ITEM_MAX))
          .filter(Boolean)
      )
    ).slice(0, BLUEPRINT_LIMITS.SERIALS_MAX_COUNT);

    if (!cat) {
      return {
        rowNum: idx + 2,
        category: 'Other Item',
        brand,
        model,
        spec,
        qty: 0,
        serials,
        branch,
        valid: false,
        error: `Invalid category "${String(rawCat || '')}". Use: ${CATEGORIES.join(', ')}`,
      };
    }
    if (!brand) {
      return {
        rowNum: idx + 2,
        category: cat,
        brand: '',
        model,
        spec,
        qty: 0,
        serials,
        branch,
        valid: false,
        error: 'Brand is required.',
      };
    }
    if (!Number.isFinite(rawQty) || rawQty < 0 || rawQty > BLUEPRINT_LIMITS.QTY_MAX) {
      return {
        rowNum: idx + 2,
        category: cat,
        brand,
        model,
        spec,
        qty: 0,
        serials,
        branch,
        valid: false,
        error: 'Quantity must be a valid non-negative number.',
      };
    }

    return {
      rowNum: idx + 2,
      category: cat,
      brand,
      model,
      spec,
      qty: Math.floor(rawQty),
      serials,
      branch,
      valid: true,
    };
  });
}

export async function importProductsSkipDuplicates(
  rows: ParsedImportProduct[],
  uid: string
): Promise<{ imported: number; skippedDuplicates: number; invalid: number }> {
  let imported = 0;
  let skippedDuplicates = 0;
  let invalid = 0;

  for (const row of rows) {
    if (!row.valid) {
      invalid++;
      continue;
    }
    const productKey = buildProductKey({
      category: row.category,
      brand: row.brand,
      model: row.model,
      spec: row.spec,
      branch: row.branch,
    });
    const existing = await findProductByKey(row.branch, productKey);
    if (existing) {
      skippedDuplicates++;
      continue;
    }

    const id = makeSafeDocId('prod');
    await setDoc(doc(db, 'products', id), {
      productKey,
      category: row.category,
      brand: row.brand,
      model: row.model,
      spec: row.spec,
      qty: row.qty,
      serials: row.serials,
      branch: row.branch,
      searchTokens: buildProductSearchTokens({
        category: row.category,
        brand: row.brand,
        model: row.model,
        spec: row.spec,
        serials: row.serials,
      }),
      createdBy: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    imported++;
  }

  return { imported, skippedDuplicates, invalid };
}

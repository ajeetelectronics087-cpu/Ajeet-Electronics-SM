import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import {
  ConfirmationResult,
  EmailAuthProvider,
  RecaptchaVerifier,
  User,
  createUserWithEmailAndPassword,
  linkWithCredential,
  onAuthStateChanged,
  reauthenticateWithCredential,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPhoneNumber,
  signInWithPopup,
  signOut,
  updatePassword,
  updateProfile,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  formatFirebaseAuthError,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from './firebase';
import {
  BLUEPRINT_LIMITS,
  BranchId,
  BranchStats,
  CATEGORIES,
  CompanyProfile,
  DEFAULT_COMPANY_PROFILE,
  PageId,
  PaymentStatus,
  PRIMARY_ADMIN_EMAIL,
  Product,
  ProductCategory,
  StockHistoryEntry,
  UserProfile,
  Vendor,
  VendorType,
  buildProductKey,
  buildProductLabel,
  clampStr,
  createEmptyBranchStats,
  getBranchLabel,
  getBranchShortLabel,
  isSyntheticMobileEmail,
  makeSafeDocId,
  maskEmailAddress,
  normalizeBranch,
  normalizePhoneNumber,
  todayISO,
} from './types/inventory';
import {
  buildHistorySearchTokens,
  buildProductSearchTokens,
  buildVendorSearchTokens,
} from './utils/searchTokens';
import {
  applyHistoryDeltaToStats,
  applyProductDeltaToStats,
  fetchAllCollectionChunked,
  findDuplicateHistoryEntry,
  findProductByKey,
  findProductForInwardAggregation,
  findVendorByExactName,
  getProductById,
  normalizeStatsForToday,
  rebuildBranchStatsAndSyncLegacy,
  toFirestoreBranchStatsPayload,
} from './services/firestoreQueries';
import { isEmailRegisteredForReset, syncResetLookupRecord } from './utils/resetLookup';
import { ErrorBoundary } from './components/ErrorBoundary';
import { WelcomeSplash } from './components/WelcomeSplash';
import { LoginScreen } from './components/LoginScreen';
import {
  ConfirmModal,
  ConfirmState,
  EditProductModal,
  EditProductPayload,
  InfoModal,
  InfoModalState,
} from './components/ConfirmModal';
import {
  CategoryDetailsPage,
  DashboardMetricPage,
  DashboardPage,
  OtherItemsPage,
  RecentTransactionsPage,
  StockPage,
  StockViewMode,
} from './components/DashboardAndStock';
import type {
  InwardPayload,
  OutwardBatchPayload,
  OutwardPayload,
} from './components/StockTransactions';
import type { BackupSnapshot, HistoryQuickFilter } from './components/OperationsPages';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallBanner';
import { saveDailyAutoBackup } from './utils/autoBackup';
import { AppSettings, DEFAULT_APP_SETTINGS, mergeAppSettings } from './types/settings';
import {
  getOrCreateLocalSessionId,
  logActivity,
  recordLoginHistory,
  removeActiveSession,
  upsertActiveSession,
} from './services/settingsService';

const InwardPage = lazy(() =>
  import('./components/StockTransactions').then((m) => ({ default: m.InwardPage }))
);
const OutwardPage = lazy(() =>
  import('./components/StockTransactions').then((m) => ({ default: m.OutwardPage }))
);
const HistoryPage = lazy(() =>
  import('./components/OperationsPages').then((m) => ({ default: m.HistoryPage }))
);
const VendorsPage = lazy(() =>
  import('./components/OperationsPages').then((m) => ({ default: m.VendorsPage }))
);
const ExportPage = lazy(() =>
  import('./components/OperationsPages').then((m) => ({ default: m.ExportPage }))
);
const ReportsPage = lazy(() =>
  import('./components/ReportsPage').then((m) => ({ default: m.ReportsPage }))
);
const QuotationPage = lazy(() =>
  import('./components/QuotationView').then((m) => ({ default: m.QuotationPage }))
);
const PendingApprovalsPage = lazy(() =>
  import('./components/AdminPages').then((m) => ({ default: m.PendingApprovalsPage }))
);
const ProfilePage = lazy(() =>
  import('./components/AdminPages').then((m) => ({ default: m.ProfilePage }))
);
const SettingsModule = lazy(() =>
  import('./components/SettingsModule').then((m) => ({ default: m.SettingsModule }))
);

const NAV_ITEMS: { id: PageId; label: string; icon: string; adminOnly?: boolean }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: '⌂' },
  { id: 'stock', label: 'Stock / Products', icon: '▣' },
  { id: 'otherItems', label: 'Other Items', icon: '＋' },
  { id: 'recentTransactions', label: 'Recent Transactions', icon: '🕒' },
  { id: 'history', label: 'Stock History', icon: '▤' },
  { id: 'reports', label: 'Reports & Analytics', icon: '◔' },
  { id: 'vendors', label: 'Vendors', icon: '♙' },
  { id: 'quotation', label: 'Quotation', icon: '▤', adminOnly: true },
  { id: 'export', label: 'Backup & Export', icon: '⇩' },
  { id: 'approvals', label: 'Pending Approvals', icon: '✓', adminOnly: true },
  { id: 'settings', label: 'Settings', icon: '⚙', adminOnly: true },
];

export default function App() {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [isEmailVerified, setIsEmailVerified] = useState(false);
  const [providerVersion, setProviderVersion] = useState(0);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [profileLoaded, setProfileLoaded] = useState(false);

  const [selectedBranch, setSelectedBranch] = useState<BranchId>(() => {
    if (typeof window === 'undefined') return 'gursahaiganj';
    const saved = window.localStorage.getItem('ae_active_branch');
    return saved === 'kanpur' ? 'kanpur' : 'gursahaiganj';
  });

  const [branchStats, setBranchStats] = useState<BranchStats>(() =>
    createEmptyBranchStats(selectedBranch)
  );
  const [statsSyncing, setStatsSyncing] = useState(false);
  const [dataVersion, setDataVersion] = useState(0);
  const bumpDataVersion = useCallback(() => setDataVersion((v) => v + 1), []);
  const autoRebuiltBranchRef = useRef<Set<string>>(new Set());

  const [users, setUsers] = useState<UserProfile[]>([]);
  const [company, setCompany] = useState<CompanyProfile>(DEFAULT_COMPANY_PROFILE);
  const [appSettings, setAppSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const recordedLoginSessionRef = useRef<string | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('ae_active_branch', selectedBranch);
    }
    setBranchStats(createEmptyBranchStats(selectedBranch));
  }, [selectedBranch]);

  const activeBranchFilter = selectedBranch;
  const defaultEntryBranch: BranchId = selectedBranch;

  const [activePage, setActivePage] = useState<PageId>('dashboard');
  const [pageTrail, setPageTrail] = useState<PageId[]>([]);
  const [activeCategory, setActiveCategory] = useState<ProductCategory>('Solar Panel');
  const [stockFilterCat, setStockFilterCat] = useState<string>('');
  const [stockQuickMode, setStockQuickMode] = useState<StockViewMode>('all');
  const [inwardPrefillProduct, setInwardPrefillProduct] = useState<Product | null>(null);
  const [historyQuickFilter, setHistoryQuickFilter] = useState<HistoryQuickFilter>({
    type: '',
    category: '',
    dateScope: '',
    payment: '',
  });

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [branchMenuOpen, setBranchMenuOpen] = useState(false);
  const [branchSwitchConfirmOpen, setBranchSwitchConfirmOpen] = useState(false);
  const [idleCountdownSec, setIdleCountdownSec] = useState<number | null>(null);
  const [splashVisible, setSplashVisible] = useState(false);
  const playedIntroUidRef = useRef<string | null>(null);
  const authHistoryGuardedRef = useRef(false);
  const reloginCheckDoneRef = useRef(false);
  const resetLookupSyncedRef = useRef<Set<string>>(new Set());
  const sessionConfirmedRef = useRef<string | null>(null);

  // Hydrate saved Light / Dark Theme on mount
  useEffect(() => {
    try {
      const savedTheme = window.localStorage.getItem('ae_theme_mode');
      document.documentElement.classList.toggle('ae-theme-dark', savedTheme === 'dark');
    } catch {
      // Ignore storage errors
    }
  }, []);

  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [infoModal, setInfoModal] = useState<InfoModalState | null>(null);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const txInFlightRef = useRef<Set<string>>(new Set());
  const recentTxSignatureRef = useRef<Map<string, number>>(new Map());
  const smsConfirmationRef = useRef<ConfirmationResult | null>(null);
  const recaptchaVerifierRef = useRef<RecaptchaVerifier | null>(null);
  const pendingSmsSignupRef = useRef<{
    name: string;
    mobile: string;
    email: string;
    password: string;
  } | null>(null);
  const smsLinkingRef = useRef(false);

  const isUserAccountVerified = useCallback(
    (user: User | null) =>
      Boolean(
        user &&
          (user.emailVerified || user.phoneNumber || isSyntheticMobileEmail(user.email))
      ),
    []
  );

  const notify = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 2800);
  }, []);

  const syncPhoneLookupRecord = useCallback(
    async (uid: string, email: string, rawMobile: string) => {
      const normalizedPhone = normalizePhoneNumber(rawMobile);
      const cleanEmail = email.trim().toLowerCase();
      if (!BLUEPRINT_LIMITS.MOBILE_REGEX.test(normalizedPhone) || !cleanEmail) return;
      try {
        const lookupRef = doc(db, 'phone_lookup', normalizedPhone);
        const snap = await getDoc(lookupRef);
        if (!snap.exists()) {
          await setDoc(lookupRef, {
            email: cleanEmail,
            uid,
          });
        }
      } catch {
        // Non-blocking best-effort sync for legacy accounts
      }
    },
    []
  );

  const resolveEmailFromIdentifier = useCallback(async (identifier: string): Promise<string> => {
    const trimmed = identifier.trim();
    if (!trimmed) {
      throw new Error('Please enter your Email Address or 10-digit Mobile Number.');
    }
    if (trimmed.includes('@')) {
      return trimmed;
    }

    const normalizedPhone = normalizePhoneNumber(trimmed);
    if (!BLUEPRINT_LIMITS.MOBILE_REGEX.test(normalizedPhone)) {
      throw new Error('Please enter a valid Email Address or 10-digit Mobile Number.');
    }

    const lookupSnap = await getDoc(doc(db, 'phone_lookup', normalizedPhone));
    if (lookupSnap.exists()) {
      const linkedEmail = String(lookupSnap.data()?.email || '').trim();
      if (linkedEmail) return linkedEmail;
    }

    try {
      const fallbackSnap = await getDocs(
        query(collection(db, 'users'), where('mobile', '==', normalizedPhone), limit(1))
      );
      if (!fallbackSnap.empty) {
        const foundEmail = String(fallbackSnap.docs[0].data()?.email || '').trim();
        if (foundEmail) return foundEmail;
      }
    } catch {
      // Unauthenticated users cannot list PII in users collection; fall through to friendly message
    }

    throw new Error(
      'No account is registered with this mobile number. Please check the number, sign in with your Email, or create a new account.'
    );
  }, []);

  const createStaffRequestForUser = useCallback(
    async (user: User, name: string, mobile: string): Promise<boolean> => {
      if (!user.email) return false;
      const cleanPhone = normalizePhoneNumber(mobile);
      if (!BLUEPRINT_LIMITS.MOBILE_REGEX.test(cleanPhone)) {
        notify('Valid 10-digit mobile number enter karein');
        return false;
      }

      const claimRef = doc(db, 'mobileClaims', cleanPhone);
      const claimSnap = await getDoc(claimRef);
      let reuseAllowed = false;

      if (claimSnap.exists()) {
        const claim = claimSnap.data() as { role?: string };
        if (claim.role === 'Admin') {
          notify('This number is assigned to an Admin account and cannot be reused for Staff');
          return false;
        }
        const reuseSnap = await getDoc(doc(db, 'reuseNumbers', cleanPhone));
        if (!reuseSnap.exists()) {
          notify(
            'This mobile number is already registered or awaiting approval. Admin ko Pending Approvals se purani request clear ya reuse permission deni hogi.'
          );
          return false;
        }
        reuseAllowed = true;
      }

      const lookupRef = doc(db, 'phone_lookup', cleanPhone);
      const lookupSnap = await getDoc(lookupRef);
      const cleanEmail = clampStr(user.email, BLUEPRINT_LIMITS.EMAIL_MAX).toLowerCase();

      const batch = writeBatch(db);
      const userRef = doc(db, 'users', user.uid);
      batch.set(userRef, {
        uid: user.uid,
        name: clampStr(name, BLUEPRINT_LIMITS.NAME_MAX),
        email: cleanEmail,
        mobile: cleanPhone,
        role: 'Staff',
        approved: false,
        status: 'pending',
        lastLogin: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (reuseAllowed) {
        batch.update(claimRef, {
          mobile: cleanPhone,
          uid: user.uid,
          role: 'Staff',
          createdAt: serverTimestamp(),
        });
        batch.delete(doc(db, 'reuseNumbers', cleanPhone));
      } else {
        batch.set(claimRef, {
          mobile: cleanPhone,
          uid: user.uid,
          role: 'Staff',
          createdAt: serverTimestamp(),
        });
      }

      if (!lookupSnap.exists()) {
        batch.set(lookupRef, {
          email: cleanEmail,
          uid: user.uid,
        });
      } else if (lookupSnap.data()?.uid === user.uid) {
        batch.update(lookupRef, {
          email: cleanEmail,
          uid: user.uid,
        });
      }

      await batch.commit();
      notify('Signup request Admin approval ke liye bhej di gayi hai');
      return true;
    },
    [notify]
  );

  const syncVerifiedUserRecord = useCallback(
    async (user: User) => {
      if (!isUserAccountVerified(user)) return;
      const emailLower = (user.email || '').toLowerCase();
      const isPrimary =
        (emailLower === PRIMARY_ADMIN_EMAIL.toLowerCase() ||
          emailLower === 'ajeetelectronics87@gmail.com') &&
        user.emailVerified;
      try {
        const userRef = doc(db, 'users', user.uid);
        const snap = await getDoc(userRef);
        if (!snap.exists() && isPrimary) {
          const batch = writeBatch(db);
          const displayName = clampStr(
            user.displayName || 'Administrator',
            BLUEPRINT_LIMITS.NAME_MAX
          );
          const email = clampStr(user.email || PRIMARY_ADMIN_EMAIL, BLUEPRINT_LIMITS.EMAIL_MAX);
          batch.set(userRef, {
            uid: user.uid,
            name: displayName,
            email,
            mobile: '',
            role: 'Admin',
            approved: true,
            status: 'approved',
            lastLogin: serverTimestamp(),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          batch.set(doc(db, 'admins', user.uid), {
            uid: user.uid,
            email,
            name: displayName,
            mobile: '',
            createdAt: serverTimestamp(),
          });
          const companySnap = await getDoc(doc(db, 'settings', 'companyProfile'));
          if (!companySnap.exists()) {
            batch.set(doc(db, 'settings', 'companyProfile'), {
              ...DEFAULT_COMPANY_PROFILE,
              updatedBy: user.uid,
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit();
        } else if (!snap.exists() && !isPrimary) {
          const draftKey = `ae_pending_signup_${user.uid}`;
          const rawDraft =
            typeof window !== 'undefined' ? window.sessionStorage.getItem(draftKey) : null;
          if (rawDraft) {
            try {
              const parsed = JSON.parse(rawDraft) as { name?: string; mobile?: string };
              const cleanName = clampStr(
                parsed.name || user.displayName || '',
                BLUEPRINT_LIMITS.NAME_MAX
              );
              const cleanMobile = normalizePhoneNumber(parsed.mobile || '');
              if (cleanName && BLUEPRINT_LIMITS.MOBILE_REGEX.test(cleanMobile)) {
                const ok = await createStaffRequestForUser(user, cleanName, cleanMobile);
                if (ok) {
                  window.sessionStorage.removeItem(draftKey);
                }
              }
            } catch {
              window.sessionStorage.removeItem(draftKey);
            }
          }
        } else if (snap.exists()) {
          if (typeof window !== 'undefined') {
            window.sessionStorage.removeItem(`ae_pending_signup_${user.uid}`);
          }
          const prof = snap.data() as Partial<UserProfile>;
          const shouldHaveAdminDoc =
            isPrimary ||
            (prof.role === 'Admin' && prof.approved === true && prof.status === 'approved');
          if (shouldHaveAdminDoc && user.email) {
            void getDoc(doc(db, 'admins', user.uid))
              .then((adminSnap) => {
                if (!adminSnap.exists()) {
                  return setDoc(doc(db, 'admins', user.uid), {
                    uid: user.uid,
                    email: clampStr(user.email || '', BLUEPRINT_LIMITS.EMAIL_MAX),
                    name: clampStr(prof.name || 'Administrator', BLUEPRINT_LIMITS.NAME_MAX) || 'Administrator',
                    mobile: clampStr(prof.mobile || '', BLUEPRINT_LIMITS.MOBILE_MAX),
                    createdAt: serverTimestamp(),
                  });
                }
              })
              .catch(() => {});
          }
          const existingMobile = normalizePhoneNumber(String(snap.data().mobile || ''));
          if (BLUEPRINT_LIMITS.MOBILE_REGEX.test(existingMobile) && user.email) {
            void syncPhoneLookupRecord(user.uid, user.email, existingMobile);
          } else if (isPrimary && user.email) {
            void getDoc(doc(db, 'settings', 'companyProfile'))
              .then((companySnap) => {
                const adminMob = normalizePhoneNumber(String(companySnap.data()?.adminMobile || ''));
                if (BLUEPRINT_LIMITS.MOBILE_REGEX.test(adminMob) && user.email) {
                  return syncPhoneLookupRecord(user.uid, user.email, adminMob);
                }
              })
              .catch(() => {});
          }
          void updateDoc(userRef, {
            lastLogin: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
      }
    },
    [createStaffRequestForUser, syncPhoneLookupRecord]
  );

  // Auth listener & Primary Admin provisioning
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (smsLinkingRef.current) {
        return;
      }
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        setIsEmailVerified(false);
        setUserProfile(null);
        setProfileLoaded(true);
        playedIntroUidRef.current = null;
        return;
      }

      const verified = isUserAccountVerified(user);
      setIsEmailVerified(verified);
      if (!verified) {
        setUserProfile(null);
        setProfileLoaded(true);
        return;
      }

      setProfileLoaded(false);
      await syncVerifiedUserRecord(user);
    });
    return () => unsub();
  }, [isUserAccountVerified, syncVerifiedUserRecord]);

  // Listen to own user profile in real time (only after email is verified)
  useEffect(() => {
    if (!authReady || !firebaseUser || !isEmailVerified) return;
    const unsub = onSnapshot(
      doc(db, 'users', firebaseUser.uid),
      (snap) => {
        if (snap.exists()) {
          const prof = snap.data() as UserProfile;
          setUserProfile(prof);
          if (
            prof.approved &&
            prof.status === 'approved' &&
            playedIntroUidRef.current !== firebaseUser.uid
          ) {
            playedIntroUidRef.current = firebaseUser.uid;
          }
        } else {
          setUserProfile(null);
        }
        setProfileLoaded(true);
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${firebaseUser.uid}`)
    );
    return () => unsub();
  }, [authReady, firebaseUser, isEmailVerified]);

  const isApprovedMember = Boolean(
    userProfile &&
      userProfile.approved === true &&
      userProfile.status === 'approved' &&
      !userProfile.disabled
  );
  const isAdmin = Boolean(isApprovedMember && userProfile?.role === 'Admin');

  // Record login history & active session once per verified approved session,
  // and listen in real time to this device's session doc (Facebook-style remote logout)
  useEffect(() => {
    if (!authReady || !firebaseUser || !isApprovedMember || !userProfile) return;
    const sessionId = getOrCreateLocalSessionId();
    const recordKey = `${firebaseUser.uid}:${sessionId}`;
    let cancelled = false;

    const method = firebaseUser.providerData.some((p) => p.providerId === 'google.com')
      ? 'Google Sign-In'
      : firebaseUser.providerData.some((p) => p.providerId === 'phone')
        ? 'Phone OTP'
        : isSyntheticMobileEmail(firebaseUser.email)
          ? 'Mobile / Password'
          : 'Email / Password';

    const ensureSession = async () => {
      if (recordedLoginSessionRef.current !== recordKey) {
        recordedLoginSessionRef.current = recordKey;
        void recordLoginHistory({
          uid: firebaseUser.uid,
          name: userProfile.name || userProfile.email || userProfile.mobile || 'User',
          email: userProfile.email || (isSyntheticMobileEmail(firebaseUser.email) ? '' : firebaseUser.email || ''),
          role: userProfile.role,
          method,
          branch: selectedBranch,
        });
      }
      await upsertActiveSession({
        sessionId,
        uid: firebaseUser.uid,
        name: userProfile.name || userProfile.email || userProfile.mobile || 'User',
        email: userProfile.email || (isSyntheticMobileEmail(firebaseUser.email) ? '' : firebaseUser.email || ''),
        role: userProfile.role,
        branch: selectedBranch,
      });
      if (!cancelled) {
        sessionConfirmedRef.current = recordKey;
      }
    };

    void ensureSession();

    const unsubSession = onSnapshot(
      doc(db, 'userSessions', sessionId),
      (snap) => {
        if (cancelled) return;
        if (snap.exists()) {
          const data = snap.data() as { active?: boolean } | undefined;
          if (data?.active === false) {
            void signOutRef.current(true, 'Aapka session Security Settings se remove kar diya gaya hai, isliye aap logout ho gaye hain.');
            return;
          }
          sessionConfirmedRef.current = recordKey;
        } else if (sessionConfirmedRef.current === recordKey) {
          void signOutRef.current(true, 'Aapka session Security Settings se remove kar diya gaya hai, isliye aap logout ho gaye hain.');
        }
      },
      () => {
        // Non-blocking: ignore transient offline errors on session watch
      }
    );

    if (userProfile.email && !isSyntheticMobileEmail(userProfile.email)) {
      void syncResetLookupRecord(
        firebaseUser.uid,
        userProfile.email.trim().toLowerCase(),
        true
      );
    }

    return () => {
      cancelled = true;
      unsubSession();
    };
  }, [authReady, firebaseUser, isApprovedMember, userProfile, selectedBranch]);

  // Lightweight single-doc listeners for Dashboard branchStats, company profile & app settings
  // (Never subscribes to full products, history, or vendors collections!)
  useEffect(() => {
    if (!authReady || !firebaseUser || !isApprovedMember) {
      setBranchStats(createEmptyBranchStats(selectedBranch));
      setCompany(DEFAULT_COMPANY_PROFILE);
      setAppSettings(DEFAULT_APP_SETTINGS);
      return;
    }

    const unsubStats = onSnapshot(
      doc(db, 'branchStats', selectedBranch),
      (snap) => {
        if (snap.exists()) {
          setBranchStats(
            normalizeStatsForToday(snap.data() as Partial<BranchStats>, selectedBranch)
          );
        } else if (!autoRebuiltBranchRef.current.has(selectedBranch)) {
          autoRebuiltBranchRef.current.add(selectedBranch);
          setStatsSyncing(true);
          void rebuildBranchStatsAndSyncLegacy({
            branch: selectedBranch,
            uid: firebaseUser.uid,
            isAdmin,
            backfillLegacyTokens: isAdmin,
          })
            .then((rebuilt) => {
              setBranchStats(rebuilt);
              bumpDataVersion();
            })
            .catch((err) => {
              console.warn('Initial branchStats sync failed:', err);
            })
            .finally(() => {
              setStatsSyncing(false);
            });
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `branchStats/${selectedBranch}`)
    );

    const unsubProfile = onSnapshot(
      doc(db, 'settings', 'companyProfile'),
      (snap) => {
        if (snap.exists()) {
          setCompany({ ...DEFAULT_COMPANY_PROFILE, ...(snap.data() as CompanyProfile) });
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, 'settings/companyProfile')
    );

    const unsubAppSettings = onSnapshot(
      doc(db, 'settings', 'appSettings'),
      (snap) => {
        if (snap.exists()) {
          setAppSettings(mergeAppSettings(snap.data() as Partial<AppSettings>));
        } else {
          setAppSettings(DEFAULT_APP_SETTINGS);
        }
      },
      () => {
        // Fallback to defaults if rules/doc aren't ready yet
        setAppSettings(DEFAULT_APP_SETTINGS);
      }
    );

    return () => {
      unsubStats();
      unsubProfile();
      unsubAppSettings();
    };
  }, [authReady, firebaseUser, isApprovedMember, isAdmin, selectedBranch, bumpDataVersion]);

  // Bounded Admin-only listener for pending approvals & backup user list
  useEffect(() => {
    if (!authReady || !firebaseUser || !isAdmin) {
      setUsers([]);
      return;
    }

    const unsubUsers = onSnapshot(
      query(collection(db, 'users'), limit(300)),
      (snap) => {
        const list = snap.docs
          .map((d) => {
            const data = d.data() as UserProfile;
            return { ...data, uid: data.uid || d.id };
          })
          .filter((u) => !u.replacedByUid);
        setUsers(list);
        // Keep SHA-256 reset_lookup registry synced for all existing users (once per user/state per session)
        list.forEach((u) => {
          if (!u.email || !u.email.includes('@')) return;
          const isActive = u.approved === true && u.status === 'approved' && !u.disabled;
          const syncKey = `${u.uid}:${u.email.toLowerCase()}:${isActive ? '1' : '0'}`;
          if (!resetLookupSyncedRef.current.has(syncKey)) {
            resetLookupSyncedRef.current.add(syncKey);
            void syncResetLookupRecord(u.uid, u.email, isActive);
          }
        });
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'users')
    );

    return () => {
      unsubUsers();
    };
  }, [authReady, firebaseUser, isAdmin]);

  // Bounded automatic daily snapshot sync (runs once per day for small/medium inventories;
  // skips full background scan when catalog exceeds 400 SKUs so large 10k-100k DBs never read unnecessarily on login)
  useEffect(() => {
    if (!authReady || !firebaseUser || !isAdmin || !isApprovedMember) return;
    if (branchStats.totalProducts <= 0 || branchStats.totalProducts > 400) return;

    const today = todayISO();
    if (
      typeof window !== 'undefined' &&
      window.localStorage.getItem('ae_auto_backup_date') === today
    ) {
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const [allProds, allHist, allVend] = await Promise.all([
            fetchAllCollectionChunked<Product>({ collectionName: 'products', chunkSize: 450 }),
            fetchAllCollectionChunked<StockHistoryEntry>({
              collectionName: 'history',
              chunkSize: 450,
            }),
            fetchAllCollectionChunked<Vendor>({ collectionName: 'vendors', chunkSize: 450 }),
          ]);
          if (cancelled) return;
          if (allProds.length === 0 && allHist.length === 0 && allVend.length === 0) return;

          const rec = await saveDailyAutoBackup({
            dateKey: today,
            products: allProds,
            history: allHist,
            vendors: allVend,
            company,
            users,
            adminMobile: company.adminMobile || userProfile?.mobile || '',
          });
          if (rec && typeof window !== 'undefined') {
            window.localStorage.setItem('ae_last_auto_backup_at', rec.createdAt);
            window.localStorage.setItem('ae_auto_backup_date', today);
          }
        } catch {
          // Non-blocking daily recovery backup
        }
      })();
    }, 3500);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    authReady,
    firebaseUser,
    isAdmin,
    isApprovedMember,
    branchStats.totalProducts,
    company,
    users,
    userProfile?.mobile,
  ]);

  const pendingApprovalUsers = users.filter((u) => !u.approved && u.status !== 'rejected');

  // Navigation helpers
  const showPage = useCallback(
    (name: PageId, fromBack = false) => {
      if ((name === 'settings' || name === 'quotation' || name === 'approvals') && !isAdmin) {
        notify('Administrator access required');
        return;
      }
      if (!fromBack && activePage !== name) {
        setPageTrail((prev) => [...prev, activePage]);
      }
      setActivePage(name);
      setSidebarOpen(false);
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [activePage, isAdmin, notify]
  );

  const handleOpenDashboardMetric = useCallback(
    (
      metric: DashboardMetricPage,
      range?: { customFrom?: string; customTo?: string }
    ) => {
      if (metric === 'total') {
        setStockFilterCat('');
        setStockQuickMode('all');
        showPage('stock');
      } else if (metric === 'available') {
        setStockFilterCat('');
        setStockQuickMode('available');
        showPage('stock');
      } else if (metric === 'low') {
        setStockFilterCat('');
        setStockQuickMode('low');
        showPage('stock');
      } else if (metric === 'todaySales') {
        setHistoryQuickFilter({ type: 'OUT', category: '', dateScope: 'today', payment: '' });
        showPage('history');
      } else if (metric === 'todayPurchase') {
        setHistoryQuickFilter({ type: 'IN', category: '', dateScope: 'today', payment: '' });
        showPage('history');
      } else if (metric === 'monthlySales') {
        setHistoryQuickFilter({ type: 'OUT', category: '', dateScope: 'month', payment: '' });
        showPage('history');
      } else if (metric === 'monthlyPurchase') {
        setHistoryQuickFilter({ type: 'IN', category: '', dateScope: 'month', payment: '' });
        showPage('history');
      } else if (metric === 'customSales') {
        setHistoryQuickFilter({
          type: 'OUT',
          category: '',
          dateScope: 'custom',
          customFrom: range?.customFrom,
          customTo: range?.customTo,
          payment: '',
        });
        showPage('history');
      } else if (metric === 'customPurchase') {
        setHistoryQuickFilter({
          type: 'IN',
          category: '',
          dateScope: 'custom',
          customFrom: range?.customFrom,
          customTo: range?.customTo,
          payment: '',
        });
        showPage('history');
      } else if (metric === 'pendingPayments') {
        setHistoryQuickFilter({ type: '', category: '', dateScope: '', payment: 'pending' });
        showPage('history');
      }
    },
    [showPage]
  );

  const goBackPage = () => {
    if (pageTrail.length > 0) {
      const prevPage = pageTrail[pageTrail.length - 1];
      setPageTrail((prev) => prev.slice(0, -1));
      showPage(prevPage, true);
    } else {
      showPage('dashboard', true);
    }
  };

  // Auth Actions
  const handleGoogleSignIn = async () => {
    setAuthBusy(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      console.error(err);
      notify('Google sign-in could not complete. Please allow pop-ups and try again.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handlePasswordSignIn = async (identifier: string, password: string) => {
    setAuthBusy(true);
    const trimmed = identifier.trim();
    const isEmailLogin = trimmed.includes('@');
    try {
      const resolvedEmail = await resolveEmailFromIdentifier(trimmed);
      const cred = await signInWithEmailAndPassword(auth, resolvedEmail, password);
      try {
        await cred.user.getIdToken(true);
      } catch {
        // Best effort token refresh
      }
      const accountVerified = isUserAccountVerified(cred.user);
      setIsEmailVerified(accountVerified);
      if (!isEmailLogin && accountVerified) {
        await syncPhoneLookupRecord(
          cred.user.uid,
          cred.user.email || resolvedEmail,
          trimmed
        );
      }
      if (!accountVerified) {
        notify('Please verify your email address before continuing.');
      }
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (
        !isEmailLogin &&
        (code === 'auth/invalid-credential' ||
          code === 'auth/wrong-password' ||
          code === 'auth/user-not-found')
      ) {
        throw new Error(
          'Incorrect password for this mobile number. Please check your password or use Forgot Password.'
        );
      }
      throw new Error(formatFirebaseAuthError(err));
    } finally {
      setAuthBusy(false);
    }
  };

  const handlePasswordSignUp = async (
    name: string,
    mobile: string,
    email: string,
    password: string
  ) => {
    setAuthBusy(true);
    try {
      const cleanPhone = normalizePhoneNumber(mobile);
      if (!BLUEPRINT_LIMITS.MOBILE_REGEX.test(cleanPhone)) {
        throw new Error('Please enter a valid 10-digit mobile number.');
      }

      const existingLookup = await getDoc(doc(db, 'phone_lookup', cleanPhone));
      if (existingLookup.exists()) {
        throw new Error(
          'This mobile number is already registered. Please sign in using your mobile number or email.'
        );
      }

      const cleanEmail = email.trim();
      const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
      const cleanName = clampStr(name, BLUEPRINT_LIMITS.NAME_MAX);
      await updateProfile(cred.user, {
        displayName: cleanName,
      });

      await setDoc(doc(db, 'phone_lookup', cleanPhone), {
        email: clampStr(cred.user.email || cleanEmail, BLUEPRINT_LIMITS.EMAIL_MAX).toLowerCase(),
        uid: cred.user.uid,
      });

      if (typeof window !== 'undefined') {
        window.sessionStorage.setItem(
          `ae_pending_signup_${cred.user.uid}`,
          JSON.stringify({ name: cleanName, mobile: cleanPhone })
        );
      }
      await sendEmailVerification(cred.user);
      setIsEmailVerified(Boolean(cred.user.emailVerified));
      const isPrimarySignup = cleanEmail.toLowerCase() === PRIMARY_ADMIN_EMAIL.toLowerCase();
      notify(
        isPrimarySignup
          ? 'Admin account created! Email par aaya verification link verify karte hi direct Admin login ho jayega.'
          : 'Account created! Verification link aapke email par bhej diya gaya hai.'
      );
    } catch (err) {
      throw new Error(formatFirebaseAuthError(err));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSendSignupOtp = async (
    name: string,
    mobile: string,
    email: string,
    password: string,
    recaptchaContainerId: string
  ) => {
    setAuthBusy(true);
    try {
      const cleanName = clampStr(name, BLUEPRINT_LIMITS.NAME_MAX);
      const cleanPhone = normalizePhoneNumber(mobile);
      const cleanEmail = email.trim();
      if (!cleanName) {
        throw new Error('Full name enter karein.');
      }
      if (!BLUEPRINT_LIMITS.MOBILE_REGEX.test(cleanPhone)) {
        throw new Error('Valid 10-digit mobile number enter karein.');
      }
      if (!cleanEmail || !cleanEmail.includes('@')) {
        throw new Error('Valid email address enter karein.');
      }
      if (password.length < 6) {
        throw new Error('Password kam se kam 6 characters ka hona chahiye.');
      }

      const existingLookup = await getDoc(doc(db, 'phone_lookup', cleanPhone));
      if (existingLookup.exists()) {
        throw new Error(
          'This mobile number is already registered. Please sign in using your mobile number or email.'
        );
      }

      if (recaptchaVerifierRef.current) {
        try {
          recaptchaVerifierRef.current.clear();
        } catch {
          // Ignore stale verifier cleanup errors
        }
        recaptchaVerifierRef.current = null;
      }

      const verifier = new RecaptchaVerifier(auth, recaptchaContainerId, {
        size: 'invisible',
      });
      recaptchaVerifierRef.current = verifier;

      const confirmation = await signInWithPhoneNumber(auth, `+91${cleanPhone}`, verifier);
      smsConfirmationRef.current = confirmation;
      pendingSmsSignupRef.current = {
        name: cleanName,
        mobile: cleanPhone,
        email: cleanEmail,
        password,
      };
      notify(`6-digit SMS OTP +91 ${cleanPhone} par bhej diya gaya hai.`);
    } catch (err) {
      if (recaptchaVerifierRef.current) {
        try {
          recaptchaVerifierRef.current.clear();
        } catch {
          // Ignore cleanup errors
        }
        recaptchaVerifierRef.current = null;
      }
      throw new Error(formatFirebaseAuthError(err));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleConfirmSignupOtp = async (otp: string) => {
    const cleanOtp = otp.replace(/\D/g, '');
    if (cleanOtp.length !== 6) {
      throw new Error('SMS me aaya 6-digit OTP code enter karein.');
    }
    const confirmation = smsConfirmationRef.current;
    const pending = pendingSmsSignupRef.current;
    if (!confirmation || !pending) {
      throw new Error('OTP session expire ho gaya hai. Dubara Send SMS OTP karein.');
    }

    setAuthBusy(true);
    smsLinkingRef.current = true;
    try {
      const cred = await confirmation.confirm(cleanOtp);
      try {
        const emailCred = EmailAuthProvider.credential(pending.email, pending.password);
        await linkWithCredential(cred.user, emailCred);
      } catch (linkErr) {
        const linkCode =
          typeof linkErr === 'object' && linkErr !== null && 'code' in linkErr
            ? String((linkErr as { code?: unknown }).code || '')
            : '';
        if (
          linkCode === 'auth/email-already-in-use' ||
          linkCode === 'auth/credential-already-in-use'
        ) {
          await cred.user.delete().catch(() => {});
          await signOut(auth).catch(() => {});
          throw new Error(
            'Yeh email address pehle se kisi account me registered hai. Please login karein ya doosra email use karein.'
          );
        }
        throw linkErr;
      }

      await updateProfile(cred.user, {
        displayName: pending.name,
      });
      await reload(cred.user);
      try {
        await cred.user.getIdToken(true);
      } catch {
        // Best effort token refresh
      }

      await setDoc(doc(db, 'phone_lookup', pending.mobile), {
        email: clampStr(cred.user.email || pending.email, BLUEPRINT_LIMITS.EMAIL_MAX).toLowerCase(),
        uid: cred.user.uid,
      });

      if (typeof window !== 'undefined') {
        window.sessionStorage.setItem(
          `ae_pending_signup_${cred.user.uid}`,
          JSON.stringify({ name: pending.name, mobile: pending.mobile })
        );
      }

      smsConfirmationRef.current = null;
      pendingSmsSignupRef.current = null;
      if (recaptchaVerifierRef.current) {
        try {
          recaptchaVerifierRef.current.clear();
        } catch {
          // Ignore
        }
        recaptchaVerifierRef.current = null;
      }

      smsLinkingRef.current = false;
      setFirebaseUser(cred.user);
      setIsEmailVerified(true);
      setProfileLoaded(false);
      await syncVerifiedUserRecord(cred.user);
      notify('Mobile number SMS OTP se verify ho gaya aur account create ho gaya!');
    } catch (err) {
      throw new Error(formatFirebaseAuthError(err));
    } finally {
      smsLinkingRef.current = false;
      setAuthBusy(false);
    }
  };

  const handleCancelSignupOtp = () => {
    smsConfirmationRef.current = null;
    pendingSmsSignupRef.current = null;
    if (recaptchaVerifierRef.current) {
      try {
        recaptchaVerifierRef.current.clear();
      } catch {
        // Ignore
      }
      recaptchaVerifierRef.current = null;
    }
  };

  const handleResetPassword = async (identifier: string): Promise<string> => {
    setAuthBusy(true);
    try {
      const trimmed = identifier.trim();
      const resolvedEmail = (await resolveEmailFromIdentifier(trimmed)).trim().toLowerCase();

      if (isSyntheticMobileEmail(resolvedEmail)) {
        throw new Error(
          'This mobile number account does not have an email address. Please ask your Admin to set a new password from Settings → User Management.'
        );
      }

      // Strictly block password reset emails for unknown, unapproved, or deactivated accounts
      const registeredActive = await isEmailRegisteredForReset(resolvedEmail);
      if (!registeredActive) {
        throw new Error(
          trimmed.includes('@')
            ? 'This email is not registered or active in Ajeet Electronics SM portal. Please contact Admin.'
            : 'This mobile number is not registered with an active account. Please contact Admin.'
        );
      }

      await sendPasswordResetEmail(auth, resolvedEmail);
      notify(
        trimmed.includes('@')
          ? `Password reset email sent to ${resolvedEmail}`
          : `Reset link sent to ${maskEmailAddress(resolvedEmail)}`
      );
      return resolvedEmail;
    } catch (err) {
      throw new Error(formatFirebaseAuthError(err));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleResendVerification = async () => {
    if (!auth.currentUser) return;
    try {
      await sendEmailVerification(auth.currentUser);
      notify('Verification email dobara bhej diya gaya hai. Inbox aur Spam check karein.');
    } catch (err) {
      notify(formatFirebaseAuthError(err));
    }
  };

  const handleReloadVerification = async () => {
    if (!auth.currentUser) return;
    try {
      await reload(auth.currentUser);
      try {
        await auth.currentUser.getIdToken(true);
      } catch {
        // Best effort token refresh
      }
      const verified = Boolean(auth.currentUser.emailVerified);
      if (!verified) {
        notify('Email abhi verify nahi hui hai. Mail ke link par click karne ke baad try karein.');
        return;
      }
      setProfileLoaded(false);
      await syncVerifiedUserRecord(auth.currentUser);
      setFirebaseUser(auth.currentUser);
      setIsEmailVerified(true);
      setProviderVersion((v) => v + 1);
      notify('Email verified successfully!');
    } catch (err) {
      notify(formatFirebaseAuthError(err));
    }
  };

  const handleSetOrUpdatePassword = async (currentPassword: string, newPassword: string) => {
    const user = auth.currentUser;
    if (!user || !user.email) return;
    const hasPw = user.providerData.some((p) => p.providerId === 'password');
    try {
      if (hasPw) {
        const cred = EmailAuthProvider.credential(user.email, currentPassword);
        await reauthenticateWithCredential(user, cred);
        await updatePassword(user, newPassword);
        notify('Password updated successfully');
      } else {
        const cred = EmailAuthProvider.credential(user.email, newPassword);
        await linkWithCredential(user, cred);
        await reload(user);
        setProviderVersion((v) => v + 1);
        notify('Password login enabled! Ab aap Email + Password se bhi login kar sakte hain.');
      }
    } catch (err) {
      notify(formatFirebaseAuthError(err));
    }
  };

  const handleSendOwnPasswordReset = async () => {
    if (!auth.currentUser?.email) return;
    try {
      await sendPasswordResetEmail(auth, auth.currentUser.email);
      notify(`Password reset email sent to ${auth.currentUser.email}`);
    } catch (err) {
      notify(formatFirebaseAuthError(err));
    }
  };

  const handleSignOut = async (skipSessionDelete = false, reasonMessage?: string) => {
    const sid = getOrCreateLocalSessionId();
    sessionConfirmedRef.current = null;
    try {
      window.localStorage.removeItem('ae_must_relogin');
      window.sessionStorage.removeItem('ae_session_id');
    } catch {
      // Ignore storage errors
    }
    authHistoryGuardedRef.current = false;
    if (!skipSessionDelete) {
      await removeActiveSession(sid);
    }
    recordedLoginSessionRef.current = null;
    await signOut(auth);
    setIsEmailVerified(false);
    setActivePage('dashboard');
    setPageTrail([]);
    setBranchSwitchConfirmOpen(false);
    setBranchMenuOpen(false);
    setIdleCountdownSec(null);
    setSplashVisible(false);
    if (reasonMessage) {
      notify(reasonMessage);
    }
  };

  const signOutRef = useRef(handleSignOut);
  signOutRef.current = handleSignOut;

  // Enforce fresh login if user closed/cut the tab or navigated away earlier without logging out
  useEffect(() => {
    if (reloginCheckDoneRef.current) return;
    reloginCheckDoneRef.current = true;
    try {
      if (window.localStorage.getItem('ae_must_relogin') === '1') {
        window.localStorage.removeItem('ae_must_relogin');
        void signOut(auth);
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  // Auto-logout: 1 min idle -> blur portal + 1 min countdown (cancels on any activity)
  // Also logs out on tab close/cut (pagehide) and browser Back button (popstate)
  useEffect(() => {
    const isLoggedIn = Boolean(firebaseUser && isApprovedMember);
    if (!isLoggedIn) {
      authHistoryGuardedRef.current = false;
      setIdleCountdownSec(null);
      return;
    }

    const IDLE_BEFORE_COUNTDOWN_MS = 60 * 1000; // 1 minute idle before warning
    const COUNTDOWN_SECONDS = 60; // 1 minute countdown with blur overlay
    let idleTimer: number | null = null;
    let countdownInterval: number | null = null;
    let countdownActive = false;
    let remainingSec = COUNTDOWN_SECONDS;
    let lastReset = 0;

    const clearCountdown = () => {
      if (countdownInterval !== null) {
        window.clearInterval(countdownInterval);
        countdownInterval = null;
      }
      countdownActive = false;
      remainingSec = COUNTDOWN_SECONDS;
      setIdleCountdownSec(null);
    };

    const startCountdown = () => {
      if (countdownActive) return;
      countdownActive = true;
      remainingSec = COUNTDOWN_SECONDS;
      setIdleCountdownSec(remainingSec);
      countdownInterval = window.setInterval(() => {
        remainingSec -= 1;
        if (remainingSec <= 0) {
          clearCountdown();
          notify('Logged out automatically due to inactivity.');
          void signOutRef.current();
          return;
        }
        setIdleCountdownSec(remainingSec);
      }, 1000);
    };

    const resetIdleTimer = () => {
      const now = Date.now();
      // If countdown is already visible, ANY activity cancels it immediately!
      if (countdownActive) {
        clearCountdown();
        lastReset = now;
        if (idleTimer !== null) window.clearTimeout(idleTimer);
        idleTimer = window.setTimeout(startCountdown, IDLE_BEFORE_COUNTDOWN_MS);
        return;
      }
      if (now - lastReset < 500) return;
      lastReset = now;
      if (idleTimer !== null) window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(startCountdown, IDLE_BEFORE_COUNTDOWN_MS);
    };

    const activityEvents: (keyof WindowEventMap)[] = [
      'mousemove',
      'mousedown',
      'keydown',
      'touchstart',
      'scroll',
      'click',
    ];
    activityEvents.forEach((evt) =>
      window.addEventListener(evt, resetIdleTimer, { passive: true })
    );
    resetIdleTimer();

    // Mark session as requiring re-login on page hide (tab close / cut / navigate away), except manual Refresh
    const handlePageHide = () => {
      try {
        if (window.sessionStorage.getItem('ae_manual_reload') === '1') {
          window.sessionStorage.removeItem('ae_manual_reload');
          return;
        }
        window.localStorage.setItem('ae_must_relogin', '1');
      } catch {
        // Ignore storage errors
      }
    };
    window.addEventListener('pagehide', handlePageHide);

    // Push a history guard so pressing browser/phone Back logs out instead of leaving session active
    if (!authHistoryGuardedRef.current) {
      try {
        window.history.pushState({ aeAuthGuard: true }, '', window.location.href);
        authHistoryGuardedRef.current = true;
      } catch {
        // Ignore history API issues
      }
    }

    const handlePopState = (ev: PopStateEvent) => {
      if (!ev.state?.aeAuthGuard) {
        notify('Logged out automatically. Please log in again.');
        void signOutRef.current();
      }
    };
    window.addEventListener('popstate', handlePopState);

    return () => {
      if (idleTimer !== null) window.clearTimeout(idleTimer);
      clearCountdown();
      activityEvents.forEach((evt) => window.removeEventListener(evt, resetIdleTimer));
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('popstate', handlePopState);
    };
  }, [firebaseUser, isApprovedMember, notify]);

  const handleSubmitStaffRequest = async (name: string, mobile: string) => {
    if (!firebaseUser || !firebaseUser.email) return;
    try {
      await createStaffRequestForUser(firebaseUser, name, mobile);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${firebaseUser.uid}`);
    }
  };

  // Single-read Dashboard refresh + explicit legacy stats/index rebuild
  const handleRefreshDashboard = async () => {
    try {
      const snap = await getDocFromServer(doc(db, 'branchStats', selectedBranch));
      if (snap.exists()) {
        setBranchStats(normalizeStatsForToday(snap.data() as Partial<BranchStats>, selectedBranch));
      }
      bumpDataVersion();
      notify('Dashboard refreshed successfully');
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `branchStats/${selectedBranch}`);
    }
  };

  const handleSyncLegacyData = async () => {
    if (!firebaseUser || !isApprovedMember) return;
    setStatsSyncing(true);
    try {
      const gStats = await rebuildBranchStatsAndSyncLegacy({
        branch: 'gursahaiganj',
        uid: firebaseUser.uid,
        isAdmin,
        backfillLegacyTokens: isAdmin,
        onProgress: (msg) => setToastMsg(msg),
      });
      const kStats = await rebuildBranchStatsAndSyncLegacy({
        branch: 'kanpur',
        uid: firebaseUser.uid,
        isAdmin,
        backfillLegacyTokens: false, // products/history/vendors already backfilled during pass 1
      });
      setBranchStats(selectedBranch === 'kanpur' ? kStats : gStats);
      bumpDataVersion();
      notify('Search index & dashboard stats synchronized for both branches');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `branchStats/${selectedBranch}`);
    } finally {
      setStatsSyncing(false);
    }
  };

  const sanitizeExistingProductForSave = (
    cur: Partial<Product>,
    fallback: {
      branch: BranchId;
      category?: ProductCategory;
      brand?: string;
      model?: string;
      spec?: string;
    },
    nextQty: number,
    nextSerials: string[],
    currentUid: string
  ) => {
    const safeCategory: ProductCategory =
      cur.category && CATEGORIES.includes(cur.category)
        ? cur.category
        : fallback.category && CATEGORIES.includes(fallback.category)
          ? fallback.category
          : 'Other Item';
    const safeBrand =
      clampStr(cur.brand || fallback.brand || 'Generic', BLUEPRINT_LIMITS.BRAND_MAX) || 'Generic';
    const safeModel = clampStr(
      cur.model !== undefined && cur.model !== null ? String(cur.model) : fallback.model || '',
      BLUEPRINT_LIMITS.MODEL_MAX
    );
    const safeSpec = clampStr(
      cur.spec !== undefined && cur.spec !== null ? String(cur.spec) : fallback.spec || '',
      BLUEPRINT_LIMITS.SPEC_MAX
    );
    const safeBranch = normalizeBranch(cur.branch || fallback.branch);
    const safeKey = clampStr(
      typeof cur.productKey === 'string' && cur.productKey.trim().length >= 3
        ? cur.productKey.trim()
        : buildProductKey({
            category: safeCategory,
            brand: safeBrand,
            model: safeModel,
            spec: safeSpec,
            branch: safeBranch,
          }),
      BLUEPRINT_LIMITS.PRODUCT_KEY_MAX
    );
    // Validate existing createdBy on the raw string (rules do not trim spaces)
    const hasValidExistingCreatedBy =
      typeof cur.createdBy === 'string' &&
      cur.createdBy.length >= 1 &&
      cur.createdBy.length <= BLUEPRINT_LIMITS.ID_MAX &&
      BLUEPRINT_LIMITS.ID_REGEX.test(cur.createdBy);
    const safeCreatedBy = hasValidExistingCreatedBy ? cur.createdBy! : currentUid;

    // Require an actual Firestore Timestamp instance (`toDate` method), not a plain map
    const hasValidExistingCreatedAt =
      typeof cur.createdAt === 'object' &&
      cur.createdAt !== null &&
      'toDate' in cur.createdAt &&
      typeof (cur.createdAt as { toDate?: unknown }).toDate === 'function';

    const allowedKeys = new Set([
      'productKey',
      'category',
      'brand',
      'model',
      'spec',
      'qty',
      'serials',
      'branch',
      'searchTokens',
      'createdBy',
      'createdAt',
      'updatedAt',
    ]);
    const hasStrayKeys = Object.keys(cur).some((k) => !allowedKeys.has(k));
    const hasValidExistingBranch = cur.branch === 'gursahaiganj' || cur.branch === 'kanpur';
    const hasValidExistingKey =
      typeof cur.productKey === 'string' &&
      cur.productKey.length >= 3 &&
      cur.productKey.length <= BLUEPRINT_LIMITS.PRODUCT_KEY_MAX;
    const hasValidExistingCat =
      typeof cur.category === 'string' && (CATEGORIES as string[]).includes(cur.category);
    const hasValidExistingBrand =
      typeof cur.brand === 'string' &&
      cur.brand.length >= 1 &&
      cur.brand.length <= BLUEPRINT_LIMITS.BRAND_MAX;
    const hasValidExistingModel =
      cur.model === undefined ||
      (typeof cur.model === 'string' && cur.model.length <= BLUEPRINT_LIMITS.MODEL_MAX);
    const hasValidExistingSpec =
      cur.spec === undefined ||
      (typeof cur.spec === 'string' && cur.spec.length <= BLUEPRINT_LIMITS.SPEC_MAX);
    const hasValidExistingSerials =
      Array.isArray(cur.serials) && cur.serials.length <= BLUEPRINT_LIMITS.SERIALS_MAX_COUNT;

    const needsLegacyRepair =
      !hasValidExistingCreatedBy ||
      !hasValidExistingCreatedAt ||
      !hasValidExistingBranch ||
      !hasValidExistingKey ||
      !hasValidExistingCat ||
      !hasValidExistingBrand ||
      !hasValidExistingModel ||
      !hasValidExistingSpec ||
      !hasValidExistingSerials ||
      hasStrayKeys;

    const nextTokens = buildProductSearchTokens({
      category: safeCategory,
      brand: safeBrand,
      model: safeModel,
      spec: safeSpec,
      serials: nextSerials,
    });

    return {
      canonical: {
        productKey: safeKey,
        category: safeCategory,
        brand: safeBrand,
        model: safeModel,
        spec: safeSpec,
        qty: nextQty,
        serials: nextSerials,
        branch: safeBranch,
        searchTokens: nextTokens,
        createdBy: safeCreatedBy,
        createdAt: hasValidExistingCreatedAt ? cur.createdAt : serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      needsLegacyRepair,
      hasValidExistingCreatedBy,
      hasValidExistingCreatedAt,
    };
  };

  // Inventory Operations (On-demand indexed lookups + atomic branchStats updates)
  const executeSaveInward = async (payload: InwardPayload): Promise<boolean> => {
    if (!firebaseUser || !userProfile) {
      throw new Error('Please sign in again before saving stock inward.');
    }
    const targetBranch = normalizeBranch(payload.branch);
    const cleanCategory: ProductCategory = CATEGORIES.includes(payload.category)
      ? payload.category
      : 'Other Item';
    const cleanBrand = clampStr(payload.brand || 'Generic', BLUEPRINT_LIMITS.BRAND_MAX) || 'Generic';
    const cleanModel = clampStr(payload.model || '', BLUEPRINT_LIMITS.MODEL_MAX);
    const cleanSpec = clampStr(payload.spec || '', BLUEPRINT_LIMITS.SPEC_MAX);
    const cleanVendor = clampStr(payload.vendor, BLUEPRINT_LIMITS.PARTY_MAX);
    if (!cleanVendor) {
      throw new Error('Vendor / Supplier name is required');
    }
    const cleanDate = BLUEPRINT_LIMITS.DATE_REGEX.test(payload.date || '')
      ? payload.date
      : todayISO();
    const cleanSerials = Array.from(
      new Set(
        (Array.isArray(payload.serials) ? payload.serials : [])
          .map((s) => clampStr(s, BLUEPRINT_LIMITS.SERIAL_ITEM_MAX))
          .filter(Boolean)
      )
    ).slice(0, BLUEPRINT_LIMITS.SERIALS_MAX_COUNT);

    const key = buildProductKey({
      category: cleanCategory,
      brand: cleanBrand,
      model: cleanModel,
      spec: cleanSpec,
      branch: targetBranch,
    });
    const lockKey = `IN:${targetBranch}:${key}:${payload.qty}:${cleanVendor.toLowerCase()}:${cleanDate}:${(payload.invoice || '').trim().toLowerCase()}`;
    if (txInFlightRef.current.has(lockKey)) {
      notify('Save already in progress...');
      return false;
    }
    txInFlightRef.current.add(lockKey);

    let stepPath = 'products:findByBrandAndSpec';
    try {
      let existing: Product | null = null;
      if (payload.targetProductId) {
        const direct = await getProductById(payload.targetProductId);
        if (direct && normalizeBranch(direct.branch) === targetBranch) {
          existing = direct;
        }
      }
      if (!existing) {
        existing = await findProductForInwardAggregation({
          branch: targetBranch,
          category: cleanCategory,
          brand: cleanBrand,
          model: cleanModel,
          spec: cleanSpec,
        });
      }
      stepPath = 'vendors:findByName';
      const existingVendor = await findVendorByExactName(targetBranch, cleanVendor);

      const prodId = existing ? existing.id : makeSafeDocId('prod');
      if (
        !prodId ||
        prodId.length > BLUEPRINT_LIMITS.ID_MAX ||
        !BLUEPRINT_LIMITS.ID_REGEX.test(prodId)
      ) {
        throw new Error(
          `Product document ID "${prodId}" contains unsupported characters. Please contact Admin to re-sync this SKU.`
        );
      }

      const prodRef = doc(db, 'products', prodId);
      const histRef = doc(db, 'history', makeSafeDocId('hist'));
      const statsRef = doc(db, 'branchStats', targetBranch);
      const needVendor = !existingVendor;
      const vndRef = needVendor ? doc(db, 'vendors', makeSafeDocId('vnd')) : null;

      if (auth.currentUser) {
        try {
          await auth.currentUser.getIdToken(true);
        } catch {
          // Non-blocking token refresh
        }
      }

      await runTransaction(db, async (tx) => {
        // All Firestore reads MUST happen before writes
        stepPath = existing
          ? `read:products/${prodId},branchStats/${targetBranch}`
          : `read:branchStats/${targetBranch}`;
        const [prodSnap, statsSnap] = await Promise.all([
          existing ? tx.get(prodRef) : Promise.resolve(null),
          tx.get(statsRef),
        ]);

        let prevQty: number | null = null;
        let nextQty = Math.min(BLUEPRINT_LIMITS.QTY_MAX, Math.max(1, Math.floor(Number(payload.qty) || 0)));
        let resolvedCategory: ProductCategory = cleanCategory;

        stepPath = [
          `products/${prodId}`,
          `history/${histRef.id}`,
          ...(vndRef ? [`vendors/${vndRef.id}`] : []),
          `branchStats/${targetBranch}`,
        ].join(', ');

        if (prodSnap && prodSnap.exists()) {
          const cur = prodSnap.data() as Partial<Product>;
          prevQty = Math.max(0, Number(cur.qty) || 0);
          nextQty = prevQty + payload.qty;
          if (nextQty > BLUEPRINT_LIMITS.QTY_MAX) {
            throw new Error(`Total stock quantity cannot exceed ${BLUEPRINT_LIMITS.QTY_MAX}`);
          }
          const existingSerials = Array.isArray(cur.serials)
            ? cur.serials
                .map((s) => clampStr(String(s || ''), BLUEPRINT_LIMITS.SERIAL_ITEM_MAX))
                .filter(Boolean)
            : [];
          const nextSerials =
            cleanSerials.length > 0
              ? Array.from(new Set([...existingSerials, ...cleanSerials])).slice(
                  0,
                  BLUEPRINT_LIMITS.SERIALS_MAX_COUNT
                )
              : existingSerials.slice(0, BLUEPRINT_LIMITS.SERIALS_MAX_COUNT);

          const {
            canonical,
          } = sanitizeExistingProductForSave(
            cur,
            {
              branch: targetBranch,
              category: cleanCategory,
              brand: cleanBrand,
              model: cleanModel,
              spec: cleanSpec,
            },
            nextQty,
            nextSerials,
            firebaseUser.uid
          );
          resolvedCategory = canonical.category;

          tx.set(prodRef, canonical);
        } else {
          const nextTokens = buildProductSearchTokens({
            category: cleanCategory,
            brand: cleanBrand,
            model: cleanModel,
            spec: cleanSpec,
            serials: cleanSerials,
          });
          tx.set(prodRef, {
            productKey: key,
            category: cleanCategory,
            brand: cleanBrand,
            model: cleanModel,
            spec: cleanSpec,
            qty: nextQty,
            serials: cleanSerials,
            searchTokens: nextTokens,
            branch: targetBranch,
            createdBy: firebaseUser.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        const baseDetails = payload.isBulk
          ? `Bulk inward${payload.invoice ? ` | Ref: ${payload.invoice}` : ''}${
              payload.remarks ? ` | ${payload.remarks}` : ''
            }`
          : `${payload.replacement ? 'Replacement received' : 'Purchase'}${
              payload.invoice ? ` | Invoice: ${payload.invoice}` : ''
            }`;
        const fullDetails = clampStr(
          `${baseDetails}${cleanSerials.length ? ` | SN: ${cleanSerials.join(', ')}` : ''}`,
          BLUEPRINT_LIMITS.DETAILS_MAX
        );
        const productLabel =
          clampStr(
            buildProductLabel({
              category: resolvedCategory,
              brand: cleanBrand,
              model: cleanModel,
              spec: cleanSpec,
            }),
            BLUEPRINT_LIMITS.PRODUCT_LABEL_MAX
          ) || cleanBrand;
        const histTokens = buildHistorySearchTokens({
          type: 'IN',
          category: resolvedCategory,
          product: productLabel,
          brand: cleanBrand,
          party: cleanVendor,
          date: cleanDate,
          details: fullDetails,
          paymentStatus: payload.paymentStatus,
        });

        const safeAmount =
          typeof payload.amount === 'number' && Number.isFinite(payload.amount) && payload.amount > 0
            ? Math.min(BLUEPRINT_LIMITS.AMOUNT_MAX, Math.round(payload.amount * 100) / 100)
            : undefined;
        const safePaymentStatus: PaymentStatus | undefined =
          payload.paymentStatus === 'Paid' ||
          payload.paymentStatus === 'Pending' ||
          payload.paymentStatus === 'Partial'
            ? payload.paymentStatus
            : undefined;

        tx.set(histRef, {
          type: 'IN',
          category: resolvedCategory,
          productId: prodId,
          product: productLabel,
          brand: cleanBrand,
          qty: payload.qty,
          party: cleanVendor,
          date: cleanDate,
          details: fullDetails,
          user:
            clampStr(
              userProfile.name || userProfile.email || firebaseUser.email || 'User',
              BLUEPRINT_LIMITS.USER_LABEL_MAX
            ) || 'User',
          userUid: firebaseUser.uid,
          userMobile: clampStr(userProfile.mobile || '', BLUEPRINT_LIMITS.MOBILE_MAX),
          status: 'Verified',
          branch: targetBranch,
          searchTokens: histTokens,
          ...(safeAmount !== undefined ? { amount: safeAmount } : {}),
          ...(safePaymentStatus ? { paymentStatus: safePaymentStatus } : {}),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        if (vndRef) {
          const cleanVendorName = clampStr(cleanVendor, BLUEPRINT_LIMITS.VENDOR_NAME_MAX);
          tx.set(vndRef, {
            name: cleanVendorName,
            phone: '',
            type: 'Supplier',
            branch: targetBranch,
            searchTokens: buildVendorSearchTokens({
              name: cleanVendorName,
              phone: '',
              type: 'Supplier',
            }),
            createdBy: firebaseUser.uid,
            createdAt: serverTimestamp(),
          });
        }

        const baseStats = normalizeStatsForToday(
          statsSnap.exists() ? (statsSnap.data() as Partial<BranchStats>) : undefined,
          targetBranch
        );
        let nextStats = applyProductDeltaToStats(baseStats, {
          category: resolvedCategory,
          prevQty,
          nextQty,
        });
        nextStats = applyHistoryDeltaToStats(nextStats, {
          type: 'IN',
          category: resolvedCategory,
          qty: payload.qty,
          amount: safeAmount,
          paymentStatus: safePaymentStatus,
          date: cleanDate,
          sign: 1,
        });
        tx.set(statsRef, toFirestoreBranchStatsPayload(nextStats, firebaseUser.uid));
      });

      recentTxSignatureRef.current.set(
        `IN:${targetBranch}:${key}:${payload.qty}:${cleanVendor.toLowerCase()}:${cleanDate}`,
        Date.now()
      );
      bumpDataVersion();
      if (userProfile && appSettings.inventory.trackStockMovements) {
        void logActivity({
          actor: {
            uid: firebaseUser.uid,
            name: userProfile.name || userProfile.email,
            email: userProfile.email,
            role: userProfile.role,
          },
          action: existing ? 'Stock Inward' : 'Product Added',
          productName: buildProductLabel({
            category: payload.category,
            brand: payload.brand,
            model: payload.model,
            spec: payload.spec,
          }),
          previousValue: existing ? `Qty: ${existing.qty}` : 'New SKU',
          updatedValue: `+${payload.qty} inward (${cleanVendor})`,
          branch: targetBranch,
        });
      }
      if (!payload.isBulk) {
        notify(`Product added to ${getBranchLabel(targetBranch)}`);
      }
      return true;
    } catch (err) {
      if (
        err instanceof Error &&
        (err.message.includes('cannot exceed') || err.message.includes('unsupported characters'))
      ) {
        throw err;
      }
      handleFirestoreError(err, OperationType.WRITE, stepPath);
    } finally {
      txInFlightRef.current.delete(lockKey);
    }
  };

  const handleSaveInward = async (payload: InwardPayload): Promise<boolean> => {
    if (payload.isBulk) {
      return executeSaveInward(payload);
    }
    const targetBranch = normalizeBranch(payload.branch);
    const key = buildProductKey({ ...payload, branch: targetBranch });
    const sig = `IN:${targetBranch}:${key}:${payload.qty}:${payload.vendor.trim().toLowerCase()}:${payload.date}`;
    const lastTs = recentTxSignatureRef.current.get(sig) || 0;
    const cleanInvoice = (payload.invoice || '').trim();
    const sameInvoiceExists =
      cleanInvoice.length > 0
        ? await findDuplicateHistoryEntry({
            branch: targetBranch,
            type: 'IN',
            date: payload.date,
            party: payload.vendor,
            refNeedle: `invoice: ${cleanInvoice.toLowerCase()}`,
          })
        : false;

    if (Date.now() - lastTs < 45000 || sameInvoiceExists) {
      return new Promise<boolean>((resolve, reject) => {
        setConfirmState({
          open: true,
          title: 'Possible Duplicate Inward Entry',
          subject: `${payload.brand} ${payload.model || ''} · Qty ${payload.qty} · ${payload.vendor}`,
          description: sameInvoiceExists
            ? `Invoice "${cleanInvoice}" for this supplier is already recorded today. Do you still want to save this entry?`
            : 'An identical inward entry was just saved seconds ago. Confirm to save again.',
          confirmLabel: 'Yes, Save Entry',
          danger: false,
          onConfirm: async () => {
            try {
              const saved = await executeSaveInward(payload);
              resolve(saved);
            } catch (err) {
              reject(err);
            }
          },
          onCancel: () => {
            notify('Duplicate inward entry cancelled');
            resolve(false);
          },
        });
      });
    }

    return executeSaveInward(payload);
  };

  const handleAddOtherItem = async (payload: {
    branch: BranchId;
    brand: string;
    model: string;
    unit: string;
    qty: number;
    vendor: string;
    date: string;
    invoice: string;
  }): Promise<boolean> => {
    return handleSaveInward({
      branch: payload.branch,
      category: 'Other Item',
      brand: payload.brand,
      model: payload.model,
      spec: payload.unit,
      qty: payload.qty,
      vendor: payload.vendor,
      date: payload.date,
      invoice: payload.invoice,
      serials: [],
      replacement: false,
      remarks: 'Other item opening stock',
    });
  };

  const executeSaveOutward = async (payload: OutwardPayload): Promise<boolean> => {
    if (!firebaseUser || !userProfile) {
      throw new Error('Please sign in again before saving stock outward.');
    }
    const cleanVendor = clampStr(payload.vendor, BLUEPRINT_LIMITS.PARTY_MAX);
    if (!cleanVendor) {
      throw new Error('Customer / Vendor name is required');
    }
    const cleanDate = BLUEPRINT_LIMITS.DATE_REGEX.test(payload.date || '')
      ? payload.date
      : todayISO();
    const cleanSerials = Array.from(
      new Set(
        (Array.isArray(payload.serials) ? payload.serials : [])
          .map((s) => clampStr(s, BLUEPRINT_LIMITS.SERIAL_ITEM_MAX))
          .filter(Boolean)
      )
    );

    const lockKey = `OUT:${payload.productId}:${payload.qty}:${cleanVendor.toLowerCase()}:${cleanDate}:${(payload.ref || '').trim().toLowerCase()}`;
    if (txInFlightRef.current.has(lockKey)) {
      notify('Save already in progress...');
      return false;
    }
    txInFlightRef.current.add(lockKey);

    let stepPath = `products/${payload.productId}`;
    try {
      if (
        !payload.productId ||
        payload.productId.length > BLUEPRINT_LIMITS.ID_MAX ||
        !BLUEPRINT_LIMITS.ID_REGEX.test(payload.productId)
      ) {
        throw new Error(
          `Product document ID "${payload.productId}" contains unsupported characters. Please contact Admin to re-sync this SKU.`
        );
      }

      const preBranch = normalizeBranch(payload.branch || selectedBranch);
      stepPath = 'vendors:findByName';
      const existingVendor = await findVendorByExactName(preBranch, cleanVendor);
      const needVendor = !existingVendor;

      const prodRef = doc(db, 'products', payload.productId);
      const histRef = doc(db, 'history', makeSafeDocId('hist'));
      const vndRef = needVendor ? doc(db, 'vendors', makeSafeDocId('vnd')) : null;

      if (auth.currentUser) {
        try {
          await auth.currentUser.getIdToken(true);
        } catch {
          // Non-blocking token refresh
        }
      }

      await runTransaction(db, async (tx) => {
        stepPath = `read:products/${payload.productId}`;
        const snap = await tx.get(prodRef);
        if (!snap.exists()) throw new Error('Product no longer exists');
        const cur = snap.data() as Partial<Product>;
        const itemBranch = normalizeBranch(cur.branch);
        const statsRef = doc(db, 'branchStats', itemBranch);
        stepPath = `read:branchStats/${itemBranch}`;
        const statsSnap = await tx.get(statsRef);

        const prevQty = Math.max(0, Number(cur.qty) || 0);
        if (prevQty < payload.qty) {
          throw new Error(`Only ${prevQty} units are available`);
        }

        const existingSerials = Array.isArray(cur.serials)
          ? cur.serials
              .map((s) => clampStr(String(s || ''), BLUEPRINT_LIMITS.SERIAL_ITEM_MAX))
              .filter(Boolean)
          : [];
        const strictSerialCheck =
          cur.category === 'Battery' && !payload.serialsOptional && existingSerials.length > 0;
        if (strictSerialCheck) {
          if (cleanSerials.some((s) => !existingSerials.includes(s))) {
            throw new Error('One or more serial numbers are no longer in stock');
          }
        }
        const nextSerials = cleanSerials.length
          ? existingSerials.filter((s) => !cleanSerials.includes(s)).slice(0, BLUEPRINT_LIMITS.SERIALS_MAX_COUNT)
          : existingSerials.slice(0, BLUEPRINT_LIMITS.SERIALS_MAX_COUNT);
        const nextQty = prevQty - payload.qty;

        const {
          canonical,
        } = sanitizeExistingProductForSave(
          cur,
          {
            branch: itemBranch,
            category: cur.category,
            brand: cur.brand,
            model: cur.model,
            spec: cur.spec,
          },
          nextQty,
          nextSerials,
          firebaseUser.uid
        );

        stepPath = [
          `products/${payload.productId}`,
          `history/${histRef.id}`,
          ...(vndRef ? [`vendors/${vndRef.id}`] : []),
          `branchStats/${itemBranch}`,
        ].join(', ');

        tx.set(prodRef, canonical);

        const details = clampStr(
          `${payload.replacement ? 'Replacement given' : 'Sale / Issue'}${
            cleanSerials.length ? ` | Issued SN: ${cleanSerials.join(', ')}` : ''
          }${payload.replacement && payload.oldBattery ? ` | Old battery SN: ${payload.oldBattery}` : ''}${
            payload.ref ? ` | Ref: ${payload.ref}` : ''
          }${payload.remarks ? ` | ${payload.remarks}` : ''}`,
          BLUEPRINT_LIMITS.DETAILS_MAX
        );
        const productLabel =
          clampStr(buildProductLabel(canonical), BLUEPRINT_LIMITS.PRODUCT_LABEL_MAX) ||
          canonical.brand;
        const histTokens = buildHistorySearchTokens({
          type: 'OUT',
          category: canonical.category,
          product: productLabel,
          brand: canonical.brand,
          party: cleanVendor,
          date: cleanDate,
          details,
          paymentStatus: payload.paymentStatus,
        });

        const safeAmount =
          typeof payload.amount === 'number' && Number.isFinite(payload.amount) && payload.amount > 0
            ? Math.min(BLUEPRINT_LIMITS.AMOUNT_MAX, Math.round(payload.amount * 100) / 100)
            : undefined;
        const safePaymentStatus: PaymentStatus | undefined =
          payload.paymentStatus === 'Paid' ||
          payload.paymentStatus === 'Pending' ||
          payload.paymentStatus === 'Partial'
            ? payload.paymentStatus
            : undefined;

        tx.set(histRef, {
          type: 'OUT',
          category: canonical.category,
          productId: payload.productId,
          product: productLabel,
          brand: canonical.brand,
          qty: payload.qty,
          party: cleanVendor,
          date: cleanDate,
          details,
          user:
            clampStr(
              userProfile.name || userProfile.email || firebaseUser.email || 'User',
              BLUEPRINT_LIMITS.USER_LABEL_MAX
            ) || 'User',
          userUid: firebaseUser.uid,
          userMobile: clampStr(userProfile.mobile || '', BLUEPRINT_LIMITS.MOBILE_MAX),
          status: 'Verified',
          branch: itemBranch,
          searchTokens: histTokens,
          ...(safeAmount !== undefined ? { amount: safeAmount } : {}),
          ...(safePaymentStatus ? { paymentStatus: safePaymentStatus } : {}),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        if (vndRef) {
          const cleanVendorName = clampStr(cleanVendor, BLUEPRINT_LIMITS.VENDOR_NAME_MAX);
          tx.set(vndRef, {
            name: cleanVendorName,
            phone: '',
            type: 'Customer',
            branch: itemBranch,
            searchTokens: buildVendorSearchTokens({
              name: cleanVendorName,
              phone: '',
              type: 'Customer',
            }),
            createdBy: firebaseUser.uid,
            createdAt: serverTimestamp(),
          });
        }

        const baseStats = normalizeStatsForToday(
          statsSnap.exists() ? (statsSnap.data() as Partial<BranchStats>) : undefined,
          itemBranch
        );
        let nextStats = applyProductDeltaToStats(baseStats, {
          category: canonical.category,
          prevQty,
          nextQty,
        });
        nextStats = applyHistoryDeltaToStats(nextStats, {
          type: 'OUT',
          category: canonical.category,
          qty: payload.qty,
          amount: safeAmount,
          paymentStatus: safePaymentStatus,
          date: cleanDate,
          sign: 1,
        });
        tx.set(statsRef, toFirestoreBranchStatsPayload(nextStats, firebaseUser.uid));
      });

      recentTxSignatureRef.current.set(
        `OUT:${payload.productId}:${payload.qty}:${cleanVendor.toLowerCase()}:${cleanDate}`,
        Date.now()
      );
      bumpDataVersion();
      if (userProfile && appSettings.inventory.trackStockMovements) {
        void logActivity({
          actor: {
            uid: firebaseUser.uid,
            name: userProfile.name || userProfile.email,
            email: userProfile.email,
            role: userProfile.role,
          },
          action: 'Stock Outward',
          productName: payload.productId,
          previousValue: `Outward entry`,
          updatedValue: `-${payload.qty} outward (${cleanVendor})`,
          branch: selectedBranch,
        });
      }
      if (!payload.remarks.startsWith('Bulk outward')) {
        notify('Stock outward saved successfully');
      }
      return true;
    } catch (err) {
      if (
        err instanceof Error &&
        (err.message.includes('available') ||
          err.message.includes('serial') ||
          err.message.includes('no longer exists') ||
          err.message.includes('unsupported characters'))
      ) {
        throw err;
      }
      handleFirestoreError(err, OperationType.WRITE, stepPath);
    } finally {
      txInFlightRef.current.delete(lockKey);
    }
  };

  const handleSaveOutward = async (payload: OutwardPayload): Promise<boolean> => {
    if (payload.remarks.startsWith('Bulk outward')) {
      return executeSaveOutward(payload);
    }
    const sig = `OUT:${payload.productId}:${payload.qty}:${payload.vendor.trim().toLowerCase()}:${payload.date}`;
    const lastTs = recentTxSignatureRef.current.get(sig) || 0;
    const cleanRef = (payload.ref || '').trim();
    const sameRefExists =
      cleanRef.length > 0
        ? await findDuplicateHistoryEntry({
            branch: selectedBranch,
            type: 'OUT',
            date: payload.date,
            party: payload.vendor,
            productId: payload.productId,
            refNeedle: `ref: ${cleanRef.toLowerCase()}`,
          })
        : false;

    if (Date.now() - lastTs < 45000 || sameRefExists) {
      const targetProd = await getProductById(payload.productId);
      return new Promise<boolean>((resolve, reject) => {
        setConfirmState({
          open: true,
          title: 'Possible Duplicate Outward Entry',
          subject: `${targetProd ? buildProductLabel(targetProd) : 'Selected Product'} · Qty ${payload.qty} · ${payload.vendor}`,
          description: sameRefExists
            ? `Reference "${cleanRef}" for this customer is already recorded today. Save anyway?`
            : 'An identical outward entry was just saved seconds ago. Confirm to save again.',
          confirmLabel: 'Yes, Save Entry',
          danger: false,
          onConfirm: async () => {
            try {
              const saved = await executeSaveOutward(payload);
              resolve(saved);
            } catch (err) {
              reject(err);
            }
          },
          onCancel: () => {
            notify('Duplicate outward entry cancelled');
            resolve(false);
          },
        });
      });
    }

    return executeSaveOutward(payload);
  };

  const handleSaveOutwardBatch = async (payload: OutwardBatchPayload): Promise<boolean> => {
    if (!firebaseUser || !userProfile || payload.items.length === 0) {
      throw new Error('Please sign in and add at least one product.');
    }
    const cleanVendor = clampStr(payload.vendor, BLUEPRINT_LIMITS.PARTY_MAX);
    if (!cleanVendor) {
      throw new Error('Customer / Vendor name is required');
    }
    const cleanDate = BLUEPRINT_LIMITS.DATE_REGEX.test(payload.date || '')
      ? payload.date
      : todayISO();

    const batchLockKey = `OUTBATCH:${cleanVendor.toLowerCase()}:${cleanDate}:${payload.items.map((i) => `${i.productId}x${i.qty}`).join(',')}`;
    if (txInFlightRef.current.has(batchLockKey)) {
      notify('Combo outward save already in progress...');
      return false;
    }
    txInFlightRef.current.add(batchLockKey);

    let stepPath = 'vendors:findByName';
    try {
      for (const item of payload.items) {
        if (
          !item.productId ||
          item.productId.length > BLUEPRINT_LIMITS.ID_MAX ||
          !BLUEPRINT_LIMITS.ID_REGEX.test(item.productId)
        ) {
          throw new Error(
            `Product document ID "${item.productId}" contains unsupported characters. Please contact Admin to re-sync this SKU.`
          );
        }
      }

      const existingVendor = await findVendorByExactName(selectedBranch, cleanVendor);
      const needVendor = !existingVendor;

      if (auth.currentUser) {
        try {
          await auth.currentUser.getIdToken(true);
        } catch {
          // Non-blocking token refresh
        }
      }

      await runTransaction(db, async (tx) => {
        // 1a. Read every unique product first
        const uniqueIds = Array.from(new Set(payload.items.map((it) => it.productId)));
        const prodState = new Map<string, Product>();
        for (const pid of uniqueIds) {
          stepPath = `read:products/${pid}`;
          const snap = await tx.get(doc(db, 'products', pid));
          if (!snap.exists()) throw new Error('One of the selected products no longer exists');
          const raw = snap.data() as Omit<Product, 'id'>;
          prodState.set(pid, {
            ...raw,
            id: pid,
            qty: Math.max(0, Number(raw.qty) || 0),
            serials: Array.isArray(raw.serials)
              ? raw.serials
                  .map((s) => clampStr(String(s || ''), BLUEPRINT_LIMITS.SERIAL_ITEM_MAX))
                  .filter(Boolean)
              : [],
          });
        }

        // 1b. Read branchStats doc for each touched branch before any writes
        const uniqueBranches = Array.from(
          new Set(Array.from(prodState.values()).map((p) => normalizeBranch(p.branch)))
        );
        const branchStatsMap = new Map<BranchId, BranchStats>();
        for (const b of uniqueBranches) {
          stepPath = `read:branchStats/${b}`;
          const sSnap = await tx.get(doc(db, 'branchStats', b));
          branchStatsMap.set(
            b,
            normalizeStatsForToday(
              sSnap.exists() ? (sSnap.data() as Partial<BranchStats>) : undefined,
              b
            )
          );
        }

        // 2. Validate cumulative quantities and serials per product
        const pendingUpdates = new Map<string, { qty: number; serials: string[] }>();
        uniqueIds.forEach((pid) => {
          const p = prodState.get(pid)!;
          pendingUpdates.set(pid, { qty: Number(p.qty) || 0, serials: [...(p.serials || [])] });
        });

        for (const item of payload.items) {
          const cur = prodState.get(item.productId)!;
          const acc = pendingUpdates.get(item.productId)!;
          if (acc.qty < item.qty) {
            throw new Error(`Only ${acc.qty} units available for ${buildProductLabel(cur)}`);
          }
          const cleanItemSerials = item.serials
            .map((s) => clampStr(s, BLUEPRINT_LIMITS.SERIAL_ITEM_MAX))
            .filter(Boolean);
          const strictSerialCheck =
            cur.category === 'Battery' && !item.serialsOptional && acc.serials.length > 0;
          if (strictSerialCheck) {
            if (cleanItemSerials.some((s) => !acc.serials.includes(s))) {
              throw new Error(
                `Invalid or unavailable battery serial number for ${buildProductLabel(cur)}`
              );
            }
          }
          acc.qty -= item.qty;
          if (cleanItemSerials.length > 0) {
            acc.serials = acc.serials.filter((s) => !cleanItemSerials.includes(s));
          }
        }

        const vndRef = needVendor ? doc(db, 'vendors', makeSafeDocId('vnd')) : null;
        const histIds = payload.items.map(() => makeSafeDocId('hist'));
        stepPath = [
          ...uniqueIds.map((pid) => `products/${pid}`),
          ...histIds.map((hid) => `history/${hid}`),
          ...(vndRef ? [`vendors/${vndRef.id}`] : []),
          ...uniqueBranches.map((b) => `branchStats/${b}`),
        ].join(', ');

        // 3. Apply product stock updates & product deltas to branchStats
        const canonicalMap = new Map<
          string,
          ReturnType<typeof sanitizeExistingProductForSave>['canonical']
        >();
        for (const pid of uniqueIds) {
          const cur = prodState.get(pid)!;
          const next = pendingUpdates.get(pid)!;
          const itemBranch = normalizeBranch(cur.branch);
          const nextSerials = next.serials.slice(0, BLUEPRINT_LIMITS.SERIALS_MAX_COUNT);
          const {
            canonical,
          } = sanitizeExistingProductForSave(
            cur,
            {
              branch: itemBranch,
              category: cur.category,
              brand: cur.brand,
              model: cur.model,
              spec: cur.spec,
            },
            next.qty,
            nextSerials,
            firebaseUser.uid
          );
          canonicalMap.set(pid, canonical);

          tx.set(doc(db, 'products', pid), canonical);

          const curStats = branchStatsMap.get(itemBranch)!;
          branchStatsMap.set(
            itemBranch,
            applyProductDeltaToStats(curStats, {
              category: canonical.category,
              prevQty: Number(cur.qty) || 0,
              nextQty: next.qty,
            })
          );
        }

        // 4. Write one outward history entry per line item & update branchStats history totals
        let primaryItemBranch: BranchId = selectedBranch;
        const safePaymentStatus: PaymentStatus | undefined =
          payload.paymentStatus === 'Paid' ||
          payload.paymentStatus === 'Pending' ||
          payload.paymentStatus === 'Partial'
            ? payload.paymentStatus
            : undefined;

        payload.items.forEach((item, idx) => {
          const canonical = canonicalMap.get(item.productId)!;
          primaryItemBranch = canonical.branch;
          const productLabel =
            clampStr(buildProductLabel(canonical), BLUEPRINT_LIMITS.PRODUCT_LABEL_MAX) ||
            canonical.brand;
          const cleanItemSerials = item.serials
            .map((s) => clampStr(s, BLUEPRINT_LIMITS.SERIAL_ITEM_MAX))
            .filter(Boolean);
          const details = clampStr(
            `${item.replacement ? 'Replacement given' : 'Combo / Multi-item Sale'}${
              cleanItemSerials.length ? ` | Issued SN: ${cleanItemSerials.join(', ')}` : ''
            }${item.replacement && item.oldBattery ? ` | Old battery SN: ${item.oldBattery}` : ''}${
              payload.ref ? ` | Ref: ${payload.ref}` : ''
            }${payload.remarks ? ` | ${payload.remarks}` : ''}`,
            BLUEPRINT_LIMITS.DETAILS_MAX
          );
          const histTokens = buildHistorySearchTokens({
            type: 'OUT',
            category: canonical.category,
            product: productLabel,
            brand: canonical.brand,
            party: cleanVendor,
            date: cleanDate,
            details,
            paymentStatus: safePaymentStatus,
          });
          const safeAmount =
            typeof item.amount === 'number' && Number.isFinite(item.amount) && item.amount > 0
              ? Math.min(BLUEPRINT_LIMITS.AMOUNT_MAX, Math.round(item.amount * 100) / 100)
              : undefined;

          tx.set(doc(db, 'history', histIds[idx]), {
            type: 'OUT',
            category: canonical.category,
            productId: item.productId,
            product: productLabel,
            brand: canonical.brand,
            qty: item.qty,
            party: cleanVendor,
            date: cleanDate,
            details,
            user:
              clampStr(
                userProfile.name || userProfile.email || firebaseUser.email || 'User',
                BLUEPRINT_LIMITS.USER_LABEL_MAX
              ) || 'User',
            userUid: firebaseUser.uid,
            userMobile: clampStr(userProfile.mobile || '', BLUEPRINT_LIMITS.MOBILE_MAX),
            status: 'Verified',
            branch: primaryItemBranch,
            searchTokens: histTokens,
            ...(safeAmount !== undefined ? { amount: safeAmount } : {}),
            ...(safePaymentStatus ? { paymentStatus: safePaymentStatus } : {}),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          const curStats = branchStatsMap.get(primaryItemBranch)!;
          branchStatsMap.set(
            primaryItemBranch,
            applyHistoryDeltaToStats(curStats, {
              type: 'OUT',
              category: canonical.category,
              qty: item.qty,
              amount: safeAmount,
              paymentStatus: safePaymentStatus,
              date: cleanDate,
              sign: 1,
            })
          );
        });

        // 5. Register customer in directory if new
        if (vndRef) {
          const cleanVendorName = clampStr(cleanVendor, BLUEPRINT_LIMITS.VENDOR_NAME_MAX);
          tx.set(vndRef, {
            name: cleanVendorName,
            phone: '',
            type: 'Customer',
            branch: primaryItemBranch,
            searchTokens: buildVendorSearchTokens({
              name: cleanVendorName,
              phone: '',
              type: 'Customer',
            }),
            createdBy: firebaseUser.uid,
            createdAt: serverTimestamp(),
          });
        }

        // 6. Persist updated branchStats docs
        for (const [b, s] of branchStatsMap.entries()) {
          tx.set(doc(db, 'branchStats', b), toFirestoreBranchStatsPayload(s, firebaseUser.uid));
        }
      });

      bumpDataVersion();
      if (userProfile && appSettings.inventory.trackStockMovements) {
        void logActivity({
          actor: {
            uid: firebaseUser.uid,
            name: userProfile.name || userProfile.email,
            email: userProfile.email,
            role: userProfile.role,
          },
          action: 'Stock Outward',
          productName: `Combo Outward (${payload.items.length} items)`,
          previousValue: 'Batch outward',
          updatedValue: `${payload.items.reduce((s, i) => s + i.qty, 0)} units to ${cleanVendor}`,
          branch: selectedBranch,
        });
      }
      notify(`${payload.items.length} products outward saved for ${cleanVendor}`);
      return true;
    } catch (err) {
      if (
        err instanceof Error &&
        (err.message.includes('available') ||
          err.message.includes('serial') ||
          err.message.includes('no longer exists') ||
          err.message.includes('unsupported characters'))
      ) {
        throw err;
      }
      handleFirestoreError(err, OperationType.WRITE, stepPath);
    } finally {
      txInFlightRef.current.delete(batchLockKey);
    }
  };

  const handleUpdatePaymentStatus = async (entry: StockHistoryEntry, status: PaymentStatus) => {
    if (!isAdmin || !firebaseUser) {
      notify('Only Admin can update payment status');
      return;
    }
    try {
      const histRef = doc(db, 'history', entry.id);
      const itemBranch = normalizeBranch(entry.branch);
      const statsRef = doc(db, 'branchStats', itemBranch);

      await runTransaction(db, async (tx) => {
        const [histSnap, statsSnap] = await Promise.all([tx.get(histRef), tx.get(statsRef)]);
        if (!histSnap.exists()) throw new Error('History entry not found');
        const cur = histSnap.data() as StockHistoryEntry;
        const wasPending = cur.paymentStatus === 'Pending' || cur.paymentStatus === 'Partial';
        const willPending = status === 'Pending' || status === 'Partial';
        const amt = Math.max(0, Number(cur.amount) || 0);

        const nextTokens = buildHistorySearchTokens({
          type: cur.type,
          category: cur.category,
          product: cur.product,
          brand: cur.brand,
          party: cur.party,
          date: cur.date,
          details: cur.details,
          paymentStatus: status,
        });

        tx.update(histRef, {
          paymentStatus: status,
          searchTokens: nextTokens,
          updatedAt: serverTimestamp(),
        });

        if (wasPending !== willPending) {
          const baseStats = normalizeStatsForToday(
            statsSnap.exists() ? (statsSnap.data() as Partial<BranchStats>) : undefined,
            itemBranch
          );
          const sign = willPending ? 1 : -1;
          baseStats.pendingCount = Math.max(0, baseStats.pendingCount + sign);
          baseStats.pendingAmount = Math.max(0, baseStats.pendingAmount + sign * amt);
          tx.set(statsRef, toFirestoreBranchStatsPayload(baseStats, firebaseUser.uid));
        }
      });

      bumpDataVersion();
      notify(`Payment status updated to ${status}`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `history/${entry.id}`);
    }
  };

  const executeRestoreBackup = async (snapshot: BackupSnapshot, mode: 'merge' | 'replace') => {
    if (!isAdmin || !firebaseUser) {
      notify('Administrator access required to restore backups');
      return;
    }
    try {
      const [curProdDocs, curVendDocs, curHistDocs] = await Promise.all([
        fetchAllCollectionChunked<Product>({ collectionName: 'products', chunkSize: 450 }),
        fetchAllCollectionChunked<Vendor>({ collectionName: 'vendors', chunkSize: 450 }),
        fetchAllCollectionChunked<StockHistoryEntry>({
          collectionName: 'history',
          chunkSize: 450,
        }),
      ]);

      const existingProdIds = new Set(curProdDocs.map((d) => d.id));
      const existingVendIds = new Set(curVendDocs.map((d) => d.id));
      const existingHistIds = new Set(curHistDocs.map((d) => d.id));

      const rawProducts = Array.isArray(snapshot.products) ? snapshot.products : [];
      const rawVendors = Array.isArray(snapshot.vendors) ? snapshot.vendors : [];
      const rawHistory = Array.isArray(snapshot.history) ? snapshot.history : [];

      type BatchOp = (b: ReturnType<typeof writeBatch>) => void;
      const commitOps = async (ops: BatchOp[]) => {
        for (let i = 0; i < ops.length; i += 380) {
          const b = writeBatch(db);
          ops.slice(i, i + 380).forEach((fn) => fn(b));
          await b.commit();
        }
      };

      const restoredProdIds = new Set<string>();
      const prodIdMap = new Map<string, string>();
      const prodOps: BatchOp[] = [];
      for (const p of rawProducts) {
        const rawPid = String(p.id || '').trim();
        const pid =
          rawPid &&
          rawPid.length <= BLUEPRINT_LIMITS.ID_MAX &&
          BLUEPRINT_LIMITS.ID_REGEX.test(rawPid)
            ? rawPid
            : makeSafeDocId('prod');
        if (rawPid) prodIdMap.set(rawPid, pid);
        const branch = normalizeBranch(p.branch);
        const category = p.category || 'Other Item';
        const brand = clampStr(p.brand || 'Generic', BLUEPRINT_LIMITS.BRAND_MAX) || 'Generic';
        const model = clampStr(p.model || 'Standard', BLUEPRINT_LIMITS.MODEL_MAX) || 'Standard';
        const spec = clampStr(p.spec || '', BLUEPRINT_LIMITS.SPEC_MAX);
        const qty = Math.max(0, Math.min(BLUEPRINT_LIMITS.QTY_MAX, Number(p.qty) || 0));
        const serials = Array.isArray(p.serials)
          ? p.serials
              .map((s) => clampStr(String(s || ''), BLUEPRINT_LIMITS.SERIAL_ITEM_MAX))
              .filter(Boolean)
              .slice(0, BLUEPRINT_LIMITS.SERIALS_MAX_COUNT)
          : [];
        const productKey =
          p.productKey || buildProductKey({ branch, category, brand, model, spec });
        const searchTokens = buildProductSearchTokens({ category, brand, model, spec, serials });

        restoredProdIds.add(pid);
        const ref = doc(db, 'products', pid);
        if (existingProdIds.has(pid)) {
          prodOps.push((b) =>
            b.update(ref, {
              productKey,
              category,
              brand,
              model,
              spec,
              qty,
              serials,
              branch,
              searchTokens,
              updatedAt: serverTimestamp(),
            })
          );
        } else {
          prodOps.push((b) =>
            b.set(ref, {
              productKey,
              category,
              brand,
              model,
              spec,
              qty,
              serials,
              branch,
              searchTokens,
              createdBy: firebaseUser.uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );
        }
      }
      await commitOps(prodOps);

      const restoredVendIds = new Set<string>();
      const vendOps: BatchOp[] = [];
      for (const v of rawVendors) {
        const rawVid = String(v.id || '').trim();
        const vid =
          rawVid &&
          rawVid.length <= BLUEPRINT_LIMITS.ID_MAX &&
          BLUEPRINT_LIMITS.ID_REGEX.test(rawVid)
            ? rawVid
            : makeSafeDocId('vnd');
        const branch = normalizeBranch(v.branch);
        const name = clampStr(v.name || 'Party', BLUEPRINT_LIMITS.VENDOR_NAME_MAX);
        if (!name) continue;
        const phone = clampStr(v.phone || '', BLUEPRINT_LIMITS.VENDOR_PHONE_MAX);
        const type: VendorType =
          v.type === 'Customer' || v.type === 'Supplier' || v.type === 'Vendor'
            ? v.type
            : 'Vendor';
        const searchTokens = buildVendorSearchTokens({ name, phone, type });

        restoredVendIds.add(vid);
        const ref = doc(db, 'vendors', vid);
        if (existingVendIds.has(vid)) {
          vendOps.push((b) => b.update(ref, { name, phone, type, branch, searchTokens }));
        } else {
          vendOps.push((b) =>
            b.set(ref, {
              name,
              phone,
              type,
              branch,
              searchTokens,
              createdBy: firebaseUser.uid,
              createdAt: serverTimestamp(),
            })
          );
        }
      }
      await commitOps(vendOps);

      const validProdIds = new Set([...existingProdIds, ...restoredProdIds]);
      const restoredHistIds = new Set<string>();
      const histOps: BatchOp[] = [];
      let skippedHist = 0;

      for (const h of rawHistory) {
        const rawHid = String(h.id || '').trim();
        const hid =
          rawHid &&
          rawHid.length <= BLUEPRINT_LIMITS.ID_MAX &&
          BLUEPRINT_LIMITS.ID_REGEX.test(rawHid)
            ? rawHid
            : makeSafeDocId('hist');
        const rawProductId = String(h.productId || '').trim();
        const productId = prodIdMap.get(rawProductId) || rawProductId;
        if (!productId || !validProdIds.has(productId)) {
          skippedHist += 1;
          continue;
        }
        const branch = normalizeBranch(h.branch);
        const category = h.category || 'Other Item';
        const type = h.type === 'OUT' ? 'OUT' : 'IN';
        const productLabel =
          clampStr(h.product || 'Solar Item', BLUEPRINT_LIMITS.PRODUCT_LABEL_MAX) || 'Solar Item';
        const brand = clampStr(h.brand || 'Generic', BLUEPRINT_LIMITS.BRAND_MAX) || 'Generic';
        const party = clampStr(h.party || 'Walk-in', BLUEPRINT_LIMITS.PARTY_MAX) || 'Walk-in';
        const qty = Math.max(1, Math.min(BLUEPRINT_LIMITS.QTY_MAX, Number(h.qty) || 1));
        const details = clampStr(h.details || '', BLUEPRINT_LIMITS.DETAILS_MAX);
        const status = clampStr(h.status || 'Verified', 30) || 'Verified';
        const rawDate = String(h.date || '').trim();
        const safeDate = BLUEPRINT_LIMITS.DATE_REGEX.test(rawDate) ? rawDate : todayISO();
        const amount =
          typeof h.amount === 'number' && h.amount > 0
            ? Math.min(BLUEPRINT_LIMITS.AMOUNT_MAX, h.amount)
            : undefined;
        const paymentStatus: PaymentStatus | undefined =
          h.paymentStatus === 'Paid' || h.paymentStatus === 'Pending' || h.paymentStatus === 'Partial'
            ? h.paymentStatus
            : undefined;

        const searchTokens = buildHistorySearchTokens({
          type,
          category,
          product: productLabel,
          brand,
          party,
          date: safeDate,
          details,
          paymentStatus,
        });

        restoredHistIds.add(hid);
        const ref = doc(db, 'history', hid);
        if (existingHistIds.has(hid)) {
          histOps.push((b) =>
            b.update(ref, {
              qty,
              details,
              status,
              searchTokens,
              ...(amount !== undefined ? { amount } : {}),
              ...(paymentStatus ? { paymentStatus } : {}),
              updatedAt: serverTimestamp(),
            })
          );
        } else {
          histOps.push((b) =>
            b.set(ref, {
              type,
              category,
              productId,
              product: productLabel,
              brand,
              qty,
              party,
              date: safeDate,
              details,
              user: clampStr(
                h.user || userProfile?.name || userProfile?.email || 'Admin',
                BLUEPRINT_LIMITS.USER_LABEL_MAX
              ),
              userUid: firebaseUser.uid,
              userMobile: clampStr(h.userMobile || '', BLUEPRINT_LIMITS.MOBILE_MAX),
              status,
              branch,
              searchTokens,
              ...(amount !== undefined ? { amount } : {}),
              ...(paymentStatus ? { paymentStatus } : {}),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );
        }
      }
      await commitOps(histOps);

      let deletedCount = 0;
      if (mode === 'replace') {
        const delDependentOps: BatchOp[] = [];
        curHistDocs.forEach((d) => {
          if (!restoredHistIds.has(d.id)) {
            delDependentOps.push((b) => b.delete(doc(db, 'history', d.id)));
            deletedCount += 1;
          }
        });
        curVendDocs.forEach((d) => {
          if (!restoredVendIds.has(d.id)) {
            delDependentOps.push((b) => b.delete(doc(db, 'vendors', d.id)));
            deletedCount += 1;
          }
        });
        await commitOps(delDependentOps);

        const delProdOps: BatchOp[] = [];
        curProdDocs.forEach((d) => {
          if (!restoredProdIds.has(d.id)) {
            delProdOps.push((b) => b.delete(doc(db, 'products', d.id)));
            deletedCount += 1;
          }
        });
        await commitOps(delProdOps);
      }

      if (snapshot.companyProfile && snapshot.companyProfile.name) {
        await handleSaveCompanyProfile(snapshot.companyProfile);
      }

      const [gStats, kStats] = await Promise.all([
        rebuildBranchStatsAndSyncLegacy({
          branch: 'gursahaiganj',
          uid: firebaseUser.uid,
          isAdmin: true,
          backfillLegacyTokens: false,
        }),
        rebuildBranchStatsAndSyncLegacy({
          branch: 'kanpur',
          uid: firebaseUser.uid,
          isAdmin: true,
          backfillLegacyTokens: false,
        }),
      ]);
      setBranchStats(selectedBranch === 'kanpur' ? kStats : gStats);
      bumpDataVersion();

      setInfoModal({
        open: true,
        title: mode === 'replace' ? 'Full Replace Restore Complete' : 'Backup Merged Successfully',
        lines: [
          `Products restored: ${restoredProdIds.size}`,
          `Vendors / Customers restored: ${restoredVendIds.size}`,
          `Transaction history restored: ${restoredHistIds.size}`,
          ...(skippedHist > 0
            ? [`Skipped orphaned history rows (missing product ID): ${skippedHist}`]
            : []),
          ...(mode === 'replace' ? [`Removed old records not in backup: ${deletedCount}`] : []),
        ],
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'backup/restore');
    }
  };

  const handleRestoreBackup = async (snapshot: BackupSnapshot, mode: 'merge' | 'replace') => {
    if (!isAdmin) {
      notify('Administrator access required to restore backups');
      return;
    }
    if (mode === 'replace') {
      const pCount = snapshot.products?.length || 0;
      const hCount = snapshot.history?.length || 0;
      const vCount = snapshot.vendors?.length || 0;
      setConfirmState({
        open: true,
        title: 'Confirm Full Replace Restore?',
        subject: `${pCount} Products · ${hCount} History · ${vCount} Vendors`,
        description:
          'WARNING: Existing cloud records that are NOT present in this backup file will be permanently deleted. Merge mode is safer if you want to keep current records.',
        confirmLabel: 'Yes, Replace All Data',
        danger: true,
        onConfirm: async () => {
          await executeRestoreBackup(snapshot, 'replace');
        },
      });
      return;
    }
    await executeRestoreBackup(snapshot, 'merge');
  };

  // Delete / Admin Operations
  const handleUpdateProduct = async (
    product: Product,
    updates: EditProductPayload
  ): Promise<boolean> => {
    if (!firebaseUser || !isAdmin) {
      notify('Only Admin can edit product details');
      return false;
    }

    const brand = clampStr(updates.brand, BLUEPRINT_LIMITS.BRAND_MAX);
    if (!brand) {
      notify('Brand / Product Name is required');
      return false;
    }

    const branch = normalizeBranch(updates.branch);
    const category = updates.category;
    const model = clampStr(updates.model, BLUEPRINT_LIMITS.MODEL_MAX);
    const spec = clampStr(updates.spec, BLUEPRINT_LIMITS.SPEC_MAX);
    const qty = Math.max(0, Math.min(BLUEPRINT_LIMITS.QTY_MAX, Math.floor(Number(updates.qty) || 0)));
    const serials = Array.from(
      new Set(
        updates.serials
          .map((s) => clampStr(s, BLUEPRINT_LIMITS.SERIAL_ITEM_MAX))
          .filter(Boolean)
      )
    ).slice(0, BLUEPRINT_LIMITS.SERIALS_MAX_COUNT);

    const productKey = clampStr(
      buildProductKey({
        category,
        brand,
        model,
        spec,
        branch,
      }),
      BLUEPRINT_LIMITS.PRODUCT_KEY_MAX
    );

    const dup = await findProductByKey(branch, productKey);
    if (dup && dup.id !== product.id) {
      notify('Another product with this exact Branch, Category, Brand, Model & Spec already exists');
      return false;
    }

    const newProductLabel = clampStr(
      buildProductLabel({ category, brand, model, spec }),
      BLUEPRINT_LIMITS.PRODUCT_LABEL_MAX
    );
    const nextProductTokens = buildProductSearchTokens({
      category,
      brand,
      model,
      spec,
      serials,
    });

    try {
      const histSnap = await getDocs(
        query(collection(db, 'history'), where('productId', '==', product.id), limit(450))
      );

      const productUpdateData = {
        productKey,
        category,
        brand,
        model,
        spec,
        qty,
        serials,
        branch,
        searchTokens: nextProductTokens,
        updatedAt: serverTimestamp(),
      };

      const BATCH_LIMIT = 450;
      const firstBatch = writeBatch(db);
      firstBatch.update(doc(db, 'products', product.id), productUpdateData);

      histSnap.docs.slice(0, BATCH_LIMIT - 1).forEach((d) => {
        const curH = d.data() as StockHistoryEntry;
        firstBatch.update(d.ref, {
          category,
          product: newProductLabel,
          brand,
          branch,
          searchTokens: buildHistorySearchTokens({
            type: curH.type,
            category,
            product: newProductLabel,
            brand,
            party: curH.party,
            date: curH.date,
            details: curH.details,
            paymentStatus: curH.paymentStatus,
          }),
          updatedAt: serverTimestamp(),
        });
      });
      await firstBatch.commit();

      const oldBranch = normalizeBranch(product.branch);
      const oldQty = Number(product.qty) || 0;

      if (oldBranch === branch && product.category === category) {
        if (oldQty !== qty) {
          const statsRef = doc(db, 'branchStats', branch);
          await runTransaction(db, async (tx) => {
            const sSnap = await tx.get(statsRef);
            const base = normalizeStatsForToday(
              sSnap.exists() ? (sSnap.data() as Partial<BranchStats>) : undefined,
              branch
            );
            const next = applyProductDeltaToStats(base, {
              category,
              prevQty: oldQty,
              nextQty: qty,
            });
            tx.set(statsRef, toFirestoreBranchStatsPayload(next, firebaseUser.uid));
          });
        }
      } else {
        const affected = oldBranch === branch ? [branch] : [oldBranch, branch];
        for (const b of affected) {
          const rebuilt = await rebuildBranchStatsAndSyncLegacy({
            branch: b,
            uid: firebaseUser.uid,
            isAdmin,
            backfillLegacyTokens: false,
          });
          if (b === selectedBranch) setBranchStats(rebuilt);
        }
      }

      bumpDataVersion();
      if (userProfile) {
        void logActivity({
          actor: {
            uid: firebaseUser.uid,
            name: userProfile.name || userProfile.email,
            email: userProfile.email,
            role: userProfile.role,
          },
          action: 'Product Edited',
          productName: newProductLabel,
          previousValue: `Qty: ${oldQty}, Cat: ${product.category}`,
          updatedValue: `Qty: ${qty}, Cat: ${category}`,
          branch,
        });
      }
      notify(
        histSnap.size > 0
          ? `Product & ${histSnap.size} history record${
              histSnap.size === 1 ? '' : 's'
            } updated everywhere`
          : 'Product updated successfully'
      );
      return true;
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `products/${product.id}`);
      return false;
    }
  };

  const confirmDeleteProduct = (p: Product) => {
    setConfirmState({
      open: true,
      title: 'Are you sure you want to delete this product?',
      subject: buildProductLabel(p),
      description:
        'This item will be removed from current stock. Existing transaction history will remain unchanged.',
      confirmLabel: 'Yes, Delete',
      danger: true,
      onConfirm: async () => {
        if (!firebaseUser) return;
        try {
          const prodRef = doc(db, 'products', p.id);
          await runTransaction(db, async (tx) => {
            const snap = await tx.get(prodRef);
            if (!snap.exists()) return;
            const cur = snap.data() as Product;
            const itemBranch = normalizeBranch(cur.branch || p.branch);
            const statsRef = doc(db, 'branchStats', itemBranch);
            const statsSnap = await tx.get(statsRef);

            tx.delete(prodRef);

            const baseStats = normalizeStatsForToday(
              statsSnap.exists() ? (statsSnap.data() as Partial<BranchStats>) : undefined,
              itemBranch
            );
            const nextStats = applyProductDeltaToStats(baseStats, {
              category: cur.category || p.category,
              prevQty: Number(cur.qty) || 0,
              nextQty: null,
            });
            tx.set(statsRef, toFirestoreBranchStatsPayload(nextStats, firebaseUser.uid));
          });
          bumpDataVersion();
          if (userProfile) {
            void logActivity({
              actor: {
                uid: firebaseUser.uid,
                name: userProfile.name || userProfile.email,
                email: userProfile.email,
                role: userProfile.role,
              },
              action: 'Product Deleted',
              productName: buildProductLabel(p),
              previousValue: `Qty: ${p.qty}`,
              updatedValue: 'Deleted',
              branch: normalizeBranch(p.branch),
            });
          }
          notify('This item was deleted successfully');
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `products/${p.id}`);
        }
      },
    });
  };

  const confirmDeleteHistory = (h: StockHistoryEntry) => {
    setConfirmState({
      open: true,
      title: 'Delete this transaction record?',
      subject: `${h.type === 'IN' ? 'INWARD' : 'OUTWARD'} · ${h.product} (Qty ${h.qty})`,
      description: 'Current stock quantity will NOT change.',
      confirmLabel: 'Yes, Delete',
      danger: true,
      onConfirm: async () => {
        if (!firebaseUser) return;
        try {
          const histRef = doc(db, 'history', h.id);
          await runTransaction(db, async (tx) => {
            const snap = await tx.get(histRef);
            if (!snap.exists()) return;
            const cur = snap.data() as StockHistoryEntry;
            const itemBranch = normalizeBranch(cur.branch || h.branch);
            const statsRef = doc(db, 'branchStats', itemBranch);
            const statsSnap = await tx.get(statsRef);

            tx.delete(histRef);

            const baseStats = normalizeStatsForToday(
              statsSnap.exists() ? (statsSnap.data() as Partial<BranchStats>) : undefined,
              itemBranch
            );
            const nextStats = applyHistoryDeltaToStats(baseStats, {
              type: cur.type === 'OUT' ? 'OUT' : 'IN',
              category: cur.category || h.category,
              qty: Number(cur.qty) || 0,
              amount: Number(cur.amount) || 0,
              paymentStatus: cur.paymentStatus,
              date: cur.date || '',
              sign: -1,
            });
            tx.set(statsRef, toFirestoreBranchStatsPayload(nextStats, firebaseUser.uid));
          });
          bumpDataVersion();
          if (userProfile) {
            void logActivity({
              actor: {
                uid: firebaseUser.uid,
                name: userProfile.name || userProfile.email,
                email: userProfile.email,
                role: userProfile.role,
              },
              action: 'Transaction Deleted',
              productName: h.product,
              previousValue: `${h.type} Qty ${h.qty} (${h.party})`,
              updatedValue: 'Deleted',
              branch: normalizeBranch(h.branch),
            });
          }
          notify('History entry deleted');
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `history/${h.id}`);
        }
      },
    });
  };

  const handleAddVendor = async (name: string, phone: string, type: VendorType, branch: BranchId) => {
    if (!firebaseUser) return;
    const id = makeSafeDocId('vnd');
    try {
      await setDoc(doc(db, 'vendors', id), {
        name,
        phone,
        type,
        branch,
        searchTokens: buildVendorSearchTokens({ name, phone, type }),
        createdBy: firebaseUser.uid,
        createdAt: serverTimestamp(),
      });
      bumpDataVersion();
      notify(`Vendor added to ${getBranchLabel(branch)}`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `vendors/${id}`);
    }
  };

  const confirmDeleteVendor = (v: Vendor) => {
    setConfirmState({
      open: true,
      title: 'Are you sure you want to delete this vendor?',
      subject: v.name,
      description: 'This removes the contact from your Vendor / Customer Directory.',
      confirmLabel: 'Yes, Delete',
      danger: true,
      onConfirm: async () => {
        try {
          await deleteDoc(doc(db, 'vendors', v.id));
          bumpDataVersion();
          notify('Vendor deleted successfully');
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `vendors/${v.id}`);
        }
      },
    });
  };

  const handleSaveCompanyProfile = async (patch: Partial<CompanyProfile>) => {
    if (!firebaseUser) return;
    try {
      await setDoc(
        doc(db, 'settings', 'companyProfile'),
        {
          ...company,
          ...patch,
          updatedBy: firebaseUser.uid,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      notify('Company profile saved');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'settings/companyProfile');
    }
  };

  const handleSaveAdminDetails = async (name: string, mobile: string) => {
    if (!firebaseUser) return;
    const cleanPhone = mobile ? normalizePhoneNumber(mobile) : '';
    const prevPhone = normalizePhoneNumber(userProfile?.mobile || company.adminMobile || '');
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', firebaseUser.uid), {
        name,
        mobile: cleanPhone,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'admins', firebaseUser.uid), {
        name,
        mobile: cleanPhone,
      });
      batch.set(
        doc(db, 'settings', 'companyProfile'),
        {
          ...company,
          adminMobile: cleanPhone,
          updatedBy: firebaseUser.uid,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      if (prevPhone && prevPhone !== cleanPhone && BLUEPRINT_LIMITS.MOBILE_REGEX.test(prevPhone)) {
        batch.delete(doc(db, 'phone_lookup', prevPhone));
      }
      if (BLUEPRINT_LIMITS.MOBILE_REGEX.test(cleanPhone) && firebaseUser.email) {
        batch.set(doc(db, 'phone_lookup', cleanPhone), {
          email: firebaseUser.email.toLowerCase(),
          uid: firebaseUser.uid,
        });
      }
      await batch.commit();
      notify('Admin settings updated successfully');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${firebaseUser.uid}`);
    }
  };

  const handleRefreshUsers = async () => {
    if (!isAdmin) return;
    try {
      const snap = await getDocsFromServer(query(collection(db, 'users'), limit(300)));
      setUsers(
        snap.docs
          .map((d) => {
            const data = d.data() as UserProfile;
            return { ...data, uid: data.uid || d.id };
          })
          .filter((u) => !u.replacedByUid)
      );
      notify('Pending approvals refreshed');
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'users');
    }
  };

  const handleApproveUser = async (target: UserProfile) => {
    if (!isAdmin) return;
    try {
      await updateDoc(doc(db, 'users', target.uid), {
        approved: true,
        status: 'approved',
        updatedAt: serverTimestamp(),
      });
      if (userProfile && firebaseUser) {
        void logActivity({
          actor: {
            uid: firebaseUser.uid,
            name: userProfile.name || userProfile.email,
            email: userProfile.email,
            role: userProfile.role,
          },
          action: 'User Approved',
          productName: `${target.name || target.email}`,
          previousValue: target.status,
          updatedValue: 'approved',
          branch: selectedBranch,
        });
      }
      notify(`${target.name || target.email} approved! Ab woh portal mein login kar sakte hain.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${target.uid}`);
    }
  };

  const confirmRejectUser = (target: UserProfile) => {
    if (!isAdmin) return;
    const isRevoke = target.approved && target.status === 'approved';
    setConfirmState({
      open: true,
      title: isRevoke ? 'Revoke user access?' : 'Reject signup request?',
      subject: `${target.name || 'User'} (${target.email})`,
      description: isRevoke
        ? 'This user will immediately lose access to inventory until approved again.'
        : 'This user will not be able to access inventory and will see an Access Request Declined notice.',
      confirmLabel: isRevoke ? 'Yes, Revoke' : 'Yes, Reject',
      danger: true,
      onConfirm: async () => {
        try {
          await updateDoc(doc(db, 'users', target.uid), {
            approved: false,
            status: 'rejected',
            updatedAt: serverTimestamp(),
          });
          notify(isRevoke ? 'User access revoked' : 'Signup request rejected');
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${target.uid}`);
        }
      },
    });
  };

  const confirmDeleteUserRequest = (target: UserProfile) => {
    if (!isAdmin || !firebaseUser || target.uid === firebaseUser.uid) return;
    setConfirmState({
      open: true,
      title: 'Delete this user request?',
      subject: `${target.name || 'User'} (${target.email})`,
      description:
        'This removes the rejected user record from Firestore and frees their registered mobile number.',
      confirmLabel: 'Yes, Delete',
      danger: true,
      onConfirm: async () => {
        try {
          const batch = writeBatch(db);
          batch.delete(doc(db, 'users', target.uid));
          const normalizedTargetMobile = normalizePhoneNumber(target.mobile || '');
          if (BLUEPRINT_LIMITS.MOBILE_REGEX.test(normalizedTargetMobile)) {
            batch.delete(doc(db, 'mobileClaims', normalizedTargetMobile));
            batch.delete(doc(db, 'phone_lookup', normalizedTargetMobile));
          }
          await batch.commit();
          notify('User request removed');
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `users/${target.uid}`);
        }
      },
    });
  };

  const isPrimaryAdminUser = Boolean(
    firebaseUser?.email &&
      firebaseUser.email.toLowerCase() === PRIMARY_ADMIN_EMAIL.toLowerCase()
  );

  const confirmChangeUserRole = (target: UserProfile, nextRole: 'Admin' | 'Staff') => {
    if (!isAdmin || !firebaseUser) return;
    if (
      target.uid === firebaseUser.uid ||
      target.email.toLowerCase() === PRIMARY_ADMIN_EMAIL.toLowerCase()
    ) {
      notify('Primary Admin role cannot be modified');
      return;
    }
    if (nextRole === 'Staff' && !isPrimaryAdminUser) {
      notify('Only Primary Admin can change an Admin back to Staff');
      return;
    }
    const promoting = nextRole === 'Admin';
    setConfirmState({
      open: true,
      title: promoting ? 'Promote user to Admin?' : 'Change Admin back to Staff?',
      subject: `${target.name || 'User'} (${target.email})`,
      description: promoting
        ? 'This user will gain full Admin permissions including editing/deleting stock, approving users, and managing backups.'
        : 'This user will be changed to Staff role with standard stock entry and viewing access.',
      confirmLabel: promoting ? 'Yes, Make Admin' : 'Yes, Make Staff',
      danger: !promoting,
      onConfirm: async () => {
        try {
          const batch = writeBatch(db);
          batch.update(doc(db, 'users', target.uid), {
            role: nextRole,
            updatedAt: serverTimestamp(),
          });
          if (promoting) {
            batch.set(doc(db, 'admins', target.uid), {
              uid: target.uid,
              email: target.email,
              name: clampStr(target.name || 'Admin', BLUEPRINT_LIMITS.NAME_MAX),
              mobile: clampStr(target.mobile || '', 15),
              createdAt: serverTimestamp(),
            });
          } else {
            batch.delete(doc(db, 'admins', target.uid));
          }
          await batch.commit();
          notify(
            promoting
              ? `${target.name || target.email} is now an Admin`
              : `${target.name || target.email} changed to Staff`
          );
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `admins/${target.uid}`);
        }
      },
    });
  };

  const pageTitleMap: Record<PageId, string> = {
    dashboard: 'Dashboard',
    stock: 'Stock / Products',
    categoryDetails: `${activeCategory} Details`,
    otherItems: 'Other Items Inventory',
    inward: 'Stock Inward',
    outward: 'Stock Outward',
    recentTransactions: 'Recent Transactions',
    history: 'Stock History',
    reports: 'Reports & Analytics',
    vendors: 'Vendors',
    quotation: 'Quotation',
    export: 'Backup & Export',
    approvals: 'Pending Approvals',
    profile: 'Company Profile',
    settings: 'Settings',
  };

  const hasPasswordProvider = Boolean(
    providerVersion >= 0 &&
      firebaseUser?.providerData.some((p) => p.providerId === 'password')
  );

  const sawAuthGateRef = useRef(false);
  const [loginSuccessHold, setLoginSuccessHold] = useState(false);

  useEffect(() => {
    if (!authReady) return;
    if (!firebaseUser || !isEmailVerified || !profileLoaded || !isApprovedMember) {
      sawAuthGateRef.current = true;
      return;
    }
    if (sawAuthGateRef.current) {
      sawAuthGateRef.current = false;
      setLoginSuccessHold(true);
      const timer = window.setTimeout(() => setLoginSuccessHold(false), 520);
      return () => window.clearTimeout(timer);
    }
  }, [authReady, firebaseUser, isEmailVerified, profileLoaded, isApprovedMember]);

  const showAuthGate =
    !authReady ||
    !firebaseUser ||
    !isEmailVerified ||
    !profileLoaded ||
    !isApprovedMember ||
    loginSuccessHold;

  const lazyFallback = (
    <div className="rounded-[17px] border border-[#e9eef4] bg-white px-6 py-12 text-center text-sm font-semibold text-[#5b697a] shadow-[0_3px_14px_rgba(20,35,55,0.035)]">
      Loading section…
    </div>
  );

  return (
    <ErrorBoundary>
      {!authReady ? (
        <div className="ae-shell-enter grid min-h-[100dvh] place-items-center bg-[#101c2b] text-white">
          <div className="space-y-2.5 text-center">
            <img
              src="/assets/logo.png"
              alt="Ajeet Electronics SM"
              className="mx-auto h-20 w-24 animate-pulse rounded-2xl bg-white p-2 object-contain shadow-lg"
            />
            <p className="text-sm text-slate-300">Connecting to Ajeet Electronics SM Cloud…</p>
          </div>
        </div>
      ) : showAuthGate ? (
        <LoginScreen
          firebaseUser={firebaseUser}
          isEmailVerified={isEmailVerified}
          userProfile={userProfile}
          authLoading={authBusy || (Boolean(firebaseUser) && isEmailVerified && !profileLoaded)}
          loginSuccess={loginSuccessHold}
          selectedBranch={selectedBranch}
          onSelectBranch={setSelectedBranch}
          onGoogleSignIn={handleGoogleSignIn}
          onPasswordSignIn={handlePasswordSignIn}
          onPasswordSignUp={handlePasswordSignUp}
          onSendSignupOtp={handleSendSignupOtp}
          onConfirmSignupOtp={handleConfirmSignupOtp}
          onCancelSignupOtp={handleCancelSignupOtp}
          onResetPassword={handleResetPassword}
          onResendVerification={handleResendVerification}
          onReloadVerification={handleReloadVerification}
          onSubmitStaffRequest={handleSubmitStaffRequest}
          onSignOut={() => handleSignOut()}
          onNotify={notify}
        />
      ) : (
        <div className="ae-app-shell ae-shell-enter min-h-screen bg-[#f7f9fc] text-[#202938]">
          {/* Sidebar Backdrop */}
          <div
            aria-hidden={!sidebarOpen}
            className={`fixed inset-0 z-30 bg-black/40 backdrop-blur-[1px] transition-opacity duration-250 ${
              sidebarOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
            }`}
            onClick={() => setSidebarOpen(false)}
          />

          {/* Click/Tap-Only Sidebar Drawer */}
          <aside
            className={`fixed inset-y-0 left-0 z-40 flex w-[250px] flex-col overflow-y-auto bg-[#111c2b] px-3.5 py-6 text-white ${
              sidebarOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full'
            }`}
          >
            {activePage !== 'dashboard' && (
              <button
                type="button"
                onClick={goBackPage}
                className="mb-3 w-full rounded-lg bg-[#2b3c50] px-3.5 py-2 text-left text-xs font-semibold text-white hover:bg-[#364b63]"
              >
                ← Back Page
              </button>
            )}

            <nav className="flex-1 space-y-1">
              {NAV_ITEMS.filter((item) => !item.adminOnly || isAdmin).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id === 'stock') {
                      setStockFilterCat('');
                      setStockQuickMode('all');
                    } else if (item.id === 'history') {
                      setHistoryQuickFilter({ type: '', category: '', dateScope: '', payment: '' });
                    }
                    showPage(item.id);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-3.5 py-3 text-left text-sm transition ${
                    activePage === item.id
                      ? 'bg-[#2b3c50] font-semibold text-white'
                      : 'text-[#d8e0ea] hover:bg-[#2b3c50] hover:text-white'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="w-[22px] text-center text-[17px]">{item.icon}</span>
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.id === 'approvals' && pendingApprovalUsers.length > 0 && (
                    <span className="inline-flex min-w-[22px] items-center justify-center rounded-full bg-amber-500 px-1.5 py-0.5 text-[11px] font-extrabold text-white">
                      {pendingApprovalUsers.length}
                    </span>
                  )}
                </button>
              ))}
            </nav>

            <div className="mt-5 space-y-2 border-t border-[#34465a] pt-3.5">
              <PWAInstallButton variant="sidebar" onNotify={notify} />
            </div>

            <div className="px-3 pt-4 text-xs text-[#8292a5]">
              Solar business inventory · Firebase Cloud
            </div>
          </aside>

          {/* Main Content */}
          <main className="mx-auto w-full max-w-[1600px] overflow-x-hidden px-3 py-3.5 sm:p-6">
            <header className="relative z-20 mb-4 border-b border-[#e9eef4] pb-3 sm:mb-5 sm:pb-4">
              <div className="flex items-center justify-between gap-2.5">
                <div className="flex min-w-0 items-center gap-2 sm:gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setBranchMenuOpen(false);
                      setSidebarOpen((v) => !v);
                    }}
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#111c2b] text-base font-bold text-white shadow-sm hover:bg-[#1e3148]"
                    aria-label="Open menu"
                  >
                    ☰
                  </button>
                  {activePage !== 'dashboard' && (
                    <button
                      type="button"
                      onClick={goBackPage}
                      title="Go back"
                      aria-label="Go back"
                      className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-[#e9eef7] text-xl font-black text-[#172433] shadow-sm hover:bg-[#dce4f2] sm:text-2xl"
                    >
                      ←
                    </button>
                  )}

                  {/* Clickable Active Branch Switcher (label-only: Gursahaiganj / Kanpur) */}
                  <div className="relative min-w-0">
                    <button
                      type="button"
                      onClick={() => {
                        setBranchMenuOpen(false);
                        setBranchSwitchConfirmOpen(true);
                      }}
                      aria-haspopup="dialog"
                      className="inline-flex h-10 max-w-full items-center gap-2 rounded-[10px] border border-[#cfe0f7] bg-[#eef5ff] px-3 text-left text-[13px] font-extrabold text-[#1e3a8a] shadow-2xs transition hover:border-[#93c5fd] hover:bg-[#e1eeff] sm:px-3.5 sm:text-sm"
                    >
                      <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
                      <span className="truncate">{getBranchShortLabel(selectedBranch)}</span>
                      <span className="shrink-0 text-[11px] text-[#3b82f6]" aria-hidden="true">
                        ▾
                      </span>
                    </button>
                  </div>

                  {activePage !== 'dashboard' && (
                    <span className="hidden truncate border-l border-slate-200 pl-3 text-lg font-extrabold tracking-tight text-[#202938] md:inline lg:text-[22px]">
                      {pageTitleMap[activePage]}
                    </span>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-2 text-[#5e6b7b] sm:gap-3">
                  <span className="hidden text-sm font-medium lg:inline">
                    👤 {userProfile?.name || userProfile?.email || userProfile?.mobile || 'User'} ({userProfile?.role})
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    className="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] border border-rose-200 bg-rose-50 px-3 text-xs font-bold text-rose-700 hover:bg-rose-100 sm:px-3.5 sm:text-sm"
                  >
                    <span>↗</span>
                    <span>Logout</span>
                  </button>
                </div>
              </div>
            </header>

            <div
              key={`${activePage}-${activePage === 'categoryDetails' ? activeCategory : ''}`}
              className="ae-fade-up"
            >
              {activePage === 'dashboard' && (
                <DashboardPage
                  branch={selectedBranch}
                  branchStats={branchStats}
                  statsSyncing={statsSyncing}
                  refreshTrigger={dataVersion}
                  branchFilter={activeBranchFilter}
                  companyName={company.name}
                  isAdmin={isAdmin}
                  pendingApprovalsCount={isAdmin ? pendingApprovalUsers.length : 0}
                  onRefresh={handleRefreshDashboard}
                  onNavigate={(p) => {
                    if (p === 'stock') {
                      setStockFilterCat('');
                      setStockQuickMode('all');
                    } else if (p === 'history') {
                      setHistoryQuickFilter({ type: '', category: '', dateScope: '', payment: '' });
                    }
                    showPage(p);
                  }}
                  onOpenCategory={(cat) => {
                    setActiveCategory(cat);
                    setHistoryQuickFilter({ type: '', category: '', dateScope: '', payment: '' });
                    showPage('categoryDetails');
                  }}
                  onOpenMetricPage={handleOpenDashboardMetric}
                  onEditProduct={isAdmin ? setEditingProduct : undefined}
                  onRestockProduct={(prod) => {
                    setInwardPrefillProduct(prod);
                    showPage('inward');
                  }}
                />
              )}

              {activePage === 'recentTransactions' && (
                <RecentTransactionsPage
                  branch={selectedBranch}
                  branchStats={branchStats}
                  refreshTrigger={dataVersion}
                  branchFilter={activeBranchFilter}
                  isAdmin={isAdmin}
                  onUpdatePaymentStatus={handleUpdatePaymentStatus}
                  onNavigate={(p) => showPage(p)}
                />
              )}

              {activePage === 'stock' && (
                <StockPage
                  branch={selectedBranch}
                  branchStats={branchStats}
                  refreshTrigger={dataVersion}
                  isAdmin={isAdmin}
                  initialCategory={stockFilterCat}
                  initialMode={stockQuickMode}
                  branchFilter={activeBranchFilter}
                  onNavigate={(p) => showPage(p)}
                  onOpenCategory={(cat) => {
                    setActiveCategory(cat);
                    showPage('categoryDetails');
                  }}
                  onRestockProduct={(prod) => {
                    setInwardPrefillProduct(prod);
                    showPage('inward');
                  }}
                  onEditProduct={isAdmin ? setEditingProduct : undefined}
                  onDeleteProduct={confirmDeleteProduct}
                />
              )}

              {activePage === 'categoryDetails' && (
                <CategoryDetailsPage
                  branch={selectedBranch}
                  category={activeCategory}
                  branchStats={branchStats}
                  refreshTrigger={dataVersion}
                  branchFilter={activeBranchFilter}
                  isAdmin={isAdmin}
                  onBackDashboard={() => showPage('dashboard')}
                  onEditProduct={isAdmin ? setEditingProduct : undefined}
                  onOpenTransactions={(mode) => {
                    if (mode === 'STOCK') {
                      setStockFilterCat(activeCategory);
                      setStockQuickMode('all');
                      showPage('stock');
                    } else {
                      setHistoryQuickFilter({
                        type: mode,
                        category: activeCategory,
                        dateScope: '',
                        payment: '',
                      });
                      showPage('history');
                      notify(`${mode === 'IN' ? 'Inward' : 'Outward'} details — ${activeCategory}`);
                    }
                  }}
                />
              )}

              {activePage === 'otherItems' && (
                <OtherItemsPage
                  branch={selectedBranch}
                  refreshTrigger={dataVersion}
                  isAdmin={isAdmin}
                  defaultBranch={defaultEntryBranch}
                  onAddOtherItem={handleAddOtherItem}
                  onEditProduct={isAdmin ? setEditingProduct : undefined}
                  onDeleteProduct={confirmDeleteProduct}
                  onNotify={notify}
                />
              )}

              {activePage === 'inward' && (
                <Suspense fallback={lazyFallback}>
                  <InwardPage
                    isAdmin={isAdmin}
                    defaultBranch={defaultEntryBranch}
                    refreshTrigger={dataVersion}
                    brands={appSettings.products.brands}
                    categoryBrands={appSettings.products.categoryBrands}
                    units={appSettings.products.units}
                    prefillProduct={inwardPrefillProduct}
                    onClearPrefill={() => setInwardPrefillProduct(null)}
                    onSaveInward={handleSaveInward}
                    onBulkResult={(title, lines) => setInfoModal({ open: true, title, lines })}
                    onNotify={notify}
                  />
                </Suspense>
              )}

              {activePage === 'outward' && (
                <Suspense fallback={lazyFallback}>
                  <OutwardPage
                    isAdmin={isAdmin}
                    defaultBranch={defaultEntryBranch}
                    refreshTrigger={dataVersion}
                    onSaveOutward={handleSaveOutward}
                    onSaveOutwardBatch={handleSaveOutwardBatch}
                    onBulkResult={(title, lines) => setInfoModal({ open: true, title, lines })}
                    onNotify={notify}
                  />
                </Suspense>
              )}

              {activePage === 'history' && (
                <Suspense fallback={lazyFallback}>
                  <HistoryPage
                    branch={selectedBranch}
                    refreshTrigger={dataVersion}
                    isAdmin={isAdmin}
                    quickFilter={historyQuickFilter}
                    onChangeQuickFilter={setHistoryQuickFilter}
                    onClearQuickFilter={() =>
                      setHistoryQuickFilter({ type: '', category: '', dateScope: '', payment: '' })
                    }
                    onBackDashboard={() => showPage('dashboard')}
                    onUpdatePaymentStatus={handleUpdatePaymentStatus}
                    onEditProductById={
                      isAdmin
                        ? (productId) => {
                            void getProductById(productId)
                              .then((target) => {
                                if (target) setEditingProduct(target);
                                else notify('This product was already deleted from inventory');
                              })
                              .catch(() => {
                                notify('Could not load product details');
                              });
                          }
                        : undefined
                    }
                    onDeleteHistory={confirmDeleteHistory}
                  />
                </Suspense>
              )}

              {activePage === 'reports' && (
                <Suspense fallback={lazyFallback}>
                  <ReportsPage
                    branch={selectedBranch}
                    branchStats={branchStats}
                    refreshTrigger={dataVersion}
                    branchFilter={activeBranchFilter}
                    onNotify={notify}
                  />
                </Suspense>
              )}

              {activePage === 'vendors' && (
                <Suspense fallback={lazyFallback}>
                  <VendorsPage
                    branch={selectedBranch}
                    refreshTrigger={dataVersion}
                    isAdmin={isAdmin}
                    defaultBranch={defaultEntryBranch}
                    onAddVendor={handleAddVendor}
                    onDeleteVendor={confirmDeleteVendor}
                    onNotify={notify}
                  />
                </Suspense>
              )}

              {activePage === 'quotation' && isAdmin && (
                <Suspense fallback={lazyFallback}>
                  <QuotationPage
                    company={company}
                    isAdmin={isAdmin}
                    defaultBranch={defaultEntryBranch}
                    onNotify={notify}
                  />
                </Suspense>
              )}

              {activePage === 'export' && (
                <Suspense fallback={lazyFallback}>
                  <ExportPage
                    branch={selectedBranch}
                    branchStats={branchStats}
                    refreshTrigger={dataVersion}
                    users={users}
                    company={company}
                    adminMobile={company.adminMobile || userProfile?.mobile || ''}
                    isAdmin={isAdmin}
                    branchFilter={activeBranchFilter}
                    syncingLegacy={statsSyncing}
                    onSyncLegacyData={handleSyncLegacyData}
                    onRestoreBackup={handleRestoreBackup}
                    onNotify={notify}
                  />
                </Suspense>
              )}

              {activePage === 'profile' && (
                <Suspense fallback={lazyFallback}>
                  <ProfilePage
                    company={company}
                    isAdmin={isAdmin}
                    userEmail={userProfile?.email || firebaseUser?.email || ''}
                    hasPasswordProvider={hasPasswordProvider}
                    onSaveProfile={handleSaveCompanyProfile}
                    onSetOrUpdatePassword={handleSetOrUpdatePassword}
                    onSendResetEmail={handleSendOwnPasswordReset}
                    onNotify={notify}
                  />
                </Suspense>
              )}

              {activePage === 'approvals' && isAdmin && firebaseUser && (
                <Suspense fallback={lazyFallback}>
                  <PendingApprovalsPage
                    users={users}
                    currentAdminUid={firebaseUser.uid}
                    isPrimaryAdmin={isPrimaryAdminUser}
                    onApproveUser={handleApproveUser}
                    onRejectUser={confirmRejectUser}
                    onDeleteUserRequest={confirmDeleteUserRequest}
                    onChangeUserRole={confirmChangeUserRole}
                    onRefreshUsers={handleRefreshUsers}
                  />
                </Suspense>
              )}

              {activePage === 'settings' && userProfile && (
                <Suspense fallback={lazyFallback}>
                  <SettingsModule
                    company={company}
                    settings={appSettings}
                    currentUser={userProfile}
                    users={users}
                    branch={selectedBranch}
                    isAdmin={isAdmin}
                    isPrimaryAdmin={isPrimaryAdminUser}
                    hasPasswordProvider={hasPasswordProvider}
                    onSaveCompanyProfile={handleSaveCompanyProfile}
                    onSaveAdminDetails={handleSaveAdminDetails}
                    onSetOrUpdatePassword={handleSetOrUpdatePassword}
                    onSendResetEmail={handleSendOwnPasswordReset}
                    onRefreshUsers={handleRefreshUsers}
                    onRestoreBackup={(snapshot) =>
                      handleRestoreBackup(snapshot as BackupSnapshot, 'merge')
                    }
                    onRefreshAfterImport={bumpDataVersion}
                    onNotify={notify}
                  />
                </Suspense>
              )}
            </div>

            <div className="mt-5 text-xs text-[#8792a1]">
              Ajeet Electronics SM · Data is securely synced in Firebase Cloud Firestore.
            </div>
          </main>
        </div>
      )}

      <WelcomeSplash visible={splashVisible} onComplete={() => setSplashVisible(false)} />
      {branchSwitchConfirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="branch-switch-title"
          className="fixed inset-0 z-[100000] flex items-center justify-center bg-[#0b131f]/45 p-4 backdrop-blur-md"
          onClick={() => setBranchSwitchConfirmOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-[#dce4f0] bg-white p-6 text-center shadow-[0_24px_60px_rgba(11,19,31,0.28)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-3.5 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#eef5ff] text-xl font-black text-[#1d4ed8]">
              ⇄
            </div>
            <h3
              id="branch-switch-title"
              className="m-0 text-base font-extrabold text-[#111c2b] sm:text-lg"
            >
              Are you sure you want to switch to another branch?
            </h3>
            <p className="mt-2 text-xs font-medium text-[#64748b]">
              Switching from{' '}
              <span className="font-bold text-[#1e293b]">
                {getBranchShortLabel(selectedBranch)}
              </span>{' '}
              to{' '}
              <span className="font-bold text-[#1e3a8a]">
                {selectedBranch === 'gursahaiganj' ? 'Kanpur' : 'Gursahaiganj'}
              </span>
            </p>
            <div className="mt-5 grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  const nextBranch: BranchId =
                    selectedBranch === 'gursahaiganj' ? 'kanpur' : 'gursahaiganj';
                  setBranchSwitchConfirmOpen(false);
                  setSelectedBranch(nextBranch);
                  bumpDataVersion();
                  notify(`Switched to ${getBranchShortLabel(nextBranch)}`);
                }}
                className="rounded-xl bg-[#0f2444] py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#1a3866]"
              >
                Yes
              </button>
              <button
                type="button"
                onClick={() => setBranchSwitchConfirmOpen(false)}
                className="rounded-xl border border-[#d6dfe9] bg-white py-2.5 text-sm font-bold text-[#334155] transition hover:bg-[#f8fafc]"
              >
                No
              </button>
            </div>
          </div>
        </div>
      )}
      <ConfirmModal state={confirmState} onClose={() => setConfirmState(null)} />
      <InfoModal state={infoModal} onClose={() => setInfoModal(null)} />
      <EditProductModal
        product={editingProduct}
        onClose={() => setEditingProduct(null)}
        onSave={handleUpdateProduct}
        onNotify={notify}
      />

      {idleCountdownSec !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Inactivity logout countdown"
          className="fixed inset-0 z-[100003] flex items-center justify-center bg-[#0b131f]/55 p-4 backdrop-blur-md"
        >
          <div className="w-full max-w-xs rounded-2xl border border-[#dce4f0] bg-white p-6 text-center shadow-[0_24px_60px_rgba(11,19,31,0.38)]">
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-2xl font-black text-amber-700">
              ⏱
            </div>
            <h3 className="m-0 text-base font-extrabold text-[#111c2b]">Session Idle</h3>
            <p className="mt-1.5 text-xs font-medium text-[#64748b]">
              No activity detected. Auto-logout in
            </p>
            <div className="mt-3 text-4xl font-black tracking-tight tabular-nums text-[#be123c]">
              {`${String(Math.floor(idleCountdownSec / 60)).padStart(2, '0')}:${String(
                idleCountdownSec % 60
              ).padStart(2, '0')}`}
            </div>
            <p className="mt-3 text-[11px] font-semibold text-[#475569]">
              Move mouse, tap screen, or press any key to stay logged in.
            </p>
          </div>
        </div>
      )}

      <OfflineIndicator />

      {toastMsg && (
        <div
          key={toastMsg}
          role="status"
          aria-live="polite"
          className="ae-toast-enter fixed bottom-4 right-4 z-[100002] max-w-[min(92vw,440px)] rounded-xl bg-[#172433] px-4 py-3 text-sm font-bold text-white shadow-2xl"
        >
          {toastMsg}
        </div>
      )}
    </ErrorBoundary>
  );
}

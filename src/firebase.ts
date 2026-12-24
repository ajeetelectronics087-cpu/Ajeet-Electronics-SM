import { initializeApp } from 'firebase/app';
import {
  browserSessionPersistence,
  getAuth,
  GoogleAuthProvider,
  setPersistence,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
void setPersistence(auth, browserSessionPersistence).catch(() => {});
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

export function formatFirebaseAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';

  switch (code) {
    case 'auth/operation-not-allowed':
      return 'Sign-in method enabled nahi hai. Firebase Console → Authentication → Sign-in method me Email/Password aur Phone dono enable karein.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email or password. Please check your credentials or use Forgot Password.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Please sign in or use Forgot Password.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a minute and try again.';
    case 'auth/requires-recent-login':
      return 'Please sign out and sign in again, then retry updating your password.';
    case 'auth/provider-already-linked':
      return 'A password is already linked to this account.';
    case 'auth/credential-already-in-use':
      return 'This credential is already associated with another account.';
    case 'auth/network-request-failed':
      return 'Network error. Check your internet connection and try again.';
    case 'auth/billing-not-enabled':
      return 'SMS OTP ke liye Firebase Console me Blaze plan ya Test Phone Number zaroori hai. Aap abhi Email Verification option se bhi account create kar sakte hain.';
    case 'auth/invalid-phone-number':
      return 'Valid 10-digit mobile number enter karein.';
    case 'auth/invalid-verification-code':
      return 'Galat OTP code. Kripya SMS me aaya sahi 6-digit OTP enter karein.';
    case 'auth/code-expired':
      return 'OTP expire ho gaya hai. Dubara "Send SMS OTP" par click karein.';
    case 'auth/captcha-check-failed':
    case 'auth/missing-recaptcha-token':
      return 'reCAPTCHA security check fail ho gaya. Page refresh karke dubara try karein.';
    case 'auth/quota-exceeded':
      return 'SMS OTP daily limit poori ho gayi hai. Kripya Email Verification option ka use karein.';
    default:
      return err instanceof Error ? err.message : 'Authentication request failed. Please try again.';
  }
}

export function formatFirestoreWriteError(err: unknown): string {
  let rawMsg = '';
  let pathHint = '';
  let opHint = '';
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';

  if (err instanceof Error) {
    rawMsg = err.message || '';
  } else if (typeof err === 'string') {
    rawMsg = err;
  } else {
    rawMsg = String(err ?? '');
  }

  // Unwrap structured FirestoreErrorInfo JSON thrown by handleFirestoreError
  if (rawMsg.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(rawMsg) as Partial<FirestoreErrorInfo>;
      if (parsed && typeof parsed.error === 'string' && parsed.error) {
        rawMsg = parsed.error;
      }
      if (parsed && typeof parsed.path === 'string' && parsed.path) {
        pathHint = parsed.path;
      }
      if (parsed && typeof parsed.operationType === 'string' && parsed.operationType) {
        opHint = parsed.operationType;
      }
    } catch {
      // Keep original message if not valid JSON
    }
  }

  const lower = `${code} ${rawMsg}`.toLowerCase();
  if (lower.includes('permission-denied') || lower.includes('insufficient permissions')) {
    const targetInfo = pathHint ? ` [${opHint ? `${opHint}: ` : ''}${pathHint}]` : '';
    return `Save rejected by Firestore permissions${targetInfo}. Please verify your account status, refresh, or contact Admin.`;
  }
  if (lower.includes('resource-exhausted') || lower.includes('quota exceeded')) {
    return 'Database quota limit reached temporarily. Please wait a moment and try again.';
  }
  if (lower.includes('failed-precondition') || lower.includes('requires an index')) {
    return 'Database index/precondition check failed. Please refresh the page and try again.';
  }
  if (
    lower.includes('unavailable') ||
    lower.includes('client is offline') ||
    lower.includes('network')
  ) {
    return 'Cloud database unreachable right now. Check your internet connection and try again.';
  }

  return rawMsg || 'Could not save record. Please try again.';
}

void testConnection();

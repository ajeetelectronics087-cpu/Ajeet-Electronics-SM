import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { PRIMARY_ADMIN_EMAIL } from '../types/inventory';

const TRUSTED_ADMIN_EMAILS = new Set([
  PRIMARY_ADMIN_EMAIL.toLowerCase(),
  'ajeetelectronics87@gmail.com',
]);

export function isTrustedAdminEmail(email: string): boolean {
  return TRUSTED_ADMIN_EMAILS.has(email.trim().toLowerCase());
}

/**
 * Computes a lowercase 64-character SHA-256 hex digest for an email address.
 * Used as the Firestore doc ID in `reset_lookup/{emailHash}` so no raw emails are exposed.
 */
export async function hashEmailForResetLookup(email: string): Promise<string> {
  const clean = email.trim().toLowerCase();
  const bytes = new TextEncoder().encode(clean);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function syncResetLookupRecord(
  uid: string,
  email: string,
  active: boolean
): Promise<void> {
  const cleanEmail = email.trim().toLowerCase();
  if (!uid || !cleanEmail.includes('@')) return;
  try {
    const hash = await hashEmailForResetLookup(cleanEmail);
    await setDoc(doc(db, 'reset_lookup', hash), {
      active: Boolean(active),
      uid,
    });
  } catch {
    // Non-blocking background sync
  }
}

export async function isEmailRegisteredForReset(email: string): Promise<boolean> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) return false;
  if (isTrustedAdminEmail(cleanEmail)) return true;

  try {
    const hash = await hashEmailForResetLookup(cleanEmail);
    const snap = await getDoc(doc(db, 'reset_lookup', hash));
    return snap.exists() && snap.data()?.active === true;
  } catch {
    return false;
  }
}

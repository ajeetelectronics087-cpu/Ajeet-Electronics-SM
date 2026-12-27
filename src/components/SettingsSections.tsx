import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  DatabaseBackup,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  History,
  KeyRound,
  MonitorSmartphone,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import {
  BLUEPRINT_LIMITS,
  BranchId,
  CATEGORIES,
  CompanyProfile,
  PRIMARY_ADMIN_EMAIL,
  ProductCategory,
  UserPermissions,
  UserProfile,
  UserRole,
  clampStr,
  formatFirestoreDate,
  isSyntheticMobileEmail,
} from '../types/inventory';
import {
  ActivityAction,
  ActivityLogEntry,
  AppSettings,
  DEFAULT_ROLE_PERMISSIONS,
  DamagedStockEntry,
  LoginHistoryEntry,
  UserSessionEntry,
  resolveUserPermissions,
} from '../types/settings';
import {
  ParsedImportProduct,
  clearAllActivityLogs,
  createDamagedStockEntry,
  createUserByAdmin,
  deleteActivityLogEntry,
  deleteDamagedStockEntry,
  deleteUserRecordByAdmin,
  downloadFullFirestoreBackupJson,
  exportProductsToExcel,
  exportStockHistoryToExcel,
  exportTransactionsToExcel,
  fetchActivityLogs,
  fetchActiveSessions,
  fetchDamagedStock,
  fetchLoginHistory,
  getOrCreateLocalSessionId,
  importProductsSkipDuplicates,
  logActivity,
  parseProductImportFile,
  pruneExpiredLoginHistory,
  resetMobileUserPasswordByAdmin,
  sendUserPasswordReset,
  terminateUserSession,
  updateDamagedStockStatus,
  updateUserByAdmin,
} from '../services/settingsService';
import { formatFirestoreWriteError } from '../firebase';
import { AccountPasswordCard } from './AdminPages';

// ---------------------------------------------------------------------------
// Shared Settings UI Primitives (matches existing Navy Blue & Light ERP theme)
// ---------------------------------------------------------------------------
export const ToggleSwitch: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
}> = ({ checked, onChange, label, description, disabled }) => (
  <div className="flex items-start justify-between gap-4 rounded-xl border border-[#e6ecf2] bg-[#fcfdff] px-4 py-3">
    <div className="min-w-0">
      <div className="text-sm font-bold text-[#1e293b]">{label}</div>
      {description && <p className="mt-0.5 text-xs text-[#64748b]">{description}</p>}
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:opacity-50 ${
        checked ? 'bg-[#347ee8]' : 'bg-slate-300'
      }`}
    >
      <span
        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
          checked ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </button>
  </div>
);

export const SaveBar: React.FC<{
  dirty: boolean;
  saving: boolean;
  onSave: () => void;
  onCancel: () => void;
  saveLabel?: string;
}> = ({ dirty, saving, onSave, onCancel, saveLabel = 'Save Changes' }) => (
  <div className="mt-5 flex flex-wrap items-center justify-end gap-2.5 border-t border-[#e9eef4] pt-4">
    <button
      type="button"
      onClick={onCancel}
      disabled={saving || !dirty}
      className="rounded-[10px] border border-[#dce3eb] bg-white px-4 py-2 text-sm font-bold text-[#475569] transition hover:bg-[#f1f5f9] disabled:opacity-50"
    >
      Cancel
    </button>
    <button
      type="button"
      onClick={onSave}
      disabled={saving}
      className="inline-flex items-center gap-2 rounded-[10px] bg-[#1b3044] px-4 py-2 text-sm font-bold text-white shadow-sm transition hover:bg-[#284d6c] disabled:opacity-60"
    >
      {saving && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
      <span>{saving ? 'Saving…' : saveLabel}</span>
    </button>
  </div>
);

const InlineConfirmDialog: React.FC<{
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}> = ({ open, title, description, confirmLabel, danger = true, busy, onConfirm, onClose }) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[100000] grid place-items-center bg-[#0b131f]/60 p-4 backdrop-blur-[2px]">
      <div className="w-full max-w-md rounded-2xl border border-[#e2e8f0] bg-white p-5 shadow-2xl">
        <div className="flex items-start gap-3">
          <div
            className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${
              danger ? 'bg-rose-50 text-rose-600' : 'bg-blue-50 text-[#347ee8]'
            }`}
          >
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-base font-extrabold text-[#1e293b]">{title}</h3>
            <p className="mt-1 text-xs leading-relaxed text-[#64748b]">{description}</p>
          </div>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="rounded-[10px] border border-[#dce3eb] bg-white px-4 py-2 text-xs font-bold text-[#475569] hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`inline-flex items-center gap-1.5 rounded-[10px] px-4 py-2 text-xs font-bold text-white shadow-sm disabled:opacity-60 ${
              danger ? 'bg-rose-600 hover:bg-rose-700' : 'bg-[#347ee8] hover:bg-[#2563eb]'
            }`}
          >
            {busy && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
            <span>{busy ? 'Please wait…' : confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

const PERMISSION_LABELS: { key: keyof UserPermissions; label: string }[] = [
  { key: 'canAddInward', label: 'Stock Inward' },
  { key: 'canAddOutward', label: 'Stock Outward' },
  { key: 'canEditProducts', label: 'Edit Products' },
  { key: 'canDeleteProducts', label: 'Delete Products' },
  { key: 'canAdjustStock', label: 'Adjust Stock' },
  { key: 'canViewReports', label: 'View Reports' },
  { key: 'canManageVendors', label: 'Manage Vendors' },
  { key: 'canExportData', label: 'Export Data' },
];

// ---------------------------------------------------------------------------
// 1. User Management Section (Admin Only)
// ---------------------------------------------------------------------------
export const UserManagementSection: React.FC<{
  users: UserProfile[];
  currentUser: UserProfile;
  isPrimaryAdmin: boolean;
  branch: BranchId;
  onRefreshUsers: () => Promise<void>;
  onNotify: (msg: string) => void;
}> = ({ users, currentUser, isPrimaryAdmin, branch, onRefreshUsers, onNotify }) => {
  const [search, setSearch] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [busy, setBusy] = useState(false);

  // Add User state
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newMobile, setNewMobile] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [newRole, setNewRole] = useState<UserRole>('Staff');
  const [newPerms, setNewPerms] = useState<UserPermissions>({ ...DEFAULT_ROLE_PERMISSIONS.Staff });

  // Edit User modal state
  const [editing, setEditing] = useState<UserProfile | null>(null);
  const [editName, setEditName] = useState('');
  const [editMobile, setEditMobile] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('Staff');
  const [editDisabled, setEditDisabled] = useState(false);
  const [editPerms, setEditPerms] = useState<UserPermissions>({ ...DEFAULT_ROLE_PERMISSIONS.Staff });

  // Admin Set Password modal (mobile-only Staff/Manager accounts)
  const [passwordTarget, setPasswordTarget] = useState<UserProfile | null>(null);
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<UserProfile | null>(null);

  const actor = {
    uid: currentUser.uid,
    name: currentUser.name || currentUser.email,
    email: currentUser.email,
    role: currentUser.role,
  };

  const filtered = users.filter((u) => {
    if (u.replacedByUid) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return [u.name, u.email, u.mobile, u.role, u.status].join(' ').toLowerCase().includes(q);
  });

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefreshUsers();
    } finally {
      setRefreshing(false);
    }
  };

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== newPassword.trim()) {
      onNotify('Password ke start ya end me extra space hai. Please remove extra spaces.');
      return;
    }
    setBusy(true);
    try {
      const created = await createUserByAdmin({
        name: newName,
        email: newEmail,
        mobile: newMobile,
        password: newPassword,
        role: newRole,
        permissions: newPerms,
      });
      const userIdentifier = created.email || created.mobile || 'mobile-only';
      await logActivity({
        actor,
        action: 'User Created',
        productName: `${created.name} (${userIdentifier})`,
        previousValue: 'None',
        updatedValue: `Role: ${created.role}, Active`,
        branch,
      });
      const hadRealEmail = Boolean(created.email && !isSyntheticMobileEmail(created.email));
      setNewName('');
      setNewEmail('');
      setNewMobile('');
      setNewPassword('');
      setShowNewPassword(false);
      setNewRole('Staff');
      setNewPerms({ ...DEFAULT_ROLE_PERMISSIONS.Staff });
      setShowAddForm(false);
      await onRefreshUsers();
      onNotify(
        hadRealEmail
          ? `User ${created.name} created successfully. Verification email sent.`
          : `User ${created.name} created! Login mobile number (${created.mobile}) aur password se hoga.`
      );
    } catch (err) {
      onNotify(formatFirestoreWriteError(err));
    } finally {
      setBusy(false);
    }
  };

  const openSetPassword = (u: UserProfile) => {
    setPasswordTarget(u);
    setResetNewPassword('');
    setResetConfirmPassword('');
    setShowResetPassword(false);
  };

  const handleSaveMobilePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordTarget) return;
    if (resetNewPassword.length < 6) {
      onNotify('New password must be at least 6 characters.');
      return;
    }
    if (resetNewPassword !== resetConfirmPassword) {
      onNotify('Passwords do not match. Please re-enter carefully.');
      return;
    }
    if (resetNewPassword !== resetNewPassword.trim()) {
      onNotify('Remove leading or trailing spaces from the password.');
      return;
    }
    setBusy(true);
    try {
      const updated = await resetMobileUserPasswordByAdmin({
        target: passwordTarget,
        newPassword: resetNewPassword,
      });
      await logActivity({
        actor,
        action: 'User Updated',
        productName: `${updated.name} (${updated.mobile})`,
        previousValue: 'Old mobile credential',
        updatedValue: 'Password reset by Admin (old sessions revoked)',
        branch,
      });
      setPasswordTarget(null);
      setResetNewPassword('');
      setResetConfirmPassword('');
      await onRefreshUsers();
      onNotify(
        `Password updated for ${updated.name} (${updated.mobile})! Ab naye password se login turant chalega.`
      );
    } catch (err) {
      onNotify(formatFirestoreWriteError(err));
    } finally {
      setBusy(false);
    }
  };

  const openEdit = (u: UserProfile) => {
    setEditing(u);
    setEditName(u.name || '');
    setEditMobile(u.mobile || '');
    setEditRole(u.role || 'Staff');
    setEditDisabled(Boolean(u.disabled) || u.status === 'rejected');
    setEditPerms(resolveUserPermissions(u.role || 'Staff', u.permissions));
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const isTargetPrimary =
      editing.email.toLowerCase() === PRIMARY_ADMIN_EMAIL.toLowerCase() ||
      editing.email.toLowerCase() === 'ajeetelectronics87@gmail.com';
    if (!isPrimaryAdmin && editing.role === 'Admin' && editRole !== 'Admin') {
      onNotify('Only Primary Admin can demote an Admin account.');
      return;
    }
    setBusy(true);
    try {
      await updateUserByAdmin({
        target: editing,
        name: editName,
        mobile: editMobile,
        role: editRole,
        disabled: editDisabled,
        permissions: editPerms,
        isPrimaryAdminTarget: isTargetPrimary,
      });
      await logActivity({
        actor,
        action: editing.role !== editRole ? 'Role Changed' : 'User Updated',
        productName: `${editName} (${editing.email})`,
        previousValue: `Role: ${editing.role}, Disabled: ${Boolean(editing.disabled)}`,
        updatedValue: `Role: ${isTargetPrimary ? 'Admin' : editRole}, Disabled: ${isTargetPrimary ? false : editDisabled}`,
        branch,
      });
      setEditing(null);
      await onRefreshUsers();
      onNotify(`Updated user ${editName}`);
    } catch (err) {
      onNotify(formatFirestoreWriteError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleToggleActive = async (u: UserProfile) => {
    const isTargetPrimary =
      u.uid === currentUser.uid ||
      u.email.toLowerCase() === PRIMARY_ADMIN_EMAIL.toLowerCase() ||
      u.email.toLowerCase() === 'ajeetelectronics87@gmail.com';
    if (isTargetPrimary) {
      onNotify('Primary Admin account cannot be deactivated.');
      return;
    }
    const nextDisabled = !Boolean(u.disabled) && u.approved;
    setBusy(true);
    try {
      await updateUserByAdmin({
        target: u,
        name: u.name,
        mobile: u.mobile,
        role: u.role,
        disabled: nextDisabled,
        permissions: resolveUserPermissions(u.role, u.permissions),
        isPrimaryAdminTarget: false,
      });
      await logActivity({
        actor,
        action: 'User Updated',
        productName: `${u.name} (${u.email})`,
        previousValue: u.disabled ? 'Inactive' : 'Active',
        updatedValue: nextDisabled ? 'Inactive' : 'Active',
        branch,
      });
      await onRefreshUsers();
      onNotify(`${u.name} ${nextDisabled ? 'deactivated' : 'activated'}`);
    } catch (err) {
      onNotify(formatFirestoreWriteError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleResetPassword = async (u: UserProfile) => {
    try {
      await sendUserPasswordReset(u.email);
      onNotify(`Password reset email sent to ${u.email}`);
    } catch (err) {
      onNotify(formatFirestoreWriteError(err));
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await deleteUserRecordByAdmin(deleteTarget);
      await logActivity({
        actor,
        action: 'User Deleted',
        productName: `${deleteTarget.name} (${deleteTarget.email})`,
        previousValue: `Role: ${deleteTarget.role}`,
        updatedValue: 'Deleted from Firestore',
        branch,
      });
      setDeleteTarget(null);
      await onRefreshUsers();
      onNotify('User profile removed. Note: delete Auth login from Firebase Console if needed.');
    } catch (err) {
      onNotify(formatFirestoreWriteError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search users by name, email, role..."
            className="w-full rounded-[11px] border border-[#dfe5ed] bg-white px-3.5 py-2 text-sm focus:border-[#347ee8] focus:outline-none"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-[10px] border border-[#dce3eb] bg-[#eef2fa] px-3.5 py-2 text-xs font-bold text-[#29384b] hover:bg-[#e2e9f7]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-[10px] bg-[#347ee8] px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-[#2563eb]"
          >
            <UserPlus className="h-3.5 w-3.5" />
            {showAddForm ? 'Close Form' : 'Add New User'}
          </button>
        </div>
      </div>

      {showAddForm && (
        <form
          onSubmit={handleAddUser}
          className="rounded-2xl border border-[#cfe0f7] bg-[#f4f8ff] p-4 space-y-3.5"
        >
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-extrabold text-[#1b3044]">Create New User Account</h4>
            <button type="button" onClick={() => setShowAddForm(false)} className="text-slate-400 hover:text-slate-600">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <input
              required
              maxLength={BLUEPRINT_LIMITS.NAME_MAX}
              placeholder="Full Name *"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="rounded-[10px] border border-[#dfe5ed] bg-white px-3 py-2 text-sm"
            />
            <input
              type="email"
              maxLength={BLUEPRINT_LIMITS.EMAIL_MAX}
              placeholder="Email Address (optional)"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              className="rounded-[10px] border border-[#dfe5ed] bg-white px-3 py-2 text-sm"
            />
            <input
              required={!newEmail.trim()}
              type="tel"
              inputMode="numeric"
              maxLength={10}
              placeholder={newEmail.trim() ? '10-digit Mobile (optional)' : '10-digit Mobile Number *'}
              value={newMobile}
              onChange={(e) => setNewMobile(e.target.value.replace(/\D/g, '').slice(0, 10))}
              className="rounded-[10px] border border-[#dfe5ed] bg-white px-3 py-2 text-sm"
            />
            <div className="relative">
              <input
                required
                type={showNewPassword ? 'text' : 'password'}
                minLength={6}
                placeholder="Initial Password (min 6 chars) *"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full rounded-[10px] border border-[#dfe5ed] bg-white px-3 py-2 pr-10 text-sm"
              />
              <button
                type="button"
                onClick={() => setShowNewPassword((v) => !v)}
                aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              >
                {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <select
              value={newRole}
              onChange={(e) => {
                const r = e.target.value as UserRole;
                setNewRole(r);
                setNewPerms({ ...DEFAULT_ROLE_PERMISSIONS[r] });
              }}
              className="rounded-[10px] border border-[#dfe5ed] bg-white px-3 py-2 text-sm font-semibold"
            >
              <option value="Staff">Role: Staff</option>
              <option value="Manager">Role: Manager</option>
              <option value="Admin">Role: Admin</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <div className="text-xs font-bold text-[#475569]">Permissions</div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {PERMISSION_LABELS.map((p) => (
                <label
                  key={p.key}
                  className="flex cursor-pointer items-center gap-2 rounded-lg border border-[#dce3eb] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#334155]"
                >
                  <input
                    type="checkbox"
                    checked={newRole === 'Admin' ? true : newPerms[p.key]}
                    disabled={newRole === 'Admin'}
                    onChange={(e) =>
                      setNewPerms((prev) => ({ ...prev, [p.key]: e.target.checked }))
                    }
                  />
                  <span>{p.label}</span>
                </label>
              ))}
            </div>
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px] text-[#475569]">
            <span>Uses Firebase Authentication securely. Password is never saved in plain text.</span>
            <button
              type="submit"
              disabled={busy}
              className="rounded-[10px] bg-[#1b3044] px-4 py-2 text-xs font-bold text-white hover:bg-[#284d6c] disabled:opacity-60"
            >
              {busy ? 'Creating…' : 'Create User'}
            </button>
          </div>
        </form>
      )}

      <div className="overflow-x-auto rounded-xl border border-[#e6ecf2]">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="bg-[#f4f7fb] text-xs font-bold uppercase tracking-wide text-[#5b697a]">
            <tr>
              <th className="px-4 py-3">User</th>
              <th className="px-4 py-3">Mobile</th>
              <th className="px-4 py-3">Role</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#edf2f7]">
            {filtered.map((u) => {
              const isPrimaryTarget =
                u.email.toLowerCase() === PRIMARY_ADMIN_EMAIL.toLowerCase() ||
                u.email.toLowerCase() === 'ajeetelectronics87@gmail.com';
              const isSelf = u.uid === currentUser.uid;
              const active = u.approved && u.status === 'approved' && !u.disabled;
              return (
                <tr key={u.uid} className="hover:bg-[#f9fbfd]">
                  <td className="px-4 py-3">
                    <div className="font-bold text-[#1e293b]">{u.name || 'Unnamed'}</div>
                    <div className="text-xs text-[#64748b]">
                      {u.email && !isSyntheticMobileEmail(u.email)
                        ? u.email
                        : 'Mobile login only (no email)'}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-[#475569]">{u.mobile || '-'}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-block rounded-md px-2 py-0.5 text-xs font-bold ${
                        u.role === 'Admin'
                          ? 'bg-[#1b3044] text-white'
                          : u.role === 'Manager'
                            ? 'bg-blue-100 text-blue-800'
                            : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {u.role}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-block rounded-md px-2 py-0.5 text-xs font-bold ${
                        active
                          ? 'bg-emerald-50 text-emerald-700'
                          : u.status === 'pending'
                            ? 'bg-amber-50 text-amber-700'
                            : 'bg-rose-50 text-rose-700'
                      }`}
                    >
                      {active ? 'Active' : u.status === 'pending' ? 'Pending' : 'Inactive'}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEdit(u)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#dce3eb] bg-white px-2.5 py-1.5 text-xs font-bold text-[#334155] hover:bg-slate-50"
                      >
                        <Pencil className="h-3 w-3" /> Edit
                      </button>
                      {u.email && !isSyntheticMobileEmail(u.email) ? (
                        <button
                          type="button"
                          onClick={() => handleResetPassword(u)}
                          title="Send Firebase password reset email"
                          className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-100"
                        >
                          <KeyRound className="h-3 w-3" /> Reset
                        </button>
                      ) : (
                        !isPrimaryTarget &&
                        !isSelf &&
                        u.role !== 'Admin' && (
                          <button
                            type="button"
                            onClick={() => openSetPassword(u)}
                            title="Set a new login password directly for this mobile user"
                            className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-100"
                          >
                            <KeyRound className="h-3 w-3" /> Set Password
                          </button>
                        )
                      )}
                      {!isPrimaryTarget && !isSelf && (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleToggleActive(u)}
                            className={`rounded-lg px-2.5 py-1.5 text-xs font-bold ${
                              active
                                ? 'border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                                : 'border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                            }`}
                          >
                            {active ? 'Deactivate' : 'Activate'}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setDeleteTarget(u)}
                            className="inline-flex items-center rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-xs text-[#64748b]">
                  No users found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Edit User Modal */}
      {editing && (
        <div className="fixed inset-0 z-[99999] grid place-items-center bg-[#0b131f]/60 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-lg rounded-2xl border border-[#e2e8f0] bg-white p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-[#1e293b]">
                Edit User · {editing.email}
              </h3>
              <button type="button" onClick={() => setEditing(null)} className="text-slate-400 hover:text-slate-600">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold text-[#475569]">Display Name</label>
                <input
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full rounded-[10px] border border-[#dfe5ed] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#475569]">Mobile</label>
                <input
                  type="tel"
                  maxLength={10}
                  value={editMobile}
                  onChange={(e) => setEditMobile(e.target.value.replace(/\D/g, '').slice(0, 10))}
                  className="w-full rounded-[10px] border border-[#dfe5ed] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#475569]">Role</label>
                <select
                  value={editRole}
                  disabled={
                    editing.email.toLowerCase() === PRIMARY_ADMIN_EMAIL.toLowerCase() ||
                    editing.email.toLowerCase() === 'ajeetelectronics87@gmail.com'
                  }
                  onChange={(e) => {
                    const r = e.target.value as UserRole;
                    setEditRole(r);
                    setEditPerms({ ...DEFAULT_ROLE_PERMISSIONS[r] });
                  }}
                  className="w-full rounded-[10px] border border-[#dfe5ed] px-3 py-2 text-sm font-semibold disabled:bg-slate-50"
                >
                  <option value="Staff">Staff</option>
                  <option value="Manager">Manager</option>
                  <option value="Admin">Admin</option>
                </select>
              </div>
              <div className="flex items-end pb-1">
                <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-[#334155]">
                  <input
                    type="checkbox"
                    checked={!editDisabled}
                    disabled={
                      editing.uid === currentUser.uid ||
                      editing.email.toLowerCase() === PRIMARY_ADMIN_EMAIL.toLowerCase()
                    }
                    onChange={(e) => setEditDisabled(!e.target.checked)}
                  />
                  Account Active
                </label>
              </div>
            </div>
            <div>
              <div className="mb-1.5 text-xs font-bold text-[#475569]">Module Permissions</div>
              <div className="grid grid-cols-2 gap-2">
                {PERMISSION_LABELS.map((p) => (
                  <label
                    key={p.key}
                    className="flex cursor-pointer items-center gap-2 rounded-lg border border-[#e2e8f0] bg-[#f8fafc] px-2.5 py-2 text-xs font-semibold text-[#334155]"
                  >
                    <input
                      type="checkbox"
                      checked={editRole === 'Admin' ? true : editPerms[p.key]}
                      disabled={editRole === 'Admin'}
                      onChange={(e) =>
                        setEditPerms((prev) => ({ ...prev, [p.key]: e.target.checked }))
                      }
                    />
                    <span>{p.label}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#e9eef4]">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="rounded-[10px] border border-[#dce3eb] px-4 py-2 text-xs font-bold text-[#475569]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-[10px] bg-[#1b3044] px-4 py-2 text-xs font-bold text-white hover:bg-[#284d6c] disabled:opacity-60"
              >
                {busy ? 'Saving…' : 'Save User'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Admin Set Password Modal (Mobile-only Staff / Manager accounts) */}
      {passwordTarget && (
        <div className="fixed inset-0 z-[99999] grid place-items-center bg-[#0b131f]/60 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={handleSaveMobilePassword}
            className="w-full max-w-md rounded-2xl border border-[#e2e8f0] bg-white p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold text-[#1e293b]">Set New Staff Password</h3>
                <p className="mt-0.5 text-xs text-[#64748b]">
                  {passwordTarget.name} · Mobile:{' '}
                  <span className="font-bold text-[#1e293b]">{passwordTarget.mobile || '—'}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPasswordTarget(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="rounded-xl border border-blue-100 bg-blue-50/70 px-3 py-2 text-[11px] leading-relaxed text-blue-900">
              Yeh action is mobile number ke liye naya Firebase Auth password set karega aur purane
              sessions ko automatically log out kar dega. Password kabhi plain text me save nahi
              hota.
            </div>

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-bold text-[#475569]">
                  New Password (min 6 chars) *
                </label>
                <div className="relative">
                  <input
                    required
                    minLength={6}
                    type={showResetPassword ? 'text' : 'password'}
                    value={resetNewPassword}
                    onChange={(e) => setResetNewPassword(e.target.value)}
                    placeholder="Enter new password"
                    className="w-full rounded-[10px] border border-[#dfe5ed] px-3 py-2 pr-10 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowResetPassword((v) => !v)}
                    aria-label={showResetPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    {showResetPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-[#475569]">
                  Confirm New Password *
                </label>
                <input
                  required
                  minLength={6}
                  type={showResetPassword ? 'text' : 'password'}
                  value={resetConfirmPassword}
                  onChange={(e) => setResetConfirmPassword(e.target.value)}
                  placeholder="Re-enter new password"
                  className="w-full rounded-[10px] border border-[#dfe5ed] px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-[#e9eef4] pt-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => setPasswordTarget(null)}
                className="rounded-[10px] border border-[#dce3eb] px-4 py-2 text-xs font-bold text-[#475569]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-[10px] bg-[#1b3044] px-4 py-2 text-xs font-bold text-white hover:bg-[#284d6c] disabled:opacity-60"
              >
                {busy ? 'Updating…' : 'Update Password'}
              </button>
            </div>
          </form>
        </div>
      )}

      <InlineConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete User Record?"
        description={`Remove ${deleteTarget?.name || ''} (${deleteTarget?.email || ''}) from Firestore and free their mobile number? Their Firebase Auth credentials can also be disabled in the Firebase Console.`}
        confirmLabel="Yes, Delete User"
        busy={busy}
        onConfirm={handleConfirmDelete}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  );
};

// ---------------------------------------------------------------------------
// 2. Damaged Stock Panel (used inside Inventory Settings)
// ---------------------------------------------------------------------------
export const DamagedStockPanel: React.FC<{
  branch: BranchId;
  currentUser: UserProfile;
  onNotify: (msg: string) => void;
}> = ({ branch, currentUser, onNotify }) => {
  const [items, setItems] = useState<DamagedStockEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [productLabel, setProductLabel] = useState('');
  const [category, setCategory] = useState<ProductCategory>('Solar Panel');
  const [qty, setQty] = useState(1);
  const [serialsText, setSerialsText] = useState('');
  const [reason, setReason] = useState('');
  const [status, setStatus] = useState<DamagedStockEntry['status']>('Open');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchDamagedStock(branch);
      setItems(data);
    } catch (err) {
      onNotify(formatFirestoreWriteError(err));
    } finally {
      setLoading(false);
    }
  }, [branch, onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!productLabel.trim() || !reason.trim()) {
      onNotify('Product name and damage reason are required.');
      return;
    }
    setSaving(true);
    try {
      const serials = serialsText
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const entry = await createDamagedStockEntry({
        productId: '',
        productLabel: productLabel.trim(),
        category,
        qty,
        serials,
        reason: reason.trim(),
        status,
        branch,
        actor: { uid: currentUser.uid, name: currentUser.name || currentUser.email },
      });
      await logActivity({
        actor: {
          uid: currentUser.uid,
          name: currentUser.name || currentUser.email,
          email: currentUser.email,
          role: currentUser.role,
        },
        action: 'Damaged Stock Recorded',
        productName: entry.productLabel,
        previousValue: 'None',
        updatedValue: `Qty: ${entry.qty}, Status: ${entry.status}`,
        branch,
      });
      setProductLabel('');
      setQty(1);
      setSerialsText('');
      setReason('');
      await load();
      onNotify('Damaged stock record saved (existing stock counts untouched).');
    } catch (err) {
      onNotify(formatFirestoreWriteError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (entry: DamagedStockEntry, next: DamagedStockEntry['status']) => {
    try {
      await updateDamagedStockStatus(entry.id, next);
      setItems((prev) => prev.map((i) => (i.id === entry.id ? { ...i, status: next } : i)));
      onNotify('Status updated');
    } catch (err) {
      onNotify(formatFirestoreWriteError(err));
    }
  };

  const handleDelete = async (entry: DamagedStockEntry) => {
    try {
      await deleteDamagedStockEntry(entry.id);
      setItems((prev) => prev.filter((i) => i.id !== entry.id));
      onNotify('Damaged stock entry removed');
    } catch (err) {
      onNotify(formatFirestoreWriteError(err));
    }
  };

  return (
    <div className="mt-5 rounded-2xl border border-[#e6ecf2] bg-[#f8fafc] p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-extrabold text-[#1e293b]">Damaged Stock Management</h4>
          <p className="text-xs text-[#64748b]">
            Logs damaged, warranty, or scrapped units separately without altering live stock calculations.
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-1 rounded-lg border border-[#dce3eb] bg-white px-2.5 py-1.5 text-xs font-bold text-[#334155]"
        >
          <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      <form onSubmit={handleAdd} className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
        <input
          required
          placeholder="Product / Model *"
          value={productLabel}
          onChange={(e) => setProductLabel(e.target.value)}
          className="rounded-[10px] border border-[#dfe5ed] bg-white px-3 py-2 text-xs lg:col-span-2"
        />
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value as ProductCategory)}
          className="rounded-[10px] border border-[#dfe5ed] bg-white px-3 py-2 text-xs font-semibold"
        >
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <input
          type="number"
          min={1}
          max={100000}
          value={qty}
          onChange={(e) => setQty(Math.max(1, Number(e.target.value) || 1))}
          className="rounded-[10px] border border-[#dfe5ed] bg-white px-3 py-2 text-xs"
          placeholder="Qty"
        />
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as DamagedStockEntry['status'])}
          className="rounded-[10px] border border-[#dfe5ed] bg-white px-3 py-2 text-xs font-semibold"
        >
          <option value="Open">Open</option>
          <option value="Under Warranty">Under Warranty</option>
          <option value="Repaired">Repaired</option>
          <option value="Scrapped">Scrapped</option>
        </select>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center justify-center gap-1 rounded-[10px] bg-[#1b3044] px-3 py-2 text-xs font-bold text-white hover:bg-[#284d6c] disabled:opacity-60"
        >
          <Plus className="h-3.5 w-3.5" /> Record
        </button>
        <input
          required
          placeholder="Damage reason (e.g. broken glass, transit damage) *"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          className="rounded-[10px] border border-[#dfe5ed] bg-white px-3 py-2 text-xs sm:col-span-2 lg:col-span-4"
        />
        <input
          placeholder="Serial numbers (comma separated, optional)"
          value={serialsText}
          onChange={(e) => setSerialsText(e.target.value)}
          className="rounded-[10px] border border-[#dfe5ed] bg-white px-3 py-2 text-xs lg:col-span-2"
        />
      </form>

      <div className="overflow-x-auto rounded-xl border border-[#e6ecf2] bg-white">
        <table className="w-full min-w-[640px] text-left text-xs">
          <thead className="bg-[#f4f7fb] font-bold uppercase tracking-wide text-[#5b697a]">
            <tr>
              <th className="px-3 py-2.5">Product</th>
              <th className="px-3 py-2.5">Category</th>
              <th className="px-3 py-2.5">Qty</th>
              <th className="px-3 py-2.5">Reason</th>
              <th className="px-3 py-2.5">Status</th>
              <th className="px-3 py-2.5 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#edf2f7]">
            {items.map((item) => (
              <tr key={item.id}>
                <td className="px-3 py-2 font-bold text-[#1e293b]">
                  <div>{item.productLabel}</div>
                  {item.serials?.length > 0 && (
                    <div className="text-[11px] font-normal text-[#64748b]">
                      SN: {item.serials.join(', ')}
                    </div>
                  )}
                </td>
                <td className="px-3 py-2 text-[#475569]">{item.category}</td>
                <td className="px-3 py-2 font-bold">{item.qty}</td>
                <td className="px-3 py-2 text-[#475569]">{item.reason}</td>
                <td className="px-3 py-2">
                  <select
                    value={item.status}
                    onChange={(e) =>
                      handleStatusChange(item, e.target.value as DamagedStockEntry['status'])
                    }
                    className="rounded-lg border border-[#dfe5ed] px-2 py-1 text-[11px] font-bold"
                  >
                    <option value="Open">Open</option>
                    <option value="Under Warranty">Under Warranty</option>
                    <option value="Repaired">Repaired</option>
                    <option value="Scrapped">Scrapped</option>
                  </select>
                </td>
                <td className="px-3 py-2 text-right">
                  <button
                    type="button"
                    onClick={() => handleDelete(item)}
                    className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-rose-700 hover:bg-rose-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
            {items.length === 0 && (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-center text-[#64748b]">
                  {loading ? 'Loading damaged stock records…' : 'No damaged stock records yet.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 3. Backup & Data Management Section
// ---------------------------------------------------------------------------
export const BackupSettingsSection: React.FC<{
  branch: BranchId;
  company: CompanyProfile;
  settings: AppSettings;
  users: UserProfile[];
  currentUser: UserProfile;
  onRestoreBackup: (snapshot: Record<string, unknown>) => Promise<void>;
  onRefreshAfterImport: () => void;
  onNotify: (msg: string) => void;
}> = ({
  branch,
  company,
  settings,
  users,
  currentUser,
  onRestoreBackup,
  onRefreshAfterImport,
  onNotify,
}) => {
  const [busyTask, setBusyTask] = useState<string | null>(null);
  const [importPreview, setImportPreview] = useState<ParsedImportProduct[] | null>(null);
  const [importFileName, setImportFileName] = useState('');
  const [pendingRestore, setPendingRestore] = useState<Record<string, unknown> | null>(null);
  const [restoreSummary, setRestoreSummary] = useState('');
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);

  const actor = {
    uid: currentUser.uid,
    name: currentUser.name || currentUser.email,
    email: currentUser.email,
    role: currentUser.role,
  };

  const runExport = async (task: string, fn: () => Promise<string>) => {
    setBusyTask(task);
    try {
      const msg = await fn();
      onNotify(msg);
    } catch (err) {
      onNotify(formatFirestoreWriteError(err));
    } finally {
      setBusyTask(null);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusyTask('parseImport');
    try {
      const parsed = await parseProductImportFile(file, branch);
      setImportFileName(file.name);
      setImportPreview(parsed);
      onNotify(`Loaded ${parsed.length} rows from ${file.name}. Review before importing.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to parse import file.');
    } finally {
      setBusyTask(null);
    }
  };

  const handleConfirmImport = async () => {
    if (!importPreview) return;
    setBusyTask('runImport');
    try {
      const res = await importProductsSkipDuplicates(importPreview, currentUser.uid);
      await logActivity({
        actor,
        action: 'Products Imported',
        productName: importFileName || 'Excel/CSV Import',
        previousValue: `${importPreview.length} rows uploaded`,
        updatedValue: `Imported: ${res.imported}, Duplicates skipped: ${res.skippedDuplicates}, Invalid: ${res.invalid}`,
        branch,
      });
      setImportPreview(null);
      setImportFileName('');
      onRefreshAfterImport();
      onNotify(
        `Import complete: ${res.imported} added, ${res.skippedDuplicates} duplicates skipped, ${res.invalid} invalid.`
      );
    } catch (err) {
      onNotify(formatFirestoreWriteError(err));
    } finally {
      setBusyTask(null);
    }
  };

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      const pCount = Array.isArray(parsed.products) ? parsed.products.length : 0;
      const hCount = Array.isArray(parsed.history) ? parsed.history.length : 0;
      const vCount = Array.isArray(parsed.vendors) ? parsed.vendors.length : 0;
      if (pCount === 0 && hCount === 0 && vCount === 0) {
        onNotify('Invalid backup file: no products, history, or vendors found.');
        return;
      }
      setRestoreSummary(
        `Backup contains ${pCount} products, ${hCount} transactions, and ${vCount} vendors. Restoring will merge records into Firestore without deleting existing records.`
      );
      setPendingRestore(parsed);
    } catch {
      onNotify('Could not read JSON backup file. Please verify the file format.');
    }
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestore) return;
    setBusyTask('restore');
    try {
      await onRestoreBackup(pendingRestore);
      await logActivity({
        actor,
        action: 'Backup Restored',
        productName: 'Firestore Backup Restore (Merge)',
        previousValue: 'Existing live data preserved',
        updatedValue: restoreSummary,
        branch,
      });
      setPendingRestore(null);
      setRestoreSummary('');
      onNotify('Backup restored safely (merged with existing data).');
    } catch (err) {
      onNotify(formatFirestoreWriteError(err));
    } finally {
      setBusyTask(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        <button
          type="button"
          disabled={Boolean(busyTask)}
          onClick={() =>
            runExport('expProducts', async () => {
              const count = await exportProductsToExcel(branch);
              return `Exported ${count} products to Excel (.xlsx)`;
            })
          }
          className="flex items-start gap-3 rounded-2xl border border-[#e6ecf2] bg-[#fcfdff] p-4 text-left transition hover:border-[#347ee8] hover:bg-white disabled:opacity-60"
        >
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-700">
            <FileSpreadsheet className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-extrabold text-[#1e293b]">
              {busyTask === 'expProducts' ? 'Exporting Products…' : 'Export Products to Excel'}
            </div>
            <p className="mt-0.5 text-xs text-[#64748b]">
              Downloads active branch product catalog with serial numbers as .xlsx
            </p>
          </div>
        </button>

        <button
          type="button"
          disabled={Boolean(busyTask)}
          onClick={() =>
            runExport('expTx', async () => {
              const count = await exportTransactionsToExcel(branch);
              return `Exported ${count} transactions to Excel (.xlsx)`;
            })
          }
          className="flex items-start gap-3 rounded-2xl border border-[#e6ecf2] bg-[#fcfdff] p-4 text-left transition hover:border-[#347ee8] hover:bg-white disabled:opacity-60"
        >
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blue-50 text-[#347ee8]">
            <Download className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-extrabold text-[#1e293b]">
              {busyTask === 'expTx' ? 'Exporting Transactions…' : 'Export Transactions to Excel'}
            </div>
            <p className="mt-0.5 text-xs text-[#64748b]">
              Full inward/outward sales & purchase ledger with amounts & payment status
            </p>
          </div>
        </button>

        <button
          type="button"
          disabled={Boolean(busyTask)}
          onClick={() =>
            runExport('expHist', async () => {
              const count = await exportStockHistoryToExcel(branch);
              return `Exported ${count} stock history rows to Excel (.xlsx)`;
            })
          }
          className="flex items-start gap-3 rounded-2xl border border-[#e6ecf2] bg-[#fcfdff] p-4 text-left transition hover:border-[#347ee8] hover:bg-white disabled:opacity-60"
        >
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-indigo-50 text-indigo-700">
            <History className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-extrabold text-[#1e293b]">
              {busyTask === 'expHist' ? 'Exporting History…' : 'Export Stock History'}
            </div>
            <p className="mt-0.5 text-xs text-[#64748b]">
              Chronological stock movement log formatted for audit & Excel review
            </p>
          </div>
        </button>

        <button
          type="button"
          disabled={Boolean(busyTask)}
          onClick={() =>
            runExport('jsonBackup', async () => {
              const res = await downloadFullFirestoreBackupJson({
                branch,
                company,
                settings,
                users,
              });
              return `Backup saved: ${res.products} products, ${res.history} history, ${res.vendors} vendors.`;
            })
          }
          className="flex items-start gap-3 rounded-2xl border border-[#e6ecf2] bg-[#fcfdff] p-4 text-left transition hover:border-[#347ee8] hover:bg-white disabled:opacity-60"
        >
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#1b3044] text-white">
            <DatabaseBackup className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-extrabold text-[#1e293b]">
              {busyTask === 'jsonBackup' ? 'Creating Backup…' : 'Firestore Data Backup (JSON)'}
            </div>
            <p className="mt-0.5 text-xs text-[#64748b]">
              Downloads complete snapshot including products, history, vendors, company & settings
            </p>
          </div>
        </button>
      </div>

      {/* Import & Restore Cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-2xl border border-[#e6ecf2] bg-[#f8fafc] p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-sm font-extrabold text-[#1e293b]">
            <Upload className="h-4 w-4 text-[#347ee8]" />
            Import Products from Excel / CSV
          </div>
          <p className="text-xs text-[#64748b]">
            Expected columns: <strong>Category, Brand, Model, Spec, Qty, Serials, Branch</strong>.
            Duplicates are automatically skipped and rows are validated before saving.
          </p>
          <input
            ref={importInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            className="hidden"
            onChange={handleImportFile}
          />
          <button
            type="button"
            disabled={Boolean(busyTask)}
            onClick={() => importInputRef.current?.click()}
            className="rounded-[10px] bg-[#347ee8] px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-[#2563eb] disabled:opacity-60"
          >
            Choose Excel / CSV File
          </button>
        </div>

        <div className="rounded-2xl border border-[#e6ecf2] bg-[#f8fafc] p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-sm font-extrabold text-[#1e293b]">
            <DatabaseBackup className="h-4 w-4 text-amber-600" />
            Restore Backup (Safe Merge)
          </div>
          <p className="text-xs text-[#64748b]">
            Existing Firestore records are never automatically overwritten or deleted. A confirmation dialog appears before restoring.
          </p>
          <input
            ref={restoreInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={handleRestoreFile}
          />
          <button
            type="button"
            disabled={Boolean(busyTask)}
            onClick={() => restoreInputRef.current?.click()}
            className="rounded-[10px] border border-amber-300 bg-amber-50 px-4 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-60"
          >
            Select Backup JSON File
          </button>
        </div>
      </div>

      {/* Import Preview Modal */}
      {importPreview && (
        <div className="rounded-2xl border border-[#cfe0f7] bg-[#f4f8ff] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-extrabold text-[#1b3044]">
                Preview Import: {importFileName}
              </h4>
              <p className="text-xs text-[#475569]">
                Valid: <strong>{importPreview.filter((r) => r.valid).length}</strong> · Invalid:{' '}
                <strong className="text-rose-600">
                  {importPreview.filter((r) => !r.valid).length}
                </strong>
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setImportPreview(null)}
                className="rounded-[10px] border border-[#dce3eb] bg-white px-3 py-1.5 text-xs font-bold text-[#475569]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyTask === 'runImport' || !importPreview.some((r) => r.valid)}
                onClick={handleConfirmImport}
                className="inline-flex items-center gap-1.5 rounded-[10px] bg-[#16a34a] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#15803d] disabled:opacity-60"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {busyTask === 'runImport' ? 'Importing…' : 'Confirm Import'}
              </button>
            </div>
          </div>
          <div className="max-h-60 overflow-auto rounded-xl border border-[#dce3eb] bg-white">
            <table className="w-full min-w-[560px] text-left text-xs">
              <thead className="bg-[#f4f7fb] font-bold text-[#5b697a]">
                <tr>
                  <th className="px-3 py-2">Row</th>
                  <th className="px-3 py-2">Category</th>
                  <th className="px-3 py-2">Brand / Model</th>
                  <th className="px-3 py-2">Qty</th>
                  <th className="px-3 py-2">Validation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#edf2f7]">
                {importPreview.slice(0, 50).map((r) => (
                  <tr key={r.rowNum}>
                    <td className="px-3 py-1.5 text-[#64748b]">{r.rowNum}</td>
                    <td className="px-3 py-1.5">{r.category}</td>
                    <td className="px-3 py-1.5 font-semibold">
                      {r.brand} {r.model}
                    </td>
                    <td className="px-3 py-1.5">{r.qty}</td>
                    <td className="px-3 py-1.5">
                      {r.valid ? (
                        <span className="font-bold text-emerald-700">Ready</span>
                      ) : (
                        <span className="font-semibold text-rose-600">{r.error}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <InlineConfirmDialog
        open={Boolean(pendingRestore)}
        title="Confirm Firestore Backup Restore"
        description={restoreSummary}
        confirmLabel="Yes, Merge Restore"
        danger={false}
        busy={busyTask === 'restore'}
        onConfirm={handleConfirmRestore}
        onClose={() => setPendingRestore(null)}
      />
    </div>
  );
};

// ---------------------------------------------------------------------------
// 4. Security Settings Section
// ---------------------------------------------------------------------------
export const SecuritySettingsSection: React.FC<{
  currentUser: UserProfile;
  adminMobile: string;
  hasPasswordProvider: boolean;
  security: AppSettings['security'];
  onChangeSecurity: (next: AppSettings['security']) => void;
  onSaveSecurity: () => Promise<void>;
  onResetSecurity: () => void;
  securityDirty: boolean;
  securitySaving: boolean;
  onSaveAdminDetails: (name: string, mobile: string) => Promise<void>;
  onSetOrUpdatePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  onSendResetEmail: () => Promise<void>;
  onNotify: (msg: string) => void;
}> = ({
  currentUser,
  adminMobile,
  hasPasswordProvider,
  security,
  onChangeSecurity,
  onSaveSecurity,
  onResetSecurity,
  securityDirty,
  securitySaving,
  onSaveAdminDetails,
  onSetOrUpdatePassword,
  onSendResetEmail,
  onNotify,
}) => {
  const [adminName, setAdminName] = useState(currentUser.name);
  const [mobile, setMobile] = useState(currentUser.mobile || adminMobile || '');
  const [savingAdmin, setSavingAdmin] = useState(false);
  const [loginHistory, setLoginHistory] = useState<LoginHistoryEntry[]>([]);
  const [sessions, setSessions] = useState<UserSessionEntry[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const currentSessionId = getOrCreateLocalSessionId();

  const loadAudit = useCallback(async () => {
    setLoadingAudit(true);
    try {
      // Automatically clean up login history entries older than 24 hours
      await pruneExpiredLoginHistory();
      const [lh, sess] = await Promise.all([fetchLoginHistory(50), fetchActiveSessions(50)]);
      setLoginHistory(lh);
      setSessions(sess);
    } catch (err) {
      onNotify(formatFirestoreWriteError(err));
    } finally {
      setLoadingAudit(false);
    }
  }, [onNotify]);

  useEffect(() => {
    setAdminName(currentUser.name);
    setMobile(currentUser.mobile || adminMobile || '');
  }, [currentUser.name, currentUser.mobile, adminMobile]);

  useEffect(() => {
    void loadAudit();
  }, [loadAudit]);

  const handleSaveAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = clampStr(adminName, BLUEPRINT_LIMITS.NAME_MAX);
    const cleanMobile = mobile.trim();
    if (!cleanName) {
      onNotify('Admin display name is required');
      return;
    }
    if (cleanMobile && !BLUEPRINT_LIMITS.MOBILE_REGEX.test(cleanMobile)) {
      onNotify('Enter a valid 10-digit mobile number');
      return;
    }
    setSavingAdmin(true);
    try {
      await onSaveAdminDetails(cleanName, cleanMobile);
    } finally {
      setSavingAdmin(false);
    }
  };

  const handleKillSession = async (id: string) => {
    try {
      await terminateUserSession(id);
      setSessions((prev) => prev.filter((s) => s.id !== id));
      onNotify(
        id === currentSessionId
          ? 'Current session removed — logging out…'
          : 'Device session removed — remote device automatically logged out.'
      );
    } catch (err) {
      onNotify(formatFirestoreWriteError(err));
    }
  };

  return (
    <div className="space-y-5">
      {/* Admin Profile Details */}
      <form
        onSubmit={handleSaveAdmin}
        className="rounded-2xl border border-[#e6ecf2] bg-[#fcfdff] p-4 space-y-3"
      >
        <div className="flex items-center gap-2 text-sm font-extrabold text-[#1e293b]">
          <ShieldCheck className="h-4 w-4 text-[#347ee8]" />
          Admin Account Details
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-bold text-[#475569]">Display Name *</label>
            <input
              required
              maxLength={BLUEPRINT_LIMITS.NAME_MAX}
              value={adminName}
              onChange={(e) => setAdminName(e.target.value)}
              className="w-full rounded-[10px] border border-[#dfe5ed] bg-white px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold text-[#475569]">Admin Mobile (10-digit)</label>
            <input
              type="tel"
              maxLength={10}
              value={mobile}
              onChange={(e) => setMobile(e.target.value.replace(/\D/g, '').slice(0, 10))}
              className="w-full rounded-[10px] border border-[#dfe5ed] bg-white px-3 py-2 text-sm"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingAdmin}
            className="rounded-[10px] bg-[#347ee8] px-4 py-2 text-xs font-bold text-white hover:bg-[#2563eb] disabled:opacity-60"
          >
            {savingAdmin ? 'Saving…' : 'Update Admin Details'}
          </button>
        </div>
      </form>

      {/* Change Admin Password (reuses existing Firebase Auth component) */}
      <AccountPasswordCard
        userEmail={currentUser.email}
        hasPasswordProvider={hasPasswordProvider}
        onSetOrUpdatePassword={onSetOrUpdatePassword}
        onSendResetEmail={onSendResetEmail}
        onNotify={onNotify}
      />

      {/* Login OTP & Policy Configuration */}
      <div className="rounded-2xl border border-[#e6ecf2] bg-white p-4 space-y-3">
        <h4 className="text-sm font-extrabold text-[#1e293b]">Login OTP & Security Policy</h4>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <ToggleSwitch
            label="Enable Login OTP Verification"
            description="Applies to new signup verification and OTP security mode."
            checked={security.loginOtpEnabled}
            onChange={(v) => onChangeSecurity({ ...security, loginOtpEnabled: v })}
          />
          <ToggleSwitch
            label="Log All Admin Actions"
            description="Record settings changes, role edits, and deletions in Activity Logs."
            checked={security.logAllAdminActions}
            onChange={(v) => onChangeSecurity({ ...security, logAllAdminActions: v })}
          />
          <div className="rounded-xl border border-[#e6ecf2] bg-[#fcfdff] p-3">
            <label className="mb-1 block text-xs font-bold text-[#475569]">OTP Provider Mode</label>
            <select
              value={security.otpProviderMode}
              onChange={(e) =>
                onChangeSecurity({
                  ...security,
                  otpProviderMode: e.target.value as AppSettings['security']['otpProviderMode'],
                })
              }
              className="w-full rounded-[10px] border border-[#dfe5ed] bg-white px-3 py-2 text-sm font-semibold"
            >
              <option value="both">Firebase SMS OTP + Email Verification</option>
              <option value="email_verification">Email Verification Only</option>
              <option value="firebase_sms">Firebase SMS OTP Only</option>
            </select>
          </div>
          <div className="rounded-xl border border-[#e6ecf2] bg-[#fcfdff] p-3">
            <label className="mb-1 block text-xs font-bold text-[#475569]">
              Session Timeout (Minutes)
            </label>
            <input
              type="number"
              min={15}
              max={1440}
              value={security.sessionTimeoutMinutes}
              onChange={(e) =>
                onChangeSecurity({
                  ...security,
                  sessionTimeoutMinutes: Math.max(15, Math.min(1440, Number(e.target.value) || 120)),
                })
              }
              className="w-full rounded-[10px] border border-[#dfe5ed] bg-white px-3 py-2 text-sm"
            />
          </div>
        </div>
        <SaveBar
          dirty={securityDirty}
          saving={securitySaving}
          onSave={onSaveSecurity}
          onCancel={onResetSecurity}
        />
      </div>

      {/* Active Sessions */}
      <div className="rounded-2xl border border-[#e6ecf2] bg-white p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-extrabold text-[#1e293b]">
            <MonitorSmartphone className="h-4 w-4 text-[#347ee8]" />
            Active Sessions ({sessions.length})
          </div>
          <button
            type="button"
            onClick={loadAudit}
            className="inline-flex items-center gap-1 rounded-lg border border-[#dce3eb] bg-[#f8fafc] px-2.5 py-1.5 text-xs font-bold text-[#334155]"
          >
            <RefreshCw className={`h-3 w-3 ${loadingAudit ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
        <div className="overflow-x-auto rounded-xl border border-[#e6ecf2]">
          <table className="w-full min-w-[600px] text-left text-xs">
            <thead className="bg-[#f4f7fb] font-bold text-[#5b697a]">
              <tr>
                <th className="px-3 py-2.5">User</th>
                <th className="px-3 py-2.5">Device</th>
                <th className="px-3 py-2.5">Branch</th>
                <th className="px-3 py-2.5">Last Seen</th>
                <th className="px-3 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#edf2f7]">
              {sessions.map((s) => {
                const isThisDevice = s.id === currentSessionId;
                return (
                  <tr key={s.id} className={isThisDevice ? 'bg-[#f4f8ff]' : ''}>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap items-center gap-1.5 font-bold text-[#1e293b]">
                        <span>{s.userName || s.userEmail || 'User'}</span>
                        {isThisDevice && (
                          <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-bold text-blue-700">
                            This Device
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#64748b]">{s.userRole}</div>
                    </td>
                    <td className="px-3 py-2 text-[#475569]">{s.device}</td>
                    <td className="px-3 py-2 capitalize text-[#475569]">{s.branch || 'gursahaiganj'}</td>
                    <td className="px-3 py-2 text-[#475569]">{formatFirestoreDate(s.lastSeenAt)}</td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => handleKillSession(s.id)}
                        className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                );
              })}
              {sessions.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-3 py-5 text-center text-[#64748b]">
                    {loadingAudit ? 'Loading active sessions…' : 'No active sessions recorded.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Login History (Auto-cleared after 24 hours) */}
      <div className="rounded-2xl border border-[#e6ecf2] bg-white p-4 space-y-3">
        <div>
          <h4 className="m-0 text-sm font-extrabold text-[#1e293b]">Login History (Last 24 Hours)</h4>
          <p className="m-0 mt-0.5 text-[11px] text-[#64748b]">
            Sirf pichhle 24 ghante ki login history rakhi jaati hai; purani entries auto-delete ho jaati hain.
          </p>
        </div>
        <div className="overflow-x-auto rounded-xl border border-[#e6ecf2]">
          <table className="w-full min-w-[600px] text-left text-xs">
            <thead className="bg-[#f4f7fb] font-bold text-[#5b697a]">
              <tr>
                <th className="px-3 py-2.5">User</th>
                <th className="px-3 py-2.5">Method</th>
                <th className="px-3 py-2.5">Device</th>
                <th className="px-3 py-2.5">Branch</th>
                <th className="px-3 py-2.5">Date & Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#edf2f7]">
              {loginHistory.map((h) => (
                <tr key={h.id}>
                  <td className="px-3 py-2">
                    <div className="font-bold text-[#1e293b]">{h.userName || h.userEmail || 'User'}</div>
                    <div className="text-[11px] text-[#64748b]">
                      {h.userEmail && !isSyntheticMobileEmail(h.userEmail)
                        ? h.userEmail
                        : 'Mobile login'}
                    </div>
                  </td>
                  <td className="px-3 py-2 font-semibold text-[#334155]">{h.method}</td>
                  <td className="px-3 py-2 text-[#475569]">{h.device}</td>
                  <td className="px-3 py-2 capitalize text-[#475569]">{h.branch || 'gursahaiganj'}</td>
                  <td className="px-3 py-2 text-[#475569]">{formatFirestoreDate(h.timestamp)}</td>
                </tr>
              ))}
              {loginHistory.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-3 py-5 text-center text-[#64748b]">
                    {loadingAudit ? 'Loading login history…' : 'No logins recorded in the last 24 hours.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 5. Activity Logs Section (Immutable Audit Trail)
// ---------------------------------------------------------------------------
const ACTION_FILTERS: ('ALL' | ActivityAction)[] = [
  'ALL',
  'Product Added',
  'Product Edited',
  'Product Deleted',
  'Stock Inward',
  'Stock Outward',
  'User Created',
  'User Updated',
  'Role Changed',
  'Settings Updated',
  'Company Profile Updated',
  'Damaged Stock Recorded',
  'Products Imported',
  'Backup Restored',
];

export const ActivityLogsSection: React.FC<{ onNotify: (msg: string) => void }> = ({ onNotify }) => {
  const [logs, setLogs] = useState<ActivityLogEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState<'ALL' | ActivityAction>('ALL');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteLog, setConfirmDeleteLog] = useState<ActivityLogEntry | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchActivityLogs(250);
      setLogs(data);
    } catch (err) {
      onNotify(formatFirestoreWriteError(err));
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleConfirmDelete = async () => {
    if (!confirmDeleteLog) return;
    const target = confirmDeleteLog;
    setDeletingId(target.id);
    try {
      await deleteActivityLogEntry(target.id);
      setLogs((prev) => prev.filter((item) => item.id !== target.id));
      setConfirmDeleteLog(null);
      onNotify('Activity log entry deleted.');
    } catch (err) {
      onNotify(formatFirestoreWriteError(err));
    } finally {
      setDeletingId(null);
    }
  };

  const handleConfirmClearAll = async () => {
    if (filtered.length === 0) return;
    setClearingAll(true);
    try {
      const ids = filtered.map((l) => l.id);
      const count = await clearAllActivityLogs(ids);
      const idSet = new Set(ids);
      setLogs((prev) => prev.filter((item) => !idSet.has(item.id)));
      setConfirmClearAll(false);
      onNotify(`Deleted ${count} activity log${count === 1 ? '' : 's'}.`);
    } catch (err) {
      onNotify(formatFirestoreWriteError(err));
    } finally {
      setClearingAll(false);
    }
  };

  const filtered = logs.filter((l) => {
    if (actionFilter !== 'ALL' && l.action !== actionFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return [l.userName, l.action, l.productName, l.previousValue, l.updatedValue]
      .join(' ')
      .toLowerCase()
      .includes(q);
  });

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[#cfe0f7] bg-[#eef5ff] px-4 py-2.5 text-xs font-semibold text-[#1e40af]">
        Activity logs record all inventory, user, and settings changes. Only Admin can delete log entries.
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search user, action, product, values..."
          className="flex-1 min-w-[200px] rounded-[10px] border border-[#dfe5ed] bg-white px-3.5 py-2 text-sm"
        />
        <select
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value as 'ALL' | ActivityAction)}
          className="rounded-[10px] border border-[#dfe5ed] bg-white px-3 py-2 text-sm font-semibold"
        >
          {ACTION_FILTERS.map((a) => (
            <option key={a} value={a}>
              {a === 'ALL' ? 'All Actions' : a}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-[10px] border border-[#dce3eb] bg-[#eef2fa] px-3.5 py-2 text-xs font-bold text-[#29384b] hover:bg-[#e2e9f7]"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
        {filtered.length > 0 && (
          <button
            type="button"
            onClick={() => setConfirmClearAll(true)}
            className="inline-flex items-center gap-1.5 rounded-[10px] border border-[#fecaca] bg-[#fff1f2] px-3.5 py-2 text-xs font-bold text-[#be123c] hover:bg-[#ffe4e6]"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear Shown ({filtered.length})
          </button>
        )}
      </div>

      <div className="overflow-x-auto rounded-xl border border-[#e6ecf2]">
        <table className="w-full min-w-[820px] text-left text-xs">
          <thead className="bg-[#f4f7fb] font-bold uppercase tracking-wide text-[#5b697a]">
            <tr>
              <th className="px-3.5 py-3">User Name</th>
              <th className="px-3.5 py-3">Action</th>
              <th className="px-3.5 py-3">Product / Target</th>
              <th className="px-3.5 py-3">Previous Value</th>
              <th className="px-3.5 py-3">Updated Value</th>
              <th className="px-3.5 py-3">Date & Time</th>
              <th className="px-3.5 py-3 text-right">Delete</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#edf2f7]">
            {filtered.map((l) => (
              <tr key={l.id} className="hover:bg-[#f9fbfd]">
                <td className="px-3.5 py-2.5">
                  <div className="font-bold text-[#1e293b]">{l.userName}</div>
                  <div className="text-[11px] text-[#64748b]">{l.userRole}</div>
                </td>
                <td className="px-3.5 py-2.5">
                  <span className="inline-block rounded-md bg-[#eef2f7] px-2 py-0.5 font-bold text-[#1b3044]">
                    {l.action}
                  </span>
                </td>
                <td className="px-3.5 py-2.5 font-semibold text-[#334155]">{l.productName}</td>
                <td className="px-3.5 py-2.5 text-[#64748b]">{l.previousValue}</td>
                <td className="px-3.5 py-2.5 font-medium text-[#1e293b]">{l.updatedValue}</td>
                <td className="px-3.5 py-2.5 whitespace-nowrap text-[#475569]">
                  {formatFirestoreDate(l.timestamp)}
                </td>
                <td className="px-3.5 py-2.5 text-right">
                  <button
                    type="button"
                    disabled={deletingId === l.id}
                    onClick={() => setConfirmDeleteLog(l)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#fecaca] bg-[#fff1f2] px-2.5 py-1 text-[11px] font-bold text-[#be123c] hover:bg-[#ffe4e6] disabled:opacity-50"
                    title="Delete log entry"
                  >
                    <Trash2 className="h-3 w-3" />
                    Delete
                  </button>
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-[#64748b]">
                  {loading ? 'Loading activity logs…' : 'No activity logs recorded yet.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Confirm Single Log Delete Modal */}
      {confirmDeleteLog && (
        <div
          className="fixed inset-0 z-[100000] flex items-center justify-center bg-[#0b131f]/50 p-4 backdrop-blur-sm"
          onClick={() => !deletingId && setConfirmDeleteLog(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-[#e2e8f0] bg-white p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-extrabold text-[#111c2b]">Delete Activity Log?</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-[#64748b]">
              Remove <span className="font-bold text-[#1e293b]">{confirmDeleteLog.action}</span>{' '}
              for <span className="font-bold text-[#1e293b]">{confirmDeleteLog.productName}</span>?
              This cannot be undone.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={Boolean(deletingId)}
                onClick={() => setConfirmDeleteLog(null)}
                className="rounded-xl border border-[#d6dfe9] bg-white px-4 py-2 text-xs font-bold text-[#334155] hover:bg-[#f8fafc]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(deletingId)}
                onClick={handleConfirmDelete}
                className="rounded-xl bg-[#be123c] px-4 py-2 text-xs font-bold text-white hover:bg-[#9f1239] disabled:opacity-60"
              >
                {deletingId ? 'Deleting…' : 'Yes, Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Clear All Modal */}
      {confirmClearAll && (
        <div
          className="fixed inset-0 z-[100000] flex items-center justify-center bg-[#0b131f]/50 p-4 backdrop-blur-sm"
          onClick={() => !clearingAll && setConfirmClearAll(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-[#e2e8f0] bg-white p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-extrabold text-[#111c2b]">
              Delete {filtered.length} Activity Logs?
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-[#64748b]">
              All currently shown activity log entries will be permanently deleted from Firestore.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={clearingAll}
                onClick={() => setConfirmClearAll(false)}
                className="rounded-xl border border-[#d6dfe9] bg-white px-4 py-2 text-xs font-bold text-[#334155] hover:bg-[#f8fafc]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={clearingAll}
                onClick={handleConfirmClearAll}
                className="rounded-xl bg-[#be123c] px-4 py-2 text-xs font-bold text-white hover:bg-[#9f1239] disabled:opacity-60"
              >
                {clearingAll ? 'Deleting…' : 'Yes, Clear All'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import {
  BLUEPRINT_LIMITS,
  CompanyProfile,
  PRIMARY_ADMIN_EMAIL,
  UserProfile,
  clampStr,
  formatFirestoreDate,
} from '../types/inventory';

export const AccountPasswordCard: React.FC<{
  userEmail: string;
  hasPasswordProvider: boolean;
  onSetOrUpdatePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  onSendResetEmail: () => Promise<void>;
  onNotify: (msg: string) => void;
}> = ({ userEmail, hasPasswordProvider, onSetOrUpdatePassword, onSendResetEmail, onNotify }) => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [saving, setSaving] = useState(false);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (hasPasswordProvider && !currentPassword) {
      onNotify('Current password enter karein');
      return;
    }
    if (newPassword.length < 6) {
      onNotify('New password kam se kam 6 characters ka hona chahiye');
      return;
    }
    if (newPassword !== confirmPassword) {
      onNotify('New password aur confirm password match nahi kar rahe');
      return;
    }
    setSaving(true);
    try {
      await onSetOrUpdatePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-[17px] border border-[#e9eef4] bg-white p-5 shadow-[0_3px_14px_rgba(20,35,55,0.035)]">
      <h2 className="mb-3 text-xl font-extrabold text-[#202938]">
        {hasPasswordProvider ? 'Change Account Password' : 'Set Login Password'}
      </h2>
      <div className="mb-4 rounded-xl bg-[#eef5ff] p-3.5 text-[13px] text-[#315d96]">
        {hasPasswordProvider
          ? `Aapke account (${userEmail}) par Email/Password login active hai. Neeche se password change kar sakte hain.`
          : `Aap abhi Google se signed in hain (${userEmail}). Yahan password set karke aap Email + Password se bhi login kar sakte hain.`}
      </div>

      <form onSubmit={handlePasswordSubmit} className="space-y-3.5">
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
          {hasPasswordProvider && (
            <div>
              <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">
                Current Password *
              </label>
              <input
                type={showPasswords ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Enter current password"
                className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm"
              />
            </div>
          )}
          <div>
            <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">
              New Password *
            </label>
            <input
              type={showPasswords ? 'text' : 'password'}
              required
              minLength={6}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Min 6 characters"
              className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">
              Confirm New Password *
            </label>
            <input
              type={showPasswords ? 'text' : 'password'}
              required
              minLength={6}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter new password"
              className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm"
            />
          </div>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#64748b]">
          <input
            type="checkbox"
            checked={showPasswords}
            onChange={(e) => setShowPasswords(e.target.checked)}
          />
          Show passwords
        </label>

        <div className="flex flex-wrap gap-2.5 pt-1">
          <button
            type="submit"
            disabled={saving}
            className="rounded-[10px] bg-[#1b3044] px-4 py-2.5 text-sm font-bold text-white shadow hover:bg-[#284d6c] disabled:opacity-60"
          >
            {saving
              ? 'Updating…'
              : hasPasswordProvider
                ? 'Update Password'
                : 'Enable Password Login'}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={onSendResetEmail}
            className="rounded-[10px] bg-[#e9eef7] px-4 py-2.5 text-sm font-bold text-[#26364b] hover:bg-[#dce4f2] disabled:opacity-60"
          >
            Send Reset Email
          </button>
        </div>
      </form>
    </div>
  );
};

export const ProfilePage: React.FC<{
  company: CompanyProfile;
  isAdmin: boolean;
  userEmail: string;
  hasPasswordProvider: boolean;
  onSaveProfile: (profile: Partial<CompanyProfile>) => Promise<void>;
  onSetOrUpdatePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  onSendResetEmail: () => Promise<void>;
  onNotify: (msg: string) => void;
}> = ({
  company,
  isAdmin,
  userEmail,
  hasPasswordProvider,
  onSaveProfile,
  onSetOrUpdatePassword,
  onSendResetEmail,
  onNotify,
}) => {
  const [name, setName] = useState(company.name);
  const [address, setAddress] = useState(company.address);
  const [kanpurAddress, setKanpurAddress] = useState(company.kanpurAddress || '');
  const [gst, setGst] = useState(company.gst);
  const [email, setEmail] = useState(company.email);
  const [phone, setPhone] = useState(company.phone);
  const [kanpurPhone, setKanpurPhone] = useState(company.kanpurPhone || '');
  const [website, setWebsite] = useState(company.website);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setName(company.name);
    setAddress(company.address);
    setKanpurAddress(company.kanpurAddress || '');
    setGst(company.gst);
    setEmail(company.email);
    setPhone(company.phone);
    setKanpurPhone(company.kanpurPhone || '');
    setWebsite(company.website);
  }, [company]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setSaving(true);
    try {
      await onSaveProfile({
        name: clampStr(name || 'Ajeet Electronics', BLUEPRINT_LIMITS.COMPANY_NAME_MAX),
        address: clampStr(address, BLUEPRINT_LIMITS.COMPANY_ADDRESS_MAX),
        kanpurAddress: clampStr(kanpurAddress, BLUEPRINT_LIMITS.COMPANY_ADDRESS_MAX),
        gst: clampStr(gst, BLUEPRINT_LIMITS.COMPANY_GST_MAX).toUpperCase(),
        email: clampStr(email, BLUEPRINT_LIMITS.EMAIL_MAX),
        phone: clampStr(phone, BLUEPRINT_LIMITS.VENDOR_PHONE_MAX),
        kanpurPhone: clampStr(kanpurPhone, BLUEPRINT_LIMITS.VENDOR_PHONE_MAX),
        website: clampStr(website, BLUEPRINT_LIMITS.COMPANY_WEBSITE_MAX),
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-[17px] border border-[#e9eef4] bg-white p-5 shadow-[0_3px_14px_rgba(20,35,55,0.035)]">
        <h2 className="mb-3 text-xl font-extrabold text-[#202938]">Company Profile</h2>
        <div className="mb-4 rounded-xl bg-[#eef5ff] p-3.5 text-[13px] text-[#315d96]">
          Company details used for your inventory records, quotations, and Gursahaiganj / Kanpur branch identification.
        </div>
        <form onSubmit={handleSubmit}>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">
                Company Name *
              </label>
              <input
                required
                disabled={!isAdmin}
                maxLength={BLUEPRINT_LIMITS.COMPANY_NAME_MAX}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ajeet Electronics"
                className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">
                Gursahaiganj Branch Address
              </label>
              <textarea
                rows={2}
                disabled={!isAdmin}
                maxLength={BLUEPRINT_LIMITS.COMPANY_ADDRESS_MAX}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Shop / street, Gursahaiganj, Kannauj"
                className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">
                Kanpur Branch Address
              </label>
              <textarea
                rows={2}
                disabled={!isAdmin}
                maxLength={BLUEPRINT_LIMITS.COMPANY_ADDRESS_MAX}
                value={kanpurAddress}
                onChange={(e) => setKanpurAddress(e.target.value)}
                placeholder="Kanpur branch address"
                className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">GST Number</label>
              <input
                disabled={!isAdmin}
                maxLength={BLUEPRINT_LIMITS.COMPANY_GST_MAX}
                value={gst}
                onChange={(e) => setGst(e.target.value)}
                placeholder="GSTIN"
                className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">Email</label>
              <input
                type="email"
                disabled={!isAdmin}
                maxLength={BLUEPRINT_LIMITS.EMAIL_MAX}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="company@example.com"
                className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">
                Gursahaiganj Mobile Number
              </label>
              <input
                type="tel"
                disabled={!isAdmin}
                maxLength={BLUEPRINT_LIMITS.VENDOR_PHONE_MAX}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Contact number"
                className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">
                Kanpur Mobile Number
              </label>
              <input
                type="tel"
                disabled={!isAdmin}
                maxLength={BLUEPRINT_LIMITS.VENDOR_PHONE_MAX}
                value={kanpurPhone}
                onChange={(e) => setKanpurPhone(e.target.value)}
                placeholder="Kanpur contact number"
                className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">Website</label>
              <input
                type="url"
                disabled={!isAdmin}
                maxLength={BLUEPRINT_LIMITS.COMPANY_WEBSITE_MAX}
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                placeholder="https://"
                className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm disabled:bg-slate-50"
              />
            </div>
          </div>
          {isAdmin && (
            <div className="mt-4">
              <button
                type="submit"
                disabled={saving}
                className="rounded-[10px] bg-[#347ee8] px-4 py-2.5 text-sm font-bold text-white shadow"
              >
                {saving ? 'Saving…' : 'Save Company Details'}
              </button>
            </div>
          )}
        </form>
        <p className="mt-4 text-xs text-[#8792a1]">
          {isAdmin
            ? 'Company details can be edited by the administrator.'
            : 'Staff access: company details are view-only.'}
        </p>
      </div>

      {userEmail && (
        <AccountPasswordCard
          userEmail={userEmail}
          hasPasswordProvider={hasPasswordProvider}
          onSetOrUpdatePassword={onSetOrUpdatePassword}
          onSendResetEmail={onSendResetEmail}
          onNotify={onNotify}
        />
      )}
    </div>
  );
};

export const SettingsPage: React.FC<{
  currentUser: UserProfile;
  adminMobile: string;
  hasPasswordProvider: boolean;
  onSaveAdminDetails: (name: string, mobile: string) => Promise<void>;
  onSetOrUpdatePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  onSendResetEmail: () => Promise<void>;
  onNotify: (msg: string) => void;
}> = ({
  currentUser,
  adminMobile,
  hasPasswordProvider,
  onSaveAdminDetails,
  onSetOrUpdatePassword,
  onSendResetEmail,
  onNotify,
}) => {
  const [name, setName] = useState(currentUser.name);
  const [mobile, setMobile] = useState(currentUser.mobile || adminMobile || '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setName(currentUser.name);
    setMobile(currentUser.mobile || adminMobile || '');
  }, [currentUser.name, currentUser.mobile, adminMobile]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = clampStr(name, BLUEPRINT_LIMITS.NAME_MAX);
    const cleanMobile = mobile.trim();
    if (!cleanName) {
      onNotify('Admin display name is required');
      return;
    }
    if (cleanMobile && !BLUEPRINT_LIMITS.MOBILE_REGEX.test(cleanMobile)) {
      onNotify('Enter a valid 10-digit mobile number');
      return;
    }
    setSaving(true);
    try {
      await onSaveAdminDetails(cleanName, cleanMobile);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-[17px] border border-[#e9eef4] bg-white p-5 shadow-[0_3px_14px_rgba(20,35,55,0.035)]">
        <h2 className="mb-3 text-xl font-extrabold text-[#202938]">Admin Security Settings</h2>
        <div className="mb-4 rounded-xl bg-[#eef5ff] p-3.5 text-[13px] text-[#315d96]">
          Sign-in security is protected by Firebase Authentication ({currentUser.email}). Update your Admin display name and contact mobile number synced across the cloud workspace below.
        </div>

        <form onSubmit={handleSubmit}>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">
                Admin Display Name *
              </label>
              <input
                required
                maxLength={BLUEPRINT_LIMITS.NAME_MAX}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-[13px] font-bold text-[#475569]">
                Admin Mobile Number
              </label>
              <input
                type="tel"
                inputMode="numeric"
                maxLength={10}
                value={mobile}
                onChange={(e) => setMobile(e.target.value.replace(/\D/g, '').slice(0, 10))}
                placeholder="10-digit mobile number"
                className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm"
              />
            </div>
          </div>

          <div className="mt-4">
            <button
              type="submit"
              disabled={saving}
              className="rounded-[10px] bg-[#347ee8] px-4 py-2.5 text-sm font-bold text-white shadow"
            >
              {saving ? 'Saving…' : 'Save Admin Settings'}
            </button>
          </div>
        </form>
      </div>

      <AccountPasswordCard
        userEmail={currentUser.email}
        hasPasswordProvider={hasPasswordProvider}
        onSetOrUpdatePassword={onSetOrUpdatePassword}
        onSendResetEmail={onSendResetEmail}
        onNotify={onNotify}
      />
    </div>
  );
};

type ApprovalFilterTab = 'pending' | 'approved' | 'rejected';

export const PendingApprovalsPage: React.FC<{
  users: UserProfile[];
  currentAdminUid: string;
  isPrimaryAdmin?: boolean;
  onApproveUser: (user: UserProfile) => Promise<void>;
  onRejectUser: (user: UserProfile) => void;
  onDeleteUserRequest: (user: UserProfile) => void;
  onChangeUserRole?: (user: UserProfile, nextRole: 'Admin' | 'Staff') => void;
  onRefreshUsers: () => Promise<void>;
}> = ({
  users,
  currentAdminUid,
  isPrimaryAdmin = false,
  onApproveUser,
  onRejectUser,
  onDeleteUserRequest,
  onChangeUserRole,
  onRefreshUsers,
}) => {
  const [tab, setTab] = useState<ApprovalFilterTab>('pending');
  const [search, setSearch] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [busyUid, setBusyUid] = useState<string | null>(null);

  const pendingUsers = users.filter((u) => !u.approved && u.status !== 'rejected');
  const approvedUsers = users.filter((u) => u.approved && u.status === 'approved');
  const rejectedUsers = users.filter((u) => u.status === 'rejected');

  const activeList =
    tab === 'pending' ? pendingUsers : tab === 'approved' ? approvedUsers : rejectedUsers;

  const q = search.trim().toLowerCase();
  const filtered = activeList.filter((u) =>
    [u.name, u.email, u.mobile, u.role].join(' ').toLowerCase().includes(q)
  );

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await onRefreshUsers();
    } finally {
      window.setTimeout(() => setRefreshing(false), 500);
    }
  };

  const handleApproveClick = async (u: UserProfile) => {
    setBusyUid(u.uid);
    try {
      await onApproveUser(u);
    } finally {
      setBusyUid(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-[17px] border border-[#e9eef4] bg-white p-5 shadow-[0_3px_14px_rgba(20,35,55,0.035)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="m-0 text-xl font-extrabold text-[#202938]">Pending Approvals</h2>
            <p className="mt-1 text-[13px] text-[#64748b]">
              Admin-only approval console. Personal email & Google signups require your approval before accessing inventory.
            </p>
          </div>
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-[11px] border border-[#e2e8f0] bg-[#eef2fa] px-4 py-2.5 text-sm font-bold text-[#29384b] transition hover:bg-[#e2e9f7] disabled:opacity-75"
          >
            <span className={`inline-block text-base ${refreshing ? 'animate-spin' : ''}`}>↻</span>
            <span>{refreshing ? 'Refreshing…' : 'Refresh from Cloud'}</span>
          </button>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap gap-1.5 rounded-xl bg-[#eef2f7] p-1 text-xs font-bold">
            <button
              type="button"
              onClick={() => setTab('pending')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 transition-all duration-200 ${
                tab === 'pending'
                  ? 'bg-white text-[#1b3044] shadow-sm'
                  : 'text-[#64748b] hover:text-[#1b3044]'
              }`}
            >
              <span>Pending</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold transition-colors duration-200 ${
                  pendingUsers.length > 0
                    ? 'bg-amber-500 text-white'
                    : 'bg-slate-200 text-slate-600'
                }`}
              >
                {pendingUsers.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setTab('approved')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 transition ${
                tab === 'approved'
                  ? 'bg-white text-[#1b3044] shadow-sm'
                  : 'text-[#64748b] hover:text-[#1b3044]'
              }`}
            >
              <span>Approved</span>
              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-extrabold text-emerald-700">
                {approvedUsers.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setTab('rejected')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 transition ${
                tab === 'rejected'
                  ? 'bg-white text-[#1b3044] shadow-sm'
                  : 'text-[#64748b] hover:text-[#1b3044]'
              }`}
            >
              <span>Rejected</span>
              <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-extrabold text-rose-700">
                {rejectedUsers.length}
              </span>
            </button>
          </div>

          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, email or mobile..."
            className="w-full sm:w-72 rounded-[11px] border border-[#dfe5ed] bg-white px-3.5 py-2 text-sm text-[#253244] focus:border-[#347ee8] focus:outline-none"
          />
        </div>

        <div
          key={tab}
          className={`ae-view-switch mt-4 space-y-3 transition-opacity duration-200 ${
            refreshing ? 'opacity-65' : 'opacity-100'
          }`}
        >
          {filtered.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#dce3eb] bg-[#f8fafc] px-4 py-10 text-center">
              <p className="m-0 text-sm font-bold text-[#334155]">
                {tab === 'pending'
                  ? 'No pending user approvals right now.'
                  : tab === 'approved'
                    ? 'No approved users match your search.'
                    : 'No rejected requests.'}
              </p>
              <p className="mt-1 text-xs text-[#64748b]">
                {tab === 'pending'
                  ? 'When a new person signs up with their personal email and verifies it, their request will appear here automatically.'
                  : 'Use the tabs above to review other requests.'}
              </p>
            </div>
          ) : (
            filtered.map((u) => {
              const isSelfOrPrimary =
                u.uid === currentAdminUid ||
                u.email.toLowerCase() === PRIMARY_ADMIN_EMAIL.toLowerCase();
              const isBusy = busyUid === u.uid;

              return (
                <div
                  key={u.uid}
                  className="flex flex-col justify-between gap-4 rounded-[14px] border border-[#e6ecf2] bg-[#fcfdff] p-4 transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:border-[#bfd0e3] hover:bg-white hover:shadow-[0_6px_18px_rgba(20,38,60,0.06)] sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[15px] font-extrabold text-[#1e293b]">
                        {u.name || 'Unnamed User'}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          u.status === 'approved' && u.approved
                            ? 'bg-emerald-100 text-emerald-800'
                            : u.status === 'rejected'
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {u.status === 'approved' && u.approved
                          ? `Approved · ${u.role}`
                          : u.status === 'rejected'
                            ? 'Rejected'
                            : 'Pending Approval'}
                      </span>
                      {isSelfOrPrimary && (
                        <span className="rounded-full bg-[#e6eef8] px-2.5 py-0.5 text-[11px] font-bold text-[#1e40af]">
                          Primary Admin
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#475569]">
                      <span>
                        <strong>Email:</strong> {u.email}
                      </span>
                      <span>
                        <strong>Mobile:</strong> {u.mobile || 'Not provided'}
                      </span>
                      <span>
                        <strong>Requested:</strong> {formatFirestoreDate(u.createdAt)}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {tab === 'pending' && (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleApproveClick(u)}
                          className="rounded-[10px] bg-[#16a34a] px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-[#15803d] disabled:opacity-60"
                        >
                          {isBusy ? 'Approving…' : 'Approve'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onRejectUser(u)}
                          className="rounded-[10px] border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-bold text-rose-700 transition hover:bg-rose-100 disabled:opacity-60"
                        >
                          Reject
                        </button>
                      </>
                    )}

                    {tab === 'approved' && !isSelfOrPrimary && (
                      <>
                        {onChangeUserRole && u.role !== 'Admin' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onChangeUserRole(u, 'Admin')}
                            className="rounded-[10px] border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-bold text-blue-700 transition hover:bg-blue-100 disabled:opacity-60"
                          >
                            Make Admin
                          </button>
                        )}
                        {onChangeUserRole && u.role === 'Admin' && isPrimaryAdmin && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onChangeUserRole(u, 'Staff')}
                            className="rounded-[10px] border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-100 disabled:opacity-60"
                          >
                            Make Staff
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onRejectUser(u)}
                          className="rounded-[10px] border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700 transition hover:bg-rose-100 disabled:opacity-60"
                        >
                          Revoke Access
                        </button>
                      </>
                    )}

                    {tab === 'rejected' && (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleApproveClick(u)}
                          className="rounded-[10px] bg-[#16a34a] px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-[#15803d] disabled:opacity-60"
                        >
                          {isBusy ? 'Approving…' : 'Approve'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onDeleteUserRequest(u)}
                          className="rounded-[10px] border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-100 disabled:opacity-60"
                        >
                          Delete
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

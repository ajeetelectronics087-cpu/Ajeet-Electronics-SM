import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Building2,
  CheckCircle2,
  DatabaseBackup,
  FileText,
  History,
  Lock,
  Moon,
  Package,
  Palette,
  Plus,
  Receipt,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Trash2,
  Upload,
  Users,
  Warehouse,
} from 'lucide-react';
import {
  BLUEPRINT_LIMITS,
  BranchId,
  CompanyProfile,
  PAGE_SIZE_OPTIONS,
  PageSizeOption,
  UserProfile,
  UserRole,
  clampStr,
} from '../types/inventory';
import {
  AppSettings,
  CORE_PROTECTED_CATEGORIES,
  DashboardDateFilterOption,
  DateFormatOption,
  SETTINGS_LIMITS,
  SettingsSectionId,
} from '../types/settings';
import { compressLogoFileToDataUrl, logActivity, saveAppSettings } from '../services/settingsService';
import { formatFirestoreWriteError } from '../firebase';
import {
  ActivityLogsSection,
  BackupSettingsSection,
  DamagedStockPanel,
  SaveBar,
  SecuritySettingsSection,
  ToggleSwitch,
  UserManagementSection,
} from './SettingsSections';

const SECTION_NAV: {
  id: SettingsSectionId;
  label: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'company', label: 'Company Information', subtitle: 'Name, logo, GST & address', icon: Building2 },
  { id: 'users', label: 'User Management', subtitle: 'Roles, access & accounts', icon: Users },
  { id: 'products', label: 'Product & Category', subtitle: 'Categories, brands & units', icon: Package },
  { id: 'inventory', label: 'Inventory Settings', subtitle: 'Alerts & damaged stock', icon: Warehouse },
  { id: 'invoice', label: 'Invoice & Bill', subtitle: 'Prefixes, GST & print', icon: Receipt },
  { id: 'notifications', label: 'Notifications', subtitle: 'Low stock & move alerts', icon: Bell },
  { id: 'backup', label: 'Backup & Data', subtitle: 'Excel export, import & JSON', icon: DatabaseBackup },
  { id: 'security', label: 'Security Settings', subtitle: 'Password, OTP & sessions', icon: ShieldCheck },
  { id: 'logs', label: 'Activity Logs', subtitle: 'Audit trail & log cleanup', icon: History },
  { id: 'theme', label: 'Theme', subtitle: 'Light & Dark appearance', icon: Palette },
  { id: 'general', label: 'General Settings', subtitle: 'Date, timezone & defaults', icon: SlidersHorizontal },
];

export const SettingsModule: React.FC<{
  company: CompanyProfile;
  settings: AppSettings;
  currentUser: UserProfile;
  users: UserProfile[];
  branch: BranchId;
  isAdmin: boolean;
  isPrimaryAdmin: boolean;
  hasPasswordProvider: boolean;
  onSaveCompanyProfile: (patch: Partial<CompanyProfile>) => Promise<void>;
  onSaveAdminDetails: (name: string, mobile: string) => Promise<void>;
  onSetOrUpdatePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  onSendResetEmail: () => Promise<void>;
  onRefreshUsers: () => Promise<void>;
  onRestoreBackup: (snapshot: Record<string, unknown>) => Promise<void>;
  onRefreshAfterImport: () => void;
  onNotify: (msg: string) => void;
}> = ({
  company,
  settings,
  currentUser,
  users,
  branch,
  isAdmin,
  isPrimaryAdmin,
  hasPasswordProvider,
  onSaveCompanyProfile,
  onSaveAdminDetails,
  onSetOrUpdatePassword,
  onSendResetEmail,
  onRefreshUsers,
  onRestoreBackup,
  onRefreshAfterImport,
  onNotify,
}) => {
  const [activeSection, setActiveSection] = useState<SettingsSectionId>('company');
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [savingSection, setSavingSection] = useState<string | null>(null);

  // Company profile draft
  const [companyDraft, setCompanyDraft] = useState<CompanyProfile>(company);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  // Product settings local input states
  const [newCatName, setNewCatName] = useState('');
  const [newCatUnit, setNewCatUnit] = useState('Pcs');
  const [newBrand, setNewBrand] = useState('');
  const [brandCategory, setBrandCategory] = useState<string>('Solar Panel');
  const [newUnit, setNewUnit] = useState('');
  const [themeMode, setThemeMode] = useState<'light' | 'dark'>(() => {
    try {
      return localStorage.getItem('ae_theme_mode') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  const handleSelectTheme = (mode: 'light' | 'dark') => {
    setThemeMode(mode);
    try {
      localStorage.setItem('ae_theme_mode', mode);
    } catch {
      // Ignore storage access errors
    }
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('ae-theme-dark', mode === 'dark');
    }
    onNotify(`Theme switched to ${mode === 'dark' ? 'Dark Mode' : 'Light Mode'}.`);
  };

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  useEffect(() => {
    setCompanyDraft(company);
  }, [company]);

  const companyDirty = useMemo(
    () =>
      JSON.stringify({
        name: companyDraft.name,
        address: companyDraft.address,
        kanpurAddress: companyDraft.kanpurAddress || '',
        phone: companyDraft.phone,
        kanpurPhone: companyDraft.kanpurPhone || '',
        email: companyDraft.email,
        gst: companyDraft.gst,
        website: companyDraft.website,
        logoDataUrl: companyDraft.logoDataUrl || '',
      }) !==
      JSON.stringify({
        name: company.name,
        address: company.address,
        kanpurAddress: company.kanpurAddress || '',
        phone: company.phone,
        kanpurPhone: company.kanpurPhone || '',
        email: company.email,
        gst: company.gst,
        website: company.website,
        logoDataUrl: company.logoDataUrl || '',
      }),
    [companyDraft, company]
  );

  const sectionDirty = (key: keyof Pick<AppSettings, 'products' | 'inventory' | 'invoice' | 'notifications' | 'security' | 'general'>) =>
    JSON.stringify(draft[key]) !== JSON.stringify(settings[key]);

  if (!isAdmin) {
    return (
      <div className="rounded-[17px] border border-rose-200 bg-white p-10 text-center shadow-[0_3px_14px_rgba(20,35,55,0.035)]">
        <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-rose-50 text-rose-600">
          <Lock className="h-6 w-6" />
        </div>
        <h2 className="text-lg font-extrabold text-[#1e293b]">Admin Access Required</h2>
        <p className="mt-1 text-sm text-[#64748b]">
          Only administrators are authorized to view or modify portal settings.
        </p>
      </div>
    );
  }

  const actor = {
    uid: currentUser.uid,
    name: currentUser.name || currentUser.email,
    email: currentUser.email,
    role: currentUser.role,
  };

  const persistAppSettingsSection = async (
    sectionKey: keyof Pick<AppSettings, 'products' | 'inventory' | 'invoice' | 'notifications' | 'security' | 'general'>,
    label: string
  ) => {
    setSavingSection(sectionKey);
    try {
      const nextSettings: AppSettings = { ...settings, [sectionKey]: draft[sectionKey] };
      await saveAppSettings(nextSettings, currentUser.uid);
      await logActivity({
        actor,
        action: 'Settings Updated',
        productName: label,
        previousValue: 'Previous configuration',
        updatedValue: `${label} saved`,
        branch,
      });
      onNotify(`${label} saved successfully`);
    } catch (err) {
      onNotify(formatFirestoreWriteError(err));
    } finally {
      setSavingSection(null);
    }
  };

  const handleSaveCompany = async () => {
    setSavingSection('company');
    try {
      await onSaveCompanyProfile({
        name: clampStr(companyDraft.name || 'Ajeet Electronics', BLUEPRINT_LIMITS.COMPANY_NAME_MAX),
        address: clampStr(companyDraft.address, BLUEPRINT_LIMITS.COMPANY_ADDRESS_MAX),
        kanpurAddress: clampStr(companyDraft.kanpurAddress || '', BLUEPRINT_LIMITS.COMPANY_ADDRESS_MAX),
        phone: clampStr(companyDraft.phone, BLUEPRINT_LIMITS.VENDOR_PHONE_MAX),
        kanpurPhone: clampStr(companyDraft.kanpurPhone || '', BLUEPRINT_LIMITS.VENDOR_PHONE_MAX),
        email: clampStr(companyDraft.email, BLUEPRINT_LIMITS.EMAIL_MAX),
        gst: clampStr(companyDraft.gst, BLUEPRINT_LIMITS.COMPANY_GST_MAX).toUpperCase(),
        website: clampStr(companyDraft.website, BLUEPRINT_LIMITS.COMPANY_WEBSITE_MAX),
        logoDataUrl: companyDraft.logoDataUrl || '',
      });
      await logActivity({
        actor,
        action: 'Company Profile Updated',
        productName: companyDraft.name || 'Ajeet Electronics',
        previousValue: `${company.name} | GST: ${company.gst || '-'}`,
        updatedValue: `${companyDraft.name} | GST: ${companyDraft.gst || '-'}`,
        branch,
      });
    } catch (err) {
      onNotify(formatFirestoreWriteError(err));
    } finally {
      setSavingSection(null);
    }
  };

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingLogo(true);
    try {
      const dataUrl = await compressLogoFileToDataUrl(file);
      setCompanyDraft((prev) => ({ ...prev, logoDataUrl: dataUrl }));
      onNotify('Logo ready. Click Save Changes to apply across the portal.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Logo upload failed.');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleAddCategory = () => {
    const clean = newCatName.trim();
    if (!clean) return;
    if (draft.products.categories.length >= SETTINGS_LIMITS.CATEGORIES_MAX) {
      onNotify(`Maximum ${SETTINGS_LIMITS.CATEGORIES_MAX} categories reached.`);
      return;
    }
    if (draft.products.categories.some((c) => c.name.toLowerCase() === clean.toLowerCase())) {
      onNotify('Category already exists.');
      return;
    }
    setDraft((prev) => ({
      ...prev,
      products: {
        ...prev.products,
        categories: [
          ...prev.products.categories,
          {
            name: clean,
            protected: false,
            defaultUnit: newCatUnit || 'Pcs',
            lowStockThreshold: prev.products.lowStockThreshold,
          },
        ],
      },
    }));
    setNewCatName('');
  };

  const handleDeleteCategory = (catName: string) => {
    const isCore = CORE_PROTECTED_CATEGORIES.some(
      (c) => c.toLowerCase() === catName.toLowerCase()
    );
    if (isCore) {
      onNotify('Core inventory categories cannot be deleted.');
      return;
    }
    setDraft((prev) => ({
      ...prev,
      products: {
        ...prev.products,
        categories: prev.products.categories.filter((c) => c.name !== catName),
      },
    }));
  };

  const syncUnionBrands = (catMap: Record<string, string[]>): string[] => {
    const seen = new Map<string, string>();
    for (const list of Object.values(catMap)) {
      if (!Array.isArray(list)) continue;
      for (const b of list) {
        const clean = b.trim();
        if (clean && !seen.has(clean.toLowerCase())) seen.set(clean.toLowerCase(), clean);
      }
    }
    return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
  };

  const handleAddBrand = () => {
    const clean = newBrand.trim();
    if (!clean) return;
    const currentList = draft.products.categoryBrands?.[brandCategory] || [];
    if (currentList.some((b) => b.toLowerCase() === clean.toLowerCase())) {
      onNotify(`"${clean}" is already saved under ${brandCategory}.`);
      return;
    }
    setDraft((prev) => {
      const nextCatBrands = {
        ...(prev.products.categoryBrands || {}),
        [brandCategory]: [...(prev.products.categoryBrands?.[brandCategory] || []), clean],
      };
      return {
        ...prev,
        products: {
          ...prev.products,
          categoryBrands: nextCatBrands,
          brands: syncUnionBrands(nextCatBrands),
        },
      };
    });
    setNewBrand('');
  };

  const handleRemoveBrand = (catKey: string, brandName: string) => {
    setDraft((prev) => {
      const nextCatBrands = {
        ...(prev.products.categoryBrands || {}),
        [catKey]: (prev.products.categoryBrands?.[catKey] || []).filter((x) => x !== brandName),
      };
      return {
        ...prev,
        products: {
          ...prev.products,
          categoryBrands: nextCatBrands,
          brands: syncUnionBrands(nextCatBrands),
        },
      };
    });
  };

  const handleAddUnit = () => {
    const clean = newUnit.trim();
    if (!clean) return;
    if (draft.products.units.some((u) => u.toLowerCase() === clean.toLowerCase())) {
      onNotify('Unit already exists.');
      return;
    }
    setDraft((prev) => ({
      ...prev,
      products: { ...prev.products, units: [...prev.products.units, clean] },
    }));
    setNewUnit('');
  };

  const activeMeta = SECTION_NAV.find((s) => s.id === activeSection) || SECTION_NAV[0];
  const ActiveIcon = activeMeta.icon;

  return (
    <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
      {/* Left-Side Settings Navigation (horizontal scroll on mobile/tablet, vertical rail on desktop) */}
      <aside className="w-full shrink-0 rounded-[17px] border border-[#e9eef4] bg-white p-2.5 shadow-[0_3px_14px_rgba(20,35,55,0.035)] lg:sticky lg:top-4 lg:w-[270px]">
        <div className="hidden px-3 pb-2.5 pt-1.5 lg:block">
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#64748b]">
            System Settings
          </div>
          <div className="mt-0.5 text-xs text-[#94a3b8]">Ajeet Electronics SM · Admin</div>
        </div>
        <nav className="flex gap-1.5 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
          {SECTION_NAV.map((item) => {
            const Icon = item.icon;
            const selected = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveSection(item.id)}
                className={`flex shrink-0 items-center gap-3 rounded-xl px-3 py-2.5 text-left transition lg:w-full ${
                  selected
                    ? 'bg-[#111c2b] text-white shadow-sm'
                    : 'text-[#334155] hover:bg-[#f1f5f9]'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${selected ? 'text-[#38bdf8]' : 'text-[#64748b]'}`}
                />
                <div className="min-w-0">
                  <div className="whitespace-nowrap text-xs font-bold lg:text-[13px]">
                    {item.label}
                  </div>
                  <div
                    className={`hidden truncate text-[11px] lg:block ${
                      selected ? 'text-slate-300' : 'text-[#94a3b8]'
                    }`}
                  >
                    {item.subtitle}
                  </div>
                </div>
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Active Settings Card */}
      <section className="min-w-0 flex-1 rounded-[17px] border border-[#e9eef4] bg-white p-5 shadow-[0_3px_14px_rgba(20,35,55,0.035)] sm:p-6">
        <div className="mb-5 flex items-start gap-3 border-b border-[#e9eef4] pb-4">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#eef5ff] text-[#1b3044]">
            <ActiveIcon className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-lg font-extrabold text-[#1e293b] sm:text-xl">{activeMeta.label}</h2>
            <p className="text-xs text-[#64748b]">{activeMeta.subtitle}</p>
          </div>
        </div>

        {/* 1. COMPANY INFORMATION */}
        {activeSection === 'company' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-[#e6ecf2] bg-[#f8fafc] p-4">
              <img
                src={companyDraft.logoDataUrl || '/assets/logo.png'}
                alt="Company logo preview"
                className="h-16 w-16 rounded-xl border border-[#dce3eb] bg-white object-contain p-1 shadow-sm"
              />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-extrabold text-[#1e293b]">Company Logo</div>
                <p className="text-xs text-[#64748b]">
                  PNG, JPG, or WebP. Automatically compressed to fit cloud storage cleanly.
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <input
                    ref={logoInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={handleLogoFileChange}
                  />
                  <button
                    type="button"
                    disabled={uploadingLogo}
                    onClick={() => logoInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-[10px] bg-[#347ee8] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#2563eb] disabled:opacity-60"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {uploadingLogo ? 'Processing…' : 'Upload Logo'}
                  </button>
                  {companyDraft.logoDataUrl && (
                    <button
                      type="button"
                      onClick={() => setCompanyDraft((prev) => ({ ...prev, logoDataUrl: '' }))}
                      className="rounded-[10px] border border-[#dce3eb] bg-white px-3 py-1.5 text-xs font-bold text-[#475569] hover:bg-slate-50"
                    >
                      Reset to Default
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold text-[#475569]">Company Name *</label>
                <input
                  required
                  maxLength={BLUEPRINT_LIMITS.COMPANY_NAME_MAX}
                  value={companyDraft.name}
                  onChange={(e) => setCompanyDraft((p) => ({ ...p, name: e.target.value }))}
                  className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#475569]">GST Number</label>
                <input
                  maxLength={BLUEPRINT_LIMITS.COMPANY_GST_MAX}
                  value={companyDraft.gst}
                  onChange={(e) =>
                    setCompanyDraft((p) => ({ ...p, gst: e.target.value.toUpperCase() }))
                  }
                  className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm uppercase"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#475569]">
                  Gursahaiganj Mobile Number
                </label>
                <input
                  type="tel"
                  maxLength={BLUEPRINT_LIMITS.VENDOR_PHONE_MAX}
                  value={companyDraft.phone}
                  onChange={(e) => setCompanyDraft((p) => ({ ...p, phone: e.target.value }))}
                  className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#475569]">
                  Kanpur Mobile Number
                </label>
                <input
                  type="tel"
                  maxLength={BLUEPRINT_LIMITS.VENDOR_PHONE_MAX}
                  value={companyDraft.kanpurPhone || ''}
                  onChange={(e) => setCompanyDraft((p) => ({ ...p, kanpurPhone: e.target.value }))}
                  className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#475569]">Email Address</label>
                <input
                  type="email"
                  maxLength={BLUEPRINT_LIMITS.EMAIL_MAX}
                  value={companyDraft.email}
                  onChange={(e) => setCompanyDraft((p) => ({ ...p, email: e.target.value }))}
                  className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#475569]">Website</label>
                <input
                  type="url"
                  maxLength={BLUEPRINT_LIMITS.COMPANY_WEBSITE_MAX}
                  value={companyDraft.website}
                  onChange={(e) => setCompanyDraft((p) => ({ ...p, website: e.target.value }))}
                  placeholder="https://"
                  className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#475569]">
                  Business Address (Gursahaiganj)
                </label>
                <textarea
                  rows={2}
                  maxLength={BLUEPRINT_LIMITS.COMPANY_ADDRESS_MAX}
                  value={companyDraft.address}
                  onChange={(e) => setCompanyDraft((p) => ({ ...p, address: e.target.value }))}
                  className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#475569]">
                  Kanpur Branch Address
                </label>
                <textarea
                  rows={2}
                  maxLength={BLUEPRINT_LIMITS.COMPANY_ADDRESS_MAX}
                  value={companyDraft.kanpurAddress || ''}
                  onChange={(e) =>
                    setCompanyDraft((p) => ({ ...p, kanpurAddress: e.target.value }))
                  }
                  className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2.5 text-sm"
                />
              </div>
            </div>
            <p className="text-[11px] text-[#64748b]">
              Directly synced with the existing Company Profile (`settings/companyProfile`) and quotations.
            </p>
            <SaveBar
              dirty={companyDirty}
              saving={savingSection === 'company'}
              onSave={handleSaveCompany}
              onCancel={() => setCompanyDraft(company)}
            />
          </div>
        )}

        {/* 2. USER MANAGEMENT */}
        {activeSection === 'users' && (
          <UserManagementSection
            users={users}
            currentUser={currentUser}
            isPrimaryAdmin={isPrimaryAdmin}
            branch={branch}
            onRefreshUsers={onRefreshUsers}
            onNotify={onNotify}
          />
        )}

        {/* 3. PRODUCT & CATEGORY SETTINGS */}
        {activeSection === 'products' && (
          <div className="space-y-5">
            {/* Categories */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-extrabold text-[#1e293b]">Product Categories</h3>
                <span className="text-[11px] font-semibold text-[#64748b]">
                  Core 4 categories are protected and cannot be deleted
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder="New category name"
                  className="flex-1 min-w-[180px] rounded-[10px] border border-[#dfe5ed] px-3 py-2 text-sm"
                />
                <select
                  value={newCatUnit}
                  onChange={(e) => setNewCatUnit(e.target.value)}
                  className="rounded-[10px] border border-[#dfe5ed] px-3 py-2 text-sm font-semibold"
                >
                  {draft.products.units.map((u) => (
                    <option key={u} value={u}>
                      Unit: {u}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleAddCategory}
                  className="inline-flex items-center gap-1 rounded-[10px] bg-[#347ee8] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#2563eb]"
                >
                  <Plus className="h-3.5 w-3.5" /> Add Category
                </button>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {draft.products.categories.map((cat, idx) => (
                  <div
                    key={cat.name}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[#e6ecf2] bg-[#fcfdff] px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-sm font-bold text-[#1e293b]">
                        <span className="truncate">{cat.name}</span>
                        {cat.protected && (
                          <span className="rounded bg-[#eef5ff] px-1.5 py-0.5 text-[10px] font-bold text-[#1e40af]">
                            Core
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex items-center gap-2 text-[11px] text-[#64748b]">
                        <span>Low alert ≤</span>
                        <input
                          type="number"
                          min={0}
                          max={10000}
                          value={cat.lowStockThreshold}
                          onChange={(e) => {
                            const val = Math.max(0, Math.floor(Number(e.target.value) || 0));
                            setDraft((prev) => ({
                              ...prev,
                              products: {
                                ...prev.products,
                                categories: prev.products.categories.map((c, i) =>
                                  i === idx ? { ...c, lowStockThreshold: val } : c
                                ),
                              },
                            }));
                          }}
                          className="w-16 rounded border border-[#dce3eb] px-1.5 py-0.5 text-[11px] font-bold text-[#1e293b]"
                        />
                        <span>· Unit: {cat.defaultUnit}</span>
                      </div>
                    </div>
                    {!cat.protected && (
                      <button
                        type="button"
                        onClick={() => handleDeleteCategory(cat.name)}
                        className="rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-700 hover:bg-rose-100"
                        title="Delete category"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Category-Wise Brands */}
            <div className="space-y-3 border-t border-[#edf2f7] pt-4">
              <div>
                <h3 className="m-0 text-sm font-extrabold text-[#1e293b]">
                  Category-Wise Brands
                </h3>
                <p className="m-0 mt-0.5 text-xs text-[#64748b]">
                  Har category ke brands alag se save karein — Stock Inward me category select karte
                  hi sirf usi ke brands dropdown me dikhenge.
                </p>
              </div>

              <div className="flex flex-wrap gap-1.5 rounded-xl bg-[#f1f5f9] p-1">
                {['Solar Panel', 'Inverter', 'Battery', 'Other Item'].map((cName) => {
                  const active = brandCategory === cName;
                  const count = (draft.products.categoryBrands?.[cName] || []).length;
                  return (
                    <button
                      key={cName}
                      type="button"
                      onClick={() => setBrandCategory(cName)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-bold whitespace-nowrap transition ${
                        active
                          ? 'bg-white text-[#0f172a] shadow-sm'
                          : 'text-[#64748b] hover:text-[#0f172a]'
                      }`}
                    >
                      {cName} ({count})
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap gap-2">
                <input
                  value={newBrand}
                  onChange={(e) => setNewBrand(e.target.value)}
                  placeholder={`Add ${brandCategory} brand...`}
                  className="flex-1 min-w-[200px] rounded-[10px] border border-[#dfe5ed] px-3 py-2 text-sm"
                />
                <button
                  type="button"
                  onClick={handleAddBrand}
                  className="inline-flex items-center gap-1 rounded-[10px] bg-[#1b3044] px-3.5 py-2 text-xs font-bold text-white"
                >
                  <Plus className="h-3.5 w-3.5" /> Add to {brandCategory}
                </button>
              </div>

              <div className="flex flex-wrap gap-2">
                {(draft.products.categoryBrands?.[brandCategory] || []).length === 0 ? (
                  <p className="m-0 text-xs text-[#64748b]">
                    Abhi {brandCategory} me koi brand saved nahi hai. Upar se brand add karein aur
                    Save Changes dabayein.
                  </p>
                ) : (
                  (draft.products.categoryBrands?.[brandCategory] || []).map((b) => (
                    <span
                      key={b}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#dce3eb] bg-[#f8fafc] px-2.5 py-1 text-xs font-bold text-[#334155]"
                    >
                      {b}
                      <button
                        type="button"
                        onClick={() => handleRemoveBrand(brandCategory, b)}
                        className="text-slate-400 hover:text-rose-600"
                        aria-label={`Remove ${b} from ${brandCategory}`}
                      >
                        ×
                      </button>
                    </span>
                  ))
                )}
              </div>
            </div>

            {/* Units */}
            <div className="space-y-2.5 border-t border-[#edf2f7] pt-4">
              <h3 className="text-sm font-extrabold text-[#1e293b]">Product Units</h3>
              <div className="flex flex-wrap gap-2">
                <input
                  value={newUnit}
                  onChange={(e) => setNewUnit(e.target.value)}
                  placeholder="Add unit (e.g. Coil, Drum)"
                  className="flex-1 min-w-[180px] rounded-[10px] border border-[#dfe5ed] px-3 py-2 text-sm"
                />
                <button
                  type="button"
                  onClick={handleAddUnit}
                  className="inline-flex items-center gap-1 rounded-[10px] bg-[#1b3044] px-3.5 py-2 text-xs font-bold text-white"
                >
                  <Plus className="h-3.5 w-3.5" /> Add Unit
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {draft.products.units.map((u) => (
                  <span
                    key={u}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#dce3eb] bg-[#f8fafc] px-2.5 py-1 text-xs font-bold text-[#334155]"
                  >
                    {u}
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          products: {
                            ...prev.products,
                            units: prev.products.units.filter((x) => x !== u),
                          },
                        }))
                      }
                      className="text-slate-400 hover:text-rose-600"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            </div>

            {/* Codes & Serial Rules */}
            <div className="grid grid-cols-1 gap-3.5 border-t border-[#edf2f7] pt-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="mb-1 block text-xs font-bold text-[#475569]">
                  Product Code Prefix
                </label>
                <input
                  maxLength={SETTINGS_LIMITS.PREFIX_MAX}
                  value={draft.products.productCodePrefix}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      products: { ...p.products, productCodePrefix: e.target.value },
                    }))
                  }
                  className="w-full rounded-[10px] border border-[#dfe5ed] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#475569]">
                  Serial Number Prefix
                </label>
                <input
                  maxLength={SETTINGS_LIMITS.PREFIX_MAX}
                  value={draft.products.serialPrefix}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      products: { ...p.products, serialPrefix: e.target.value },
                    }))
                  }
                  className="w-full rounded-[10px] border border-[#dfe5ed] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#475569]">
                  Min Serial Length
                </label>
                <input
                  type="number"
                  min={1}
                  max={40}
                  value={draft.products.serialMinLength}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      products: {
                        ...p.products,
                        serialMinLength: Math.max(1, Math.min(40, Number(e.target.value) || 4)),
                      },
                    }))
                  }
                  className="w-full rounded-[10px] border border-[#dfe5ed] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#475569]">
                  Default Low Stock Threshold
                </label>
                <input
                  type="number"
                  min={0}
                  max={10000}
                  value={draft.products.lowStockThreshold}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      products: {
                        ...p.products,
                        lowStockThreshold: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                      },
                    }))
                  }
                  className="w-full rounded-[10px] border border-[#dfe5ed] px-3 py-2 text-sm"
                />
              </div>
            </div>
            <ToggleSwitch
              label="Allow Duplicate Serial Numbers"
              description="Off (recommended) prevents duplicate battery/inverter serial numbers."
              checked={draft.products.allowDuplicateSerials}
              onChange={(v) =>
                setDraft((p) => ({ ...p, products: { ...p.products, allowDuplicateSerials: v } }))
              }
            />
            <SaveBar
              dirty={sectionDirty('products')}
              saving={savingSection === 'products'}
              onSave={() => persistAppSettingsSection('products', 'Product & Category Settings')}
              onCancel={() => setDraft((p) => ({ ...p, products: settings.products }))}
            />
          </div>
        )}

        {/* 4. INVENTORY SETTINGS */}
        {activeSection === 'inventory' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold text-[#475569]">
                  Minimum Stock Alert Quantity
                </label>
                <input
                  type="number"
                  min={0}
                  max={10000}
                  value={draft.inventory.minimumStockAlert}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      inventory: {
                        ...p.inventory,
                        minimumStockAlert: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                      },
                    }))
                  }
                  className="w-full rounded-[10px] border border-[#dfe5ed] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#475569]">
                  Opening Stock Configuration
                </label>
                <select
                  value={draft.inventory.openingStockMode}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      inventory: {
                        ...p.inventory,
                        openingStockMode: e.target.value as AppSettings['inventory']['openingStockMode'],
                      },
                    }))
                  }
                  className="w-full rounded-[10px] border border-[#dfe5ed] px-3 py-2 text-sm font-semibold"
                >
                  <option value="allow_anytime">Allow Anytime via Stock Inward</option>
                  <option value="admin_only">Admin Only Opening Stock</option>
                  <option value="locked">Locked (No New Opening Stock)</option>
                </select>
              </div>
            </div>

            <div className="space-y-2 rounded-xl border border-[#e6ecf2] bg-[#fcfdff] p-3.5">
              <div className="text-xs font-bold text-[#475569]">Stock Adjustment Permissions</div>
              <div className="flex flex-wrap gap-3">
                {(['Admin', 'Manager', 'Staff'] as UserRole[]).map((role) => {
                  const checked =
                    role === 'Admin' || draft.inventory.stockAdjustmentRoles.includes(role);
                  return (
                    <label
                      key={role}
                      className="flex cursor-pointer items-center gap-2 text-xs font-bold text-[#334155]"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={role === 'Admin'}
                        onChange={(e) =>
                          setDraft((p) => {
                            const cur = new Set(p.inventory.stockAdjustmentRoles);
                            if (e.target.checked) cur.add(role);
                            else cur.delete(role);
                            cur.add('Admin');
                            return {
                              ...p,
                              inventory: {
                                ...p.inventory,
                                stockAdjustmentRoles: Array.from(cur),
                              },
                            };
                          })
                        }
                      />
                      {role}
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <ToggleSwitch
                label="Low Stock Alert Configuration"
                description="Highlight items below the minimum stock alert quantity."
                checked={draft.inventory.enableLowStockAlert}
                onChange={(v) =>
                  setDraft((p) => ({
                    ...p,
                    inventory: { ...p.inventory, enableLowStockAlert: v },
                  }))
                }
              />
              <ToggleSwitch
                label="Out of Stock Alert Configuration"
                description="Flag zero-quantity SKUs in dashboard alerts."
                checked={draft.inventory.enableOutOfStockAlert}
                onChange={(v) =>
                  setDraft((p) => ({
                    ...p,
                    inventory: { ...p.inventory, enableOutOfStockAlert: v },
                  }))
                }
              />
              <ToggleSwitch
                label="Stock Movement Tracking"
                description="Log every inward/outward movement inside Activity Logs."
                checked={draft.inventory.trackStockMovements}
                onChange={(v) =>
                  setDraft((p) => ({
                    ...p,
                    inventory: { ...p.inventory, trackStockMovements: v },
                  }))
                }
              />
              <ToggleSwitch
                label="Damaged Stock Management"
                description="Show the damaged/warranty unit register below."
                checked={draft.inventory.enableDamagedStockTracking}
                onChange={(v) =>
                  setDraft((p) => ({
                    ...p,
                    inventory: { ...p.inventory, enableDamagedStockTracking: v },
                  }))
                }
              />
            </div>

            <SaveBar
              dirty={sectionDirty('inventory')}
              saving={savingSection === 'inventory'}
              onSave={() => persistAppSettingsSection('inventory', 'Inventory Settings')}
              onCancel={() => setDraft((p) => ({ ...p, inventory: settings.inventory }))}
            />

            {draft.inventory.enableDamagedStockTracking && (
              <DamagedStockPanel branch={branch} currentUser={currentUser} onNotify={onNotify} />
            )}
          </div>
        )}

        {/* 5. INVOICE & BILL SETTINGS */}
        {activeSection === 'invoice' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-bold text-[#475569]">
                  Invoice Number Prefix
                </label>
                <input
                  maxLength={SETTINGS_LIMITS.PREFIX_MAX}
                  value={draft.invoice.invoicePrefix}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      invoice: { ...p.invoice, invoicePrefix: e.target.value },
                    }))
                  }
                  className="w-full rounded-[10px] border border-[#dfe5ed] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#475569]">
                  Sales Invoice Prefix
                </label>
                <input
                  maxLength={SETTINGS_LIMITS.PREFIX_MAX}
                  value={draft.invoice.salesInvoicePrefix}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      invoice: { ...p.invoice, salesInvoicePrefix: e.target.value },
                    }))
                  }
                  className="w-full rounded-[10px] border border-[#dfe5ed] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#475569]">
                  Purchase Invoice Prefix
                </label>
                <input
                  maxLength={SETTINGS_LIMITS.PREFIX_MAX}
                  value={draft.invoice.purchaseInvoicePrefix}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      invoice: { ...p.invoice, purchaseInvoicePrefix: e.target.value },
                    }))
                  }
                  className="w-full rounded-[10px] border border-[#dfe5ed] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#475569]">
                  Next Invoice Sequence
                </label>
                <input
                  type="number"
                  min={1}
                  value={draft.invoice.nextInvoiceNumber}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      invoice: {
                        ...p.invoice,
                        nextInvoiceNumber: Math.max(1, Math.floor(Number(e.target.value) || 1)),
                      },
                    }))
                  }
                  className="w-full rounded-[10px] border border-[#dfe5ed] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#475569]">
                  Default GST Rate (%)
                </label>
                <select
                  value={draft.invoice.defaultGstRate}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      invoice: { ...p.invoice, defaultGstRate: Number(e.target.value) },
                    }))
                  }
                  className="w-full rounded-[10px] border border-[#dfe5ed] px-3 py-2 text-sm font-semibold"
                >
                  {[0, 5, 12, 18, 28].map((r) => (
                    <option key={r} value={r}>
                      {r}% GST
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#475569]">
                  Default Payment Mode
                </label>
                <select
                  value={draft.invoice.defaultPaymentMode}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      invoice: {
                        ...p.invoice,
                        defaultPaymentMode: e.target.value as AppSettings['invoice']['defaultPaymentMode'],
                      },
                    }))
                  }
                  className="w-full rounded-[10px] border border-[#dfe5ed] px-3 py-2 text-sm font-semibold"
                >
                  {['UPI', 'Cash', 'Bank Transfer', 'Credit', 'Cheque'].map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#475569]">
                  Invoice Print Format
                </label>
                <select
                  value={draft.invoice.printFormat}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      invoice: {
                        ...p.invoice,
                        printFormat: e.target.value as AppSettings['invoice']['printFormat'],
                      },
                    }))
                  }
                  className="w-full rounded-[10px] border border-[#dfe5ed] px-3 py-2 text-sm font-semibold"
                >
                  <option value="A4">A4 Standard GST Invoice</option>
                  <option value="A5">A5 Half-Page Bill</option>
                  <option value="Thermal 80mm">Thermal 80mm Receipt</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#475569]">
                  GST Calculation Mode
                </label>
                <select
                  value={draft.invoice.gstCalculationMode}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      invoice: {
                        ...p.invoice,
                        gstCalculationMode: e.target.value as 'exclusive' | 'inclusive',
                      },
                    }))
                  }
                  className="w-full rounded-[10px] border border-[#dfe5ed] px-3 py-2 text-sm font-semibold"
                >
                  <option value="exclusive">Exclusive (Add GST on Top)</option>
                  <option value="inclusive">Inclusive (GST Included in Price)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <ToggleSwitch
                label="Enable GST on Invoices"
                checked={draft.invoice.enableGst}
                onChange={(v) =>
                  setDraft((p) => ({ ...p, invoice: { ...p.invoice, enableGst: v } }))
                }
              />
              <ToggleSwitch
                label="Show Company Logo on Invoices"
                checked={draft.invoice.showLogoOnInvoice}
                onChange={(v) =>
                  setDraft((p) => ({ ...p, invoice: { ...p.invoice, showLogoOnInvoice: v } }))
                }
              />
              <ToggleSwitch
                label="Show Bank Details on Invoices"
                checked={draft.invoice.showBankDetailsOnInvoice}
                onChange={(v) =>
                  setDraft((p) => ({
                    ...p,
                    invoice: { ...p.invoice, showBankDetailsOnInvoice: v },
                  }))
                }
              />
            </div>

            <div>
              <label className="mb-1 flex items-center gap-1.5 text-xs font-bold text-[#475569]">
                <FileText className="h-3.5 w-3.5" /> Invoice Terms & Conditions
              </label>
              <textarea
                rows={3}
                maxLength={SETTINGS_LIMITS.TERMS_MAX}
                value={draft.invoice.termsAndConditions}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    invoice: { ...p.invoice, termsAndConditions: e.target.value },
                  }))
                }
                className="w-full rounded-[11px] border border-[#dfe5ed] px-3 py-2 text-sm"
              />
            </div>

            <SaveBar
              dirty={sectionDirty('invoice')}
              saving={savingSection === 'invoice'}
              onSave={() => persistAppSettingsSection('invoice', 'Invoice & Bill Settings')}
              onCancel={() => setDraft((p) => ({ ...p, invoice: settings.invoice }))}
            />
          </div>
        )}

        {/* 6. NOTIFICATION SETTINGS */}
        {activeSection === 'notifications' && (
          <div className="space-y-3">
            <ToggleSwitch
              label="Low Stock Notifications"
              description="Notify when product quantities drop below the configured threshold."
              checked={draft.notifications.lowStockNotifications}
              onChange={(v) =>
                setDraft((p) => ({
                  ...p,
                  notifications: { ...p.notifications, lowStockNotifications: v },
                }))
              }
            />
            <ToggleSwitch
              label="Out of Stock Alerts"
              description="Highlight products immediately when quantity reaches zero."
              checked={draft.notifications.outOfStockAlerts}
              onChange={(v) =>
                setDraft((p) => ({
                  ...p,
                  notifications: { ...p.notifications, outOfStockAlerts: v },
                }))
              }
            />
            <ToggleSwitch
              label="New Product Alerts"
              description="Trigger a confirmation alert whenever a new SKU is created."
              checked={draft.notifications.newProductAlerts}
              onChange={(v) =>
                setDraft((p) => ({
                  ...p,
                  notifications: { ...p.notifications, newProductAlerts: v },
                }))
              }
            />
            <ToggleSwitch
              label="Stock Inward Notifications"
              description="Notify when stock purchases or replacements are recorded."
              checked={draft.notifications.stockInwardNotifications}
              onChange={(v) =>
                setDraft((p) => ({
                  ...p,
                  notifications: { ...p.notifications, stockInwardNotifications: v },
                }))
              }
            />
            <ToggleSwitch
              label="Stock Outward Notifications"
              description="Notify when sales or stock issues are recorded."
              checked={draft.notifications.stockOutwardNotifications}
              onChange={(v) =>
                setDraft((p) => ({
                  ...p,
                  notifications: { ...p.notifications, stockOutwardNotifications: v },
                }))
              }
            />
            <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
              <div className="rounded-xl border border-[#e6ecf2] bg-[#fcfdff] p-3">
                <label className="mb-1 block text-xs font-bold text-[#475569]">
                  Low Stock Digest Frequency
                </label>
                <select
                  value={draft.notifications.lowStockDigestFrequency}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      notifications: {
                        ...p.notifications,
                        lowStockDigestFrequency: e.target.value as 'instant' | 'daily' | 'weekly',
                      },
                    }))
                  }
                  className="w-full rounded-[10px] border border-[#dfe5ed] bg-white px-3 py-2 text-sm font-semibold"
                >
                  <option value="instant">Instant</option>
                  <option value="daily">Daily Summary</option>
                  <option value="weekly">Weekly Summary</option>
                </select>
              </div>
              <ToggleSwitch
                label="In-App Alert Banners"
                description="Show toast & banner alerts inside the portal."
                checked={draft.notifications.inAppBannerEnabled}
                onChange={(v) =>
                  setDraft((p) => ({
                    ...p,
                    notifications: { ...p.notifications, inAppBannerEnabled: v },
                  }))
                }
              />
            </div>
            <SaveBar
              dirty={sectionDirty('notifications')}
              saving={savingSection === 'notifications'}
              onSave={() => persistAppSettingsSection('notifications', 'Notification Settings')}
              onCancel={() => setDraft((p) => ({ ...p, notifications: settings.notifications }))}
            />
          </div>
        )}

        {/* 7. BACKUP & DATA MANAGEMENT */}
        {activeSection === 'backup' && (
          <BackupSettingsSection
            branch={branch}
            company={company}
            settings={settings}
            users={users}
            currentUser={currentUser}
            onRestoreBackup={onRestoreBackup}
            onRefreshAfterImport={onRefreshAfterImport}
            onNotify={onNotify}
          />
        )}

        {/* 8. SECURITY SETTINGS */}
        {activeSection === 'security' && (
          <SecuritySettingsSection
            currentUser={currentUser}
            adminMobile={company.adminMobile}
            hasPasswordProvider={hasPasswordProvider}
            security={draft.security}
            onChangeSecurity={(security) => setDraft((p) => ({ ...p, security }))}
            onSaveSecurity={() => persistAppSettingsSection('security', 'Security Settings')}
            onResetSecurity={() => setDraft((p) => ({ ...p, security: settings.security }))}
            securityDirty={sectionDirty('security')}
            securitySaving={savingSection === 'security'}
            onSaveAdminDetails={onSaveAdminDetails}
            onSetOrUpdatePassword={onSetOrUpdatePassword}
            onSendResetEmail={onSendResetEmail}
            onNotify={onNotify}
          />
        )}

        {/* 9. ACTIVITY LOGS */}
        {activeSection === 'logs' && <ActivityLogsSection onNotify={onNotify} />}

        {/* 10. THEME */}
        {activeSection === 'theme' && (
          <div className="space-y-5">
            <div className="rounded-xl border border-[#e2e8f0] bg-[#f8fafc] px-4 py-3 text-xs text-[#475569]">
              Choose your preferred workspace appearance. Your selection is saved automatically on this device and applies across the portal. Printed invoices and quotations always remain crisp white for clear printing.
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {/* Light Mode Card */}
              <button
                type="button"
                onClick={() => handleSelectTheme('light')}
                className={`group relative flex flex-col overflow-hidden rounded-2xl border-2 text-left transition ${
                  themeMode === 'light'
                    ? 'border-[#1d4ed8] shadow-[0_10px_28px_rgba(29,78,216,0.16)]'
                    : 'border-[#e2e8f0] hover:border-[#94a3b8]'
                }`}
              >
                <div className="relative h-28 w-full overflow-hidden bg-gradient-to-br from-[#f8fafc] via-[#f1f5f9] to-[#e2e8f0] p-3">
                  <div className="flex h-full overflow-hidden rounded-lg border border-[#d8e1ec] bg-white shadow-sm">
                    <div className="w-10 bg-[#111c2b] p-1.5">
                      <div className="mb-1.5 h-2 w-full rounded bg-white/30" />
                      <div className="mb-1 h-1.5 w-5 rounded bg-white/20" />
                      <div className="h-1.5 w-6 rounded bg-[#38bdf8]/70" />
                    </div>
                    <div className="flex-1 p-2">
                      <div className="mb-2 h-2 w-20 rounded bg-[#1e293b]/75" />
                      <div className="grid grid-cols-3 gap-1.5">
                        <div className="h-8 rounded border border-[#e2e8f0] bg-[#f8fafc]" />
                        <div className="h-8 rounded border border-[#e2e8f0] bg-[#f8fafc]" />
                        <div className="h-8 rounded border border-[#e2e8f0] bg-[#f8fafc]" />
                      </div>
                      <div className="mt-2 h-3 w-full rounded bg-[#eef2f7]" />
                    </div>
                  </div>
                  {themeMode === 'light' && (
                    <span className="absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-full bg-[#1d4ed8] px-2.5 py-0.5 text-[10px] font-bold text-white shadow">
                      <CheckCircle2 className="h-3 w-3" /> Active
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-3 bg-white px-4 py-3.5">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#fef3c7] text-[#d97706]">
                    <Sun className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-extrabold text-[#111c2b]">Light Mode</div>
                    <div className="text-xs text-[#64748b]">Clean bright ERP surface with high readability</div>
                  </div>
                </div>
              </button>

              {/* Dark Mode Card */}
              <button
                type="button"
                onClick={() => handleSelectTheme('dark')}
                className={`group relative flex flex-col overflow-hidden rounded-2xl border-2 text-left transition ${
                  themeMode === 'dark'
                    ? 'border-[#38bdf8] shadow-[0_10px_28px_rgba(14,165,233,0.22)]'
                    : 'border-[#e2e8f0] hover:border-[#64748b]'
                }`}
              >
                <div className="relative h-28 w-full overflow-hidden bg-gradient-to-br from-[#0b1220] via-[#111d33] to-[#1e293b] p-3">
                  <div className="flex h-full overflow-hidden rounded-lg border border-[#2a3b56] bg-[#131f33] shadow-sm">
                    <div className="w-10 bg-[#080f1a] p-1.5">
                      <div className="mb-1.5 h-2 w-full rounded bg-slate-400/40" />
                      <div className="mb-1 h-1.5 w-5 rounded bg-slate-500/40" />
                      <div className="h-1.5 w-6 rounded bg-[#38bdf8]/80" />
                    </div>
                    <div className="flex-1 p-2">
                      <div className="mb-2 h-2 w-20 rounded bg-slate-200/80" />
                      <div className="grid grid-cols-3 gap-1.5">
                        <div className="h-8 rounded border border-[#263854] bg-[#0f1a2c]" />
                        <div className="h-8 rounded border border-[#263854] bg-[#0f1a2c]" />
                        <div className="h-8 rounded border border-[#263854] bg-[#0f1a2c]" />
                      </div>
                      <div className="mt-2 h-3 w-full rounded bg-[#1d2d45]" />
                    </div>
                  </div>
                  {themeMode === 'dark' && (
                    <span className="absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-full bg-[#0284c7] px-2.5 py-0.5 text-[10px] font-bold text-white shadow">
                      <CheckCircle2 className="h-3 w-3" /> Active
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-3 bg-white px-4 py-3.5">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0f172a] text-[#38bdf8]">
                    <Moon className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-extrabold text-[#111c2b]">Dark Mode</div>
                    <div className="text-xs text-[#64748b]">Sleek navy-slate interface for low-light comfort</div>
                  </div>
                </div>
              </button>
            </div>
          </div>
        )}

        {/* 11. GENERAL SETTINGS */}
        {activeSection === 'general' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold text-[#475569]">Date Format</label>
                <select
                  value={draft.general.dateFormat}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      general: { ...p.general, dateFormat: e.target.value as DateFormatOption },
                    }))
                  }
                  className="w-full rounded-[10px] border border-[#dfe5ed] px-3 py-2.5 text-sm font-semibold"
                >
                  <option value="DD/MM/YYYY">DD/MM/YYYY (Indian Standard)</option>
                  <option value="DD-MM-YYYY">DD-MM-YYYY</option>
                  <option value="YYYY-MM-DD">YYYY-MM-DD (ISO)</option>
                  <option value="MM/DD/YYYY">MM/DD/YYYY</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#475569]">Time Zone</label>
                <select
                  value={draft.general.timeZone}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      general: { ...p.general, timeZone: e.target.value },
                    }))
                  }
                  className="w-full rounded-[10px] border border-[#dfe5ed] px-3 py-2.5 text-sm font-semibold"
                >
                  <option value="Asia/Kolkata">Asia/Kolkata (IST +05:30)</option>
                  <option value="UTC">UTC</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#475569]">Language</label>
                <select
                  value={draft.general.language}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      general: {
                        ...p.general,
                        language: e.target.value as AppSettings['general']['language'],
                      },
                    }))
                  }
                  className="w-full rounded-[10px] border border-[#dfe5ed] px-3 py-2.5 text-sm font-semibold"
                >
                  <option value="en">English</option>
                  <option value="hinglish">Hinglish (Hindi + English)</option>
                  <option value="hi">Hindi (हिन्दी)</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#475569]">
                  Default Items Per Page
                </label>
                <select
                  value={draft.general.defaultItemsPerPage}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      general: {
                        ...p.general,
                        defaultItemsPerPage: Number(e.target.value) as PageSizeOption,
                      },
                    }))
                  }
                  className="w-full rounded-[10px] border border-[#dfe5ed] px-3 py-2.5 text-sm font-semibold"
                >
                  {PAGE_SIZE_OPTIONS.map((n) => (
                    <option key={n} value={n}>
                      {n} items per page
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-bold text-[#475569]">
                  Default Dashboard Date Filter
                </label>
                <select
                  value={draft.general.defaultDashboardDateFilter}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      general: {
                        ...p.general,
                        defaultDashboardDateFilter: e.target.value as DashboardDateFilterOption,
                      },
                    }))
                  }
                  className="w-full rounded-[10px] border border-[#dfe5ed] px-3 py-2.5 text-sm font-semibold"
                >
                  <option value="today">Today</option>
                  <option value="7days">Last 7 Days</option>
                  <option value="30days">Last 30 Days</option>
                  <option value="thisMonth">This Month</option>
                  <option value="all">All Time</option>
                </select>
              </div>
            </div>
            <SaveBar
              dirty={sectionDirty('general')}
              saving={savingSection === 'general'}
              onSave={() => persistAppSettingsSection('general', 'General Settings')}
              onCancel={() => setDraft((p) => ({ ...p, general: settings.general }))}
            />
          </div>
        )}
      </section>
    </div>
  );
};

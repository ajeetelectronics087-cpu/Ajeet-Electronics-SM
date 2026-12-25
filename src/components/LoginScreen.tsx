import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertCircle,
  ArrowLeft,
  BatteryCharging,
  Building2,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Loader2,
  MailCheck,
  ShieldAlert,
  Sun,
  Zap,
} from 'lucide-react';
import solarPanelsImg from '../assets/images/login_solar_panels_1798197735743.jpg';
import solarBatteryImg from '../assets/images/login_solar_battery_1798197736704.jpg';
import solarInverterImg from '../assets/images/login_solar_inverter_1798197735611.jpg';
import {
  BLUEPRINT_LIMITS,
  BranchId,
  UserProfile,
  maskEmailAddress,
  normalizePhoneNumber,
} from '../types/inventory';

interface LoginScreenProps {
  firebaseUser: User | null;
  isEmailVerified: boolean;
  userProfile: UserProfile | null;
  authLoading: boolean;
  loginSuccess?: boolean;
  selectedBranch?: BranchId;
  onSelectBranch?: (branch: BranchId) => void;
  onGoogleSignIn?: () => Promise<void>;
  onPasswordSignIn: (identifier: string, password: string) => Promise<void>;
  onPasswordSignUp?: (name: string, mobile: string, email: string, password: string) => Promise<void>;
  onSendSignupOtp?: (
    name: string,
    mobile: string,
    email: string,
    password: string,
    recaptchaContainerId: string
  ) => Promise<void>;
  onConfirmSignupOtp?: (otp: string) => Promise<void>;
  onCancelSignupOtp?: () => void;
  onResetPassword: (identifier: string) => Promise<string>;
  onResendVerification: () => Promise<void>;
  onReloadVerification: () => Promise<void>;
  onSubmitStaffRequest: (name: string, mobile: string) => Promise<void>;
  onSignOut: () => Promise<void>;
  onNotify: (msg: string) => void;
}

type AuthTab = 'login' | 'forgot';

const REMEMBER_STORAGE_KEY = 'ae_remember_identifier';

const DesktopLogoBadge: React.FC = () => {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div className="flex flex-col items-center text-center">
      <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-slate-200/90 bg-white p-2 shadow-[0_8px_24px_rgba(15,36,68,0.12)] ring-4 ring-[#eff4fb]">
        {imgFailed ? (
          <Building2 className="h-8 w-8 text-[#0f2b4d]" aria-hidden="true" />
        ) : (
          <img
            src="/assets/logo.png"
            alt="Ajeet Electronics SM"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-full w-full select-none object-contain"
          />
        )}
      </div>
      <div className="ae-display-font mt-3 text-[19px] font-extrabold leading-tight tracking-[0.06em] text-[#0f2444] uppercase">
        Ajeet Electronics SM
      </div>
      <div className="mt-1.5 h-[2.5px] w-12 rounded-full bg-gradient-to-r from-[#10335c] via-[#1d5bd6] to-[#38bdf8]" />
    </div>
  );
};

const MobileHeaderLogo: React.FC = () => {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div className="flex flex-col items-center justify-center text-center">
      <div className="flex h-[74px] w-[74px] shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-white p-2 shadow-[0_12px_30px_rgba(0,0,0,0.28)] ring-2 ring-white/35">
        {imgFailed ? (
          <Building2 className="h-9 w-9 text-[#10335c]" aria-hidden="true" />
        ) : (
          <img
            src="/assets/logo.png"
            alt="Ajeet Electronics SM"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-full w-full select-none object-contain"
          />
        )}
      </div>
      <div className="ae-display-font mt-3.5 text-[21px] font-extrabold leading-tight tracking-[0.07em] text-white uppercase sm:text-[24px]">
        Ajeet Electronics SM
      </div>
      <div className="mt-2 h-[2.5px] w-14 rounded-full bg-gradient-to-r from-sky-400/60 via-white/90 to-sky-400/60" />
    </div>
  );
};

interface ShowcaseSlide {
  id: 'panels' | 'battery' | 'inverter';
  tabLabel: string;
  eyebrow: string;
  titleLine1: string;
  titleLine2: string;
  description: string;
  specCaption: string;
  imageSrc: string;
  imageAlt: string;
  accentBar: string;
  fallbackGradient: string;
  Icon: React.ComponentType<{ className?: string }>;
}

const SHOWCASE_SLIDES: ShowcaseSlide[] = [
  {
    id: 'panels',
    tabLabel: 'Panels',
    eyebrow: 'Photovoltaic Inventory',
    titleLine1: 'High-Efficiency',
    titleLine2: 'Solar Panels',
    description:
      'Organize monocrystalline, bifacial, and TOPCon modules by brand and wattage with date-wise inward ledgers.',
    specCaption: 'Brand & Wattage Auto-Totaling · Multi-Branch Sync',
    imageSrc: solarPanelsImg,
    imageAlt: 'High-efficiency monocrystalline solar panel array installed on a modern rooftop',
    accentBar: 'from-sky-400 via-blue-400 to-cyan-300',
    fallbackGradient: 'from-[#0e2d56] via-[#174378] to-[#0a1b34]',
    Icon: Sun,
  },
  {
    id: 'battery',
    tabLabel: 'Battery',
    eyebrow: 'Energy Storage',
    titleLine1: 'Long-Life',
    titleLine2: 'Solar Batteries',
    description:
      'Track tubular and lithium battery banks across branches with capacity ratings, serial history, and warranty entries.',
    specCaption: 'Capacity (Ah) Ledger · Serial Number Tracking',
    imageSrc: solarBatteryImg,
    imageAlt: 'Modern wall-mounted lithium solar energy storage battery unit',
    accentBar: 'from-emerald-400 via-teal-400 to-sky-300',
    fallbackGradient: 'from-[#0b2a34] via-[#113f4b] to-[#081726]',
    Icon: BatteryCharging,
  },
  {
    id: 'inverter',
    tabLabel: 'Inverter',
    eyebrow: 'Power Conversion',
    titleLine1: 'Smart Solar',
    titleLine2: 'Inverters',
    description:
      'Manage on-grid, off-grid, and hybrid inverter stock by kW rating with instant GST billing and dispatch records.',
    specCaption: 'kW Rating Catalog · GST Quotation Ready',
    imageSrc: solarInverterImg,
    imageAlt: 'Modern brushed aluminum hybrid solar power inverter mounted on dark slate wall',
    accentBar: 'from-amber-300 via-sky-400 to-blue-400',
    fallbackGradient: 'from-[#101c33] via-[#1b3256] to-[#0a1324]',
    Icon: Zap,
  },
];

const SLIDE_INTERVAL_MS = 4500;

const SolarShowcasePanel: React.FC = () => {
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPrefersReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (isPaused || prefersReducedMotion) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % SHOWCASE_SLIDES.length);
    }, SLIDE_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [isPaused, prefersReducedMotion]);

  const activeSlide = SHOWCASE_SLIDES[activeIndex];

  return (
    <section
      aria-label="Solar solutions showcase"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onFocus={() => setIsPaused(true)}
      onBlur={() => setIsPaused(false)}
      className="relative hidden flex-col justify-between overflow-hidden bg-[#0a1628] lg:flex"
    >
      {/* Crossfading Full-Bleed Architectural Solar Photography */}
      {SHOWCASE_SLIDES.map((slide, idx) => {
        const isActive = idx === activeIndex;
        const imgFailed = Boolean(failedImages[slide.id]);
        const SlideIcon = slide.Icon;
        return (
          <div
            key={slide.id}
            aria-hidden={!isActive}
            className={`pointer-events-none absolute inset-0 transition-opacity duration-700 ease-out ${
              isActive ? 'opacity-100' : 'opacity-0'
            }`}
          >
            <div className={`absolute inset-0 bg-gradient-to-br ${slide.fallbackGradient}`} />
            {imgFailed ? (
              <div className="absolute inset-0 flex items-center justify-center pb-36">
                <SlideIcon className="h-24 w-24 text-white/25" />
              </div>
            ) : (
              <img
                src={slide.imageSrc}
                alt={slide.imageAlt}
                referrerPolicy="no-referrer"
                onError={() =>
                  setFailedImages((prev) => ({
                    ...prev,
                    [slide.id]: true,
                  }))
                }
                className={`h-full w-full object-cover object-center transition-transform duration-[4500ms] ease-out ${
                  prefersReducedMotion ? '' : isActive ? 'scale-[1.06]' : 'scale-100'
                }`}
              />
            )}
            {/* Measured Navy Scrim for sharp editorial contrast */}
            <div className="absolute inset-0 bg-gradient-to-b from-[#071326]/55 via-[#071326]/18 to-[#071224]/95" />
            <div className="absolute inset-x-0 bottom-0 h-[56%] bg-gradient-to-t from-[#071224] via-[#071224]/88 to-transparent" />
          </div>
        );
      })}

      {/* Subtle Top Category Indicator */}
      <div className="relative z-10 flex items-center justify-between px-9 pt-8 xl:px-11">
        <div className="flex items-center gap-2 text-[11.5px] font-semibold tracking-[0.14em] text-sky-100/90 uppercase">
          <activeSlide.Icon className="h-4 w-4 text-sky-300" aria-hidden="true" />
          <span>{activeSlide.eyebrow}</span>
        </div>
        <div className="text-[12px] font-semibold tabular-nums text-white/75">
          0{activeIndex + 1} / 0{SHOWCASE_SLIDES.length}
        </div>
      </div>

      {/* Bottom Anchored Editorial Band + Interactive Slide Controls */}
      <div className="relative z-10 px-9 pb-9 pt-12 text-white xl:px-11 xl:pb-10">
        <div
          key={activeSlide.id}
          className={prefersReducedMotion ? '' : 'ae-showcase-text-in'}
        >
          <div className={`mb-4 h-[3px] w-12 rounded-full bg-gradient-to-r ${activeSlide.accentBar}`} />
          <h2 className="ae-display-font m-0 text-[31px] font-bold leading-[1.12] tracking-[-0.02em] text-white [text-wrap:balance] xl:text-[36px]">
            {activeSlide.titleLine1}
            <br />
            {activeSlide.titleLine2}
          </h2>
          <p className="mt-3 max-w-[400px] text-[13.5px] leading-relaxed text-slate-200/90">
            {activeSlide.description}
          </p>
          <div className="mt-3 text-[11.5px] font-medium tracking-[0.02em] text-sky-200/80">
            {activeSlide.specCaption}
          </div>
        </div>

        {/* Interactive Panels / Battery / Inverter Switcher Tabs */}
        <div
          role="tablist"
          aria-label="Product showcase categories"
          className="mt-6 grid grid-cols-3 gap-2.5 border-t border-white/15 pt-4"
        >
          {SHOWCASE_SLIDES.map((slide, idx) => {
            const isActive = idx === activeIndex;
            const TabIcon = slide.Icon;
            return (
              <button
                key={slide.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveIndex(idx)}
                className={`group relative flex flex-col items-start overflow-hidden rounded-lg px-2.5 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-300 ${
                  isActive
                    ? 'bg-white/14 text-white'
                    : 'bg-transparent text-white/65 hover:bg-white/[0.07] hover:text-white/95'
                }`}
              >
                <span className="flex items-center gap-1.5 text-[12.5px] font-semibold whitespace-nowrap">
                  <TabIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{slide.tabLabel}</span>
                </span>
                <span className="relative mt-2 h-[2px] w-full overflow-hidden rounded-full bg-white/15">
                  {isActive && (
                    <span
                      key={`${slide.id}-${isPaused ? 'paused' : 'play'}`}
                      className={`block h-full w-full origin-left bg-gradient-to-r ${slide.accentBar} ${
                        prefersReducedMotion || isPaused
                          ? 'scale-x-100'
                          : 'ae-showcase-progress'
                      }`}
                    />
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
};

export const LoginScreen: React.FC<LoginScreenProps> = ({
  firebaseUser,
  isEmailVerified,
  userProfile,
  authLoading,
  loginSuccess = false,
  onPasswordSignIn,
  onResetPassword,
  onResendVerification,
  onReloadVerification,
  onSubmitStaffRequest,
  onSignOut,
  onNotify,
}) => {
  const [authTab, setAuthTab] = useState<AuthTab>('login');
  const [email, setEmail] = useState<string>(() => {
    try {
      return localStorage.getItem(REMEMBER_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [rememberMe, setRememberMe] = useState<boolean>(() => {
    try {
      return Boolean(localStorage.getItem(REMEMBER_STORAGE_KEY));
    } catch {
      return false;
    }
  });
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [staffName, setStaffName] = useState(firebaseUser?.displayName || '');
  const [staffMobile, setStaffMobile] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [inlineSuccess, setInlineSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (firebaseUser?.displayName && !staffName) {
      setStaffName(firebaseUser.displayName);
    }
  }, [firebaseUser?.displayName, staffName]);

  const switchTab = (tab: AuthTab) => {
    setAuthTab(tab);
    setInlineError(null);
    setInlineSuccess(null);
  };

  const handlePasswordLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setInlineError(null);
    setInlineSuccess(null);
    const cleanIdentifier = email.trim();
    if (!cleanIdentifier || !password) {
      setInlineError('Please enter your email or 10-digit mobile number and password.');
      return;
    }
    if (!cleanIdentifier.includes('@')) {
      const normalized = normalizePhoneNumber(cleanIdentifier);
      if (!BLUEPRINT_LIMITS.MOBILE_REGEX.test(normalized)) {
        setInlineError('Enter a valid email address or 10-digit mobile number.');
        return;
      }
    }
    setSubmitting(true);
    try {
      try {
        if (rememberMe) {
          localStorage.setItem(REMEMBER_STORAGE_KEY, cleanIdentifier);
        } else {
          localStorage.removeItem(REMEMBER_STORAGE_KEY);
        }
      } catch {
        // Ignore storage restrictions in private browsing
      }
      await onPasswordSignIn(cleanIdentifier, password);
    } catch (err) {
      setInlineError(
        err instanceof Error ? err.message : 'Login failed. Please check your credentials.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setInlineError(null);
    setInlineSuccess(null);
    const cleanIdentifier = email.trim();
    if (!cleanIdentifier) {
      setInlineError('Enter your registered email or 10-digit mobile number.');
      return;
    }
    if (!cleanIdentifier.includes('@')) {
      const normalized = normalizePhoneNumber(cleanIdentifier);
      if (!BLUEPRINT_LIMITS.MOBILE_REGEX.test(normalized)) {
        setInlineError('Enter a valid email address or 10-digit mobile number.');
        return;
      }
    }
    setSubmitting(true);
    try {
      const sentEmail = await onResetPassword(cleanIdentifier);
      setInlineSuccess(
        cleanIdentifier.includes('@')
          ? `Password reset link sent to ${sentEmail}. Check your Inbox and Spam folder.`
          : `Password reset link sent to ${maskEmailAddress(sentEmail)}. Check your Inbox and Spam folder.`
      );
    } catch (err) {
      setInlineError(err instanceof Error ? err.message : 'Could not send password reset email.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStaffSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = staffName.trim();
    const cleanMobile = normalizePhoneNumber(staffMobile);
    if (!cleanName) {
      onNotify('Full name zaroori hai');
      return;
    }
    if (!BLUEPRINT_LIMITS.MOBILE_REGEX.test(cleanMobile)) {
      onNotify('Valid 10-digit mobile number enter karein');
      return;
    }
    setSubmitting(true);
    try {
      await onSubmitStaffRequest(cleanName, cleanMobile);
    } finally {
      setSubmitting(false);
    }
  };

  const busy = authLoading || submitting;
  const viewKey = !firebaseUser
    ? `guest-${authTab}`
    : !isEmailVerified
      ? 'verify-email'
      : !userProfile
        ? 'staff-request'
        : `status-${userProfile.status}`;

  const renderInlineFeedback = () => (
    <>
      {inlineError && (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-[13px] font-medium leading-snug text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
          <span>{inlineError}</span>
        </div>
      )}

      {inlineSuccess && (
        <div
          role="status"
          className="mb-4 flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-[13px] font-medium leading-snug text-emerald-900"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
          <span>{inlineSuccess}</span>
        </div>
      )}
    </>
  );

  // Soft-gray filled inputs matching both desktop and mobile reference images
  const inputClass =
    'min-h-[48px] w-full rounded-lg border border-transparent bg-[#f1f2f4] px-3.5 py-2.5 text-[16px] font-medium text-slate-900 placeholder:font-normal placeholder:text-slate-400 transition-colors focus:border-[#1d5bd6] focus:bg-white focus:outline-none focus:ring-3 focus:ring-[#1d5bd6]/12 lg:min-h-[46px] lg:text-[14px]';

  // Mobile: solid navy rounded-lg rectangle; Desktop: dark navy pill button
  const primaryBtnClass =
    'flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-[#10335c] px-5 py-3 text-[15px] font-semibold text-white shadow-sm transition-colors hover:bg-[#174375] active:bg-[#0b2542] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1d5bd6] disabled:cursor-not-allowed disabled:opacity-65 lg:min-h-[46px] lg:rounded-full lg:bg-[#0f172a] lg:text-[14px] lg:hover:bg-[#1e293b]';

  const secondaryBtnClass =
    'flex min-h-[46px] w-full items-center justify-center gap-2.5 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-[14px] font-semibold text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1d5bd6] disabled:cursor-not-allowed disabled:opacity-60';

  return (
    <div className="flex min-h-[100dvh] w-full flex-col overflow-x-hidden bg-white lg:items-center lg:justify-center lg:bg-[#e8ecf2] lg:p-6 xl:p-8">
      {/* Main Split Card on Desktop / Full-Screen Native Sheet on Mobile */}
      <div className="flex min-h-[100dvh] w-full flex-col bg-white lg:grid lg:min-h-[640px] lg:max-h-[760px] lg:max-w-[1080px] lg:grid-cols-2 lg:overflow-hidden lg:rounded-[20px] lg:shadow-[0_24px_64px_-24px_rgba(15,36,68,0.22),0_2px_8px_rgba(15,36,68,0.06)]">
        {/* LEFT PANEL — Desktop Transitioning Solar Panels / Battery / Inverter Showcase */}
        <SolarShowcasePanel />

        {/* MOBILE TOP NAVY HEADER BAND (highlighted logo + large bold brand name) */}
        <header className="relative flex shrink-0 items-center justify-center overflow-hidden bg-gradient-to-b from-[#0b2647] to-[#123966] px-6 py-7 text-white sm:py-8 lg:hidden">
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.07]"
            xmlns="http://www.w3.org/2000/svg"
          >
            <defs>
              <pattern id="ae-m-grid" width="32" height="32" patternUnits="userSpaceOnUse">
                <path d="M 32 0 L 0 0 0 32" fill="none" stroke="#bae6fd" strokeWidth="1" />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill="url(#ae-m-grid)" />
          </svg>
          <div className="relative z-10">
            <MobileHeaderLogo />
          </div>
        </header>

        {/* RIGHT PANEL (Desktop) / WHITE BODY (Mobile) */}
        <main className="flex flex-1 flex-col justify-between bg-white px-6 pb-8 pt-7 sm:px-10 sm:py-9 lg:justify-center lg:px-12 lg:py-8 xl:px-14">
          <div className="mx-auto flex w-full max-w-[400px] flex-1 flex-col justify-between lg:flex-none lg:justify-start">
            <div>
              {/* Desktop Top Highlighted Company Logo & Name */}
              <div className="mb-6 hidden lg:block">
                <DesktopLogoBadge />
              </div>

              {loginSuccess ? (
                <div key="auth-login-success" className="ae-view-switch py-12 text-center">
                  <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200">
                    <CheckCircle2 className="h-7 w-7" />
                  </div>
                  <h1 className="ae-display-font m-0 text-[22px] font-bold text-[#0f2444]">
                    Login Successful
                  </h1>
                  <p className="mt-1.5 text-[13.5px] font-medium text-slate-500">
                    Opening Ajeet Electronics SM Dashboard…
                  </p>
                </div>
              ) : !firebaseUser ? (
                <div key={viewKey} className="ae-view-switch">
                  {/* Heading — tailored to match both mobile & desktop reference */}
                  {authTab === 'forgot' ? (
                    <div className="mb-5 text-center">
                      <h1 className="ae-display-font m-0 text-[22px] font-bold tracking-tight text-slate-900 lg:text-[25px]">
                        Reset Your Password
                      </h1>
                      <p className="mt-1.5 text-[13.5px] text-slate-500">
                        Enter your registered email or 10-digit mobile number.
                      </p>
                    </div>
                  ) : (
                    <>
                      <h1 className="m-0 mb-5 text-center text-[17px] font-semibold leading-snug text-slate-700 lg:hidden">
                        Log in to your account with your email and password.
                      </h1>
                      <h1 className="ae-display-font m-0 mb-5 hidden text-center text-[23px] font-bold tracking-tight text-slate-900 lg:block">
                        Login to Your Account
                      </h1>
                    </>
                  )}

                  {renderInlineFeedback()}

                  {authTab === 'forgot' ? (
                    <form onSubmit={handleForgotSubmit} className="space-y-4">
                      <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-amber-950">
                        Sirf Admin dwara registered &amp; active email ya mobile number par hi
                        password reset link bheja jayega.
                      </div>

                      <div>
                        <label
                          htmlFor="ae-forgot-identifier"
                          className="mb-1.5 block text-[13px] font-semibold text-slate-800"
                        >
                          Email or Mobile Number *
                        </label>
                        <input
                          id="ae-forgot-identifier"
                          type="text"
                          inputMode="email"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="Enter email or 10-digit mobile"
                          className={inputClass}
                        />
                      </div>

                      <button type="submit" disabled={busy} className={primaryBtnClass}>
                        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                        <span>{busy ? 'Sending…' : 'Send Reset Link'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => switchTab('login')}
                        className="flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg text-[13.5px] font-semibold text-[#1d6fa5] transition-colors hover:bg-slate-50"
                      >
                        <ArrowLeft className="h-4 w-4" />
                        <span>Back to Login</span>
                      </button>
                    </form>
                  ) : (
                    <>
                      <form onSubmit={handlePasswordLoginSubmit} className="space-y-4">
                        <div>
                          <label
                            htmlFor="ae-login-identifier"
                            className="mb-1.5 block text-[13.5px] font-semibold text-slate-800 lg:text-[12.5px]"
                          >
                            <span className="lg:hidden">Email or Mobile</span>
                            <span className="hidden lg:inline">
                              Email or Mobile Number <span className="text-rose-500">*</span>
                            </span>
                          </label>
                          <input
                            id="ae-login-identifier"
                            type="text"
                            inputMode="email"
                            required
                            autoComplete="username"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="email or 10-digit mobile"
                            className={inputClass}
                          />
                        </div>

                        <div>
                          <div className="mb-1.5 flex items-center justify-between gap-2">
                            <label
                              htmlFor="ae-login-password"
                              className="text-[13.5px] font-semibold text-slate-800 lg:text-[12.5px]"
                            >
                              Password <span className="hidden text-rose-500 lg:inline">*</span>
                            </label>
                            {/* Mobile: Forgot Password aligned across from Password label */}
                            <button
                              type="button"
                              onClick={() => switchTab('forgot')}
                              className="text-[13px] font-semibold text-[#3ba7d9] transition-colors hover:text-[#1f7fad] lg:hidden"
                            >
                              Forgot Password?
                            </button>
                          </div>
                          <div className="relative flex items-center">
                            <input
                              id="ae-login-password"
                              type={showPassword ? 'text' : 'password'}
                              required
                              autoComplete="current-password"
                              value={password}
                              onChange={(e) => setPassword(e.target.value)}
                              placeholder="Enter your password"
                              className={`${inputClass} pr-11`}
                            />
                            <button
                              type="button"
                              data-password-toggle="true"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => setShowPassword((v) => !v)}
                              aria-label={showPassword ? 'Hide password' : 'Show password'}
                              className="absolute right-1.5 flex h-9 w-9 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-900"
                            >
                              {showPassword ? (
                                <EyeOff className="h-[18px] w-[18px]" />
                              ) : (
                                <Eye className="h-[18px] w-[18px]" />
                              )}
                            </button>
                          </div>
                        </div>

                        {/* Desktop: Keep me logged in + Forgot Your Password row */}
                        <div className="hidden items-center justify-between gap-2 pt-0.5 lg:flex">
                          <label className="flex cursor-pointer select-none items-center gap-2 text-[12.5px] font-medium text-slate-700 hover:text-slate-900">
                            <input
                              type="checkbox"
                              checked={rememberMe}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setRememberMe(checked);
                                if (!checked) {
                                  try {
                                    localStorage.removeItem(REMEMBER_STORAGE_KEY);
                                  } catch {
                                    // ignore
                                  }
                                }
                              }}
                              className="h-4 w-4 rounded border-slate-300 accent-[#0f172a]"
                            />
                            <span>Keep me logged in on this device.</span>
                          </label>
                          <button
                            type="button"
                            onClick={() => switchTab('forgot')}
                            className="whitespace-nowrap text-[12.5px] font-semibold text-[#1d64f2] transition-colors hover:underline"
                          >
                            Forgot Your Password?
                          </button>
                        </div>

                        {/* Mobile compact remember toggle */}
                        <label className="flex cursor-pointer select-none items-center gap-2 text-[13px] font-medium text-slate-600 lg:hidden">
                          <input
                            type="checkbox"
                            checked={rememberMe}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setRememberMe(checked);
                              if (!checked) {
                                try {
                                  localStorage.removeItem(REMEMBER_STORAGE_KEY);
                                } catch {
                                  // ignore
                                }
                              }
                            }}
                            className="h-4 w-4 rounded border-slate-300 accent-[#10335c]"
                          />
                          <span>Keep me logged in</span>
                        </label>

                        <div className="pt-1.5">
                          <button type="submit" disabled={busy} className={primaryBtnClass}>
                            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                            <span className="whitespace-nowrap">
                              {busy ? 'Logging in…' : 'Log in'}
                            </span>
                          </button>
                        </div>
                      </form>
                    </>
                  )}
                </div>
              ) : !isEmailVerified ? (
                <div key="auth-verify" className="ae-view-switch">
                  <div className="mb-5">
                    <div className="mb-1.5 inline-flex items-center gap-1.5 text-amber-700">
                      <MailCheck className="h-4 w-4" />
                      <span className="text-[11.5px] font-bold uppercase tracking-wider">
                        Email Verification
                      </span>
                    </div>
                    <h1 className="ae-display-font m-0 text-[22px] font-bold text-slate-900">
                      Verify your email
                    </h1>
                    <p className="mt-1 text-[13px] font-medium text-slate-500">
                      Signed in as{' '}
                      <span className="font-semibold text-slate-800">{firebaseUser.email}</span>
                    </p>
                  </div>

                  <div className="mb-5 rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-[13px] leading-relaxed text-amber-950">
                    Security ke liye email verification zaroori hai. Verification link par click
                    karne ke baad neeche button dabayein.
                  </div>

                  <div className="space-y-3">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setSubmitting(true);
                        try {
                          await onReloadVerification();
                        } finally {
                          setSubmitting(false);
                        }
                      }}
                      className={primaryBtnClass}
                    >
                      {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                      <span>{busy ? 'Checking…' : "I've Verified Email — Continue"}</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setSubmitting(true);
                        try {
                          await onResendVerification();
                        } finally {
                          setSubmitting(false);
                        }
                      }}
                      className={secondaryBtnClass}
                    >
                      Resend Verification Email
                    </button>
                    <button
                      type="button"
                      onClick={onSignOut}
                      className="min-h-[42px] w-full rounded-lg py-2 text-[13px] font-semibold text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
                    >
                      Sign Out / Use Different Account
                    </button>
                  </div>
                </div>
              ) : !userProfile ? (
                <div key="auth-staff-request" className="ae-view-switch">
                  <div className="mb-5">
                    <h1 className="ae-display-font m-0 text-[22px] font-bold text-slate-900">
                      Staff Access Request
                    </h1>
                    <p className="mt-1 text-[13px] font-medium text-slate-500">
                      Signed in as{' '}
                      <span className="font-semibold text-slate-800">{firebaseUser.email}</span>
                    </p>
                  </div>

                  <div className="mb-4 rounded-lg border border-blue-200 bg-blue-50/80 p-3.5 text-[13px] leading-relaxed text-[#0f2444]">
                    This account is not yet active in the portal. Submit your details below for
                    Administrator approval.
                  </div>

                  <form onSubmit={handleStaffSubmit} className="space-y-4">
                    <div>
                      <label
                        htmlFor="ae-staff-name"
                        className="mb-1.5 block text-[12.5px] font-semibold text-slate-700"
                      >
                        Full Name *
                      </label>
                      <input
                        id="ae-staff-name"
                        required
                        maxLength={BLUEPRINT_LIMITS.NAME_MAX}
                        value={staffName}
                        onChange={(e) => setStaffName(e.target.value)}
                        placeholder="Enter full name"
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="ae-staff-mobile"
                        className="mb-1.5 block text-[12.5px] font-semibold text-slate-700"
                      >
                        Mobile Number *
                      </label>
                      <input
                        id="ae-staff-mobile"
                        type="tel"
                        inputMode="tel"
                        maxLength={16}
                        required
                        value={staffMobile}
                        onChange={(e) => setStaffMobile(e.target.value)}
                        onBlur={() => {
                          const norm = normalizePhoneNumber(staffMobile);
                          if (BLUEPRINT_LIMITS.MOBILE_REGEX.test(norm)) {
                            setStaffMobile(norm);
                          }
                        }}
                        placeholder="10-digit mobile number"
                        className={`${inputClass} tabular-nums`}
                      />
                    </div>
                    <button type="submit" disabled={submitting} className={primaryBtnClass}>
                      {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                      <span>{submitting ? 'Submitting…' : 'Send Approval Request'}</span>
                    </button>
                  </form>

                  <button
                    type="button"
                    onClick={onSignOut}
                    className={`${secondaryBtnClass} mt-3`}
                  >
                    Use Different Account
                  </button>
                </div>
              ) : (
                <div key={`auth-status-${userProfile.status}`} className="ae-view-switch">
                  <div className="mb-5">
                    <div
                      className={`mb-1.5 inline-flex items-center gap-1.5 ${
                        userProfile.status === 'rejected' ? 'text-red-700' : 'text-amber-700'
                      }`}
                    >
                      {userProfile.status === 'rejected' ? (
                        <ShieldAlert className="h-4 w-4" />
                      ) : (
                        <Clock className="h-4 w-4" />
                      )}
                      <span className="text-[11.5px] font-bold uppercase tracking-wider">
                        {userProfile.status === 'rejected'
                          ? 'Request Declined'
                          : 'Pending Verification'}
                      </span>
                    </div>
                    <h1 className="ae-display-font m-0 text-[22px] font-bold text-slate-900">
                      {userProfile.status === 'rejected'
                        ? 'Access Request Declined'
                        : 'Awaiting Account Approval'}
                    </h1>
                    <p className="mt-1 text-[13px] font-medium text-slate-500">
                      Account:{' '}
                      <span className="font-semibold text-slate-800">{userProfile.email}</span>
                    </p>
                  </div>

                  <div
                    className={`mb-5 rounded-lg border p-4 text-[13.5px] leading-relaxed ${
                      userProfile.status === 'rejected'
                        ? 'border-red-200 bg-red-50 text-red-900'
                        : 'border-amber-200 bg-amber-50 text-amber-950'
                    }`}
                  >
                    {userProfile.status === 'rejected' ? (
                      <>
                        Your access request for <strong>{userProfile.name}</strong> (
                        <span className="tabular-nums">{userProfile.mobile}</span>) was not approved
                        by the Administrator.
                      </>
                    ) : (
                      <>
                        Hello <strong>{userProfile.name}</strong> (
                        <span className="tabular-nums">{userProfile.mobile}</span>), aapka account
                        abhi Administrator approval ke liye pending hai. Approval milte hi aap yahan
                        se login kar payenge.
                      </>
                    )}
                  </div>

                  <button type="button" onClick={onSignOut} className={secondaryBtnClass}>
                    Sign Out / Switch Account
                  </button>
                </div>
              )}
            </div>
          </div>
        </main>
      </div>
    </div>
  );
};

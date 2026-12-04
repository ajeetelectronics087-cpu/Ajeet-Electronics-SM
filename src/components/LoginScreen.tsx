import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Loader2,
  MailCheck,
  MessageSquare,
  ShieldAlert,
} from 'lucide-react';
import {
  BLUEPRINT_LIMITS,
  BRANCHES,
  BranchId,
  UserProfile,
  getBranchShortLabel,
  maskEmailAddress,
  normalizePhoneNumber,
} from '../types/inventory';

interface LoginScreenProps {
  firebaseUser: User | null;
  isEmailVerified: boolean;
  userProfile: UserProfile | null;
  authLoading: boolean;
  loginSuccess?: boolean;
  selectedBranch: BranchId;
  onSelectBranch: (branch: BranchId) => void;
  onGoogleSignIn: () => Promise<void>;
  onPasswordSignIn: (identifier: string, password: string) => Promise<void>;
  onPasswordSignUp: (name: string, mobile: string, email: string, password: string) => Promise<void>;
  onSendSignupOtp: (
    name: string,
    mobile: string,
    email: string,
    password: string,
    recaptchaContainerId: string
  ) => Promise<void>;
  onConfirmSignupOtp: (otp: string) => Promise<void>;
  onCancelSignupOtp: () => void;
  onResetPassword: (identifier: string) => Promise<string>;
  onResendVerification: () => Promise<void>;
  onReloadVerification: () => Promise<void>;
  onSubmitStaffRequest: (name: string, mobile: string) => Promise<void>;
  onSignOut: () => Promise<void>;
  onNotify: (msg: string) => void;
}

type AuthTab = 'login' | 'signup' | 'forgot';

const BrandPane: React.FC<{ selectedBranch: BranchId }> = ({ selectedBranch }) => (
  <section className="ae-saas-brand-pane relative flex flex-col justify-between overflow-hidden px-6 py-8 text-white sm:px-8 sm:py-10 md:min-h-screen md:px-10 md:py-12 lg:px-14 lg:py-14 text-center items-center">
    {/* Subtle solar architectural geometry */}
    <div
      aria-hidden="true"
      className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full border border-amber-400/15"
    />
    <div
      aria-hidden="true"
      className="pointer-events-none absolute -bottom-28 -left-24 h-72 w-72 rounded-full border border-emerald-400/10"
    />

    <div className="relative z-10 mx-auto flex w-full max-w-[520px] flex-1 flex-col items-center justify-between">
      <div className="flex flex-col items-center">
        {/* Larger professional company logo */}
        <div className="mb-6 flex h-24 w-24 sm:h-28 sm:w-28 shrink-0 items-center justify-center rounded-3xl bg-white p-3.5 shadow-xl ring-2 ring-white/30">
          <img
            src="/assets/logo.png"
            alt="Ajeet Electronics SM logo"
            referrerPolicy="no-referrer"
            className="h-full w-full select-none object-contain"
          />
        </div>

        {/* Title centered */}
        <h1 className="ae-display-font m-0 text-[26px] font-extrabold leading-tight tracking-tight text-white sm:text-[30px] lg:text-[34px]">
          Ajeet Electronics SM
        </h1>
        <div className="mt-2.5 h-[3px] w-16 rounded-full bg-amber-400" />

        {/* Description centered */}
        <p className="mt-4 max-w-[42ch] text-[14.5px] leading-relaxed text-emerald-50/90 sm:text-[15.5px]">
          Cloud-synced solar business inventory, serial tracking, vendor directory, and GST quotation management powered by Firebase.
        </p>
      </div>

      <div className="mt-10 flex w-full items-center justify-between border-t border-white/10 pt-4 text-xs text-emerald-100/80">
        <span className="flex items-center gap-1.5 font-medium">
          <Building2 className="h-3.5 w-3.5 text-amber-300" />
          <span>Active Branch:</span>
          <strong className="font-bold text-white">{getBranchShortLabel(selectedBranch)}</strong>
        </span>
        <span className="text-emerald-200/70">Enterprise Portal</span>
      </div>
    </div>
  </section>
);

const GoogleLogoIcon: React.FC = () => (
  <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
    />
    <path
      fill="#FBBC05"
      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
    />
  </svg>
);

export const LoginScreen: React.FC<LoginScreenProps> = ({
  firebaseUser,
  isEmailVerified,
  userProfile,
  authLoading,
  loginSuccess = false,
  selectedBranch,
  onSelectBranch,
  onGoogleSignIn,
  onPasswordSignIn,
  onPasswordSignUp,
  onSendSignupOtp,
  onConfirmSignupOtp,
  onCancelSignupOtp,
  onResetPassword,
  onResendVerification,
  onReloadVerification,
  onSubmitStaffRequest,
  onSignOut,
  onNotify,
}) => {
  const [authTab, setAuthTab] = useState<AuthTab>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [signupName, setSignupName] = useState('');
  const [signupMobile, setSignupMobile] = useState('');
  const [signupVerifyMethod, setSignupVerifyMethod] = useState<'email' | 'sms'>('email');
  const [smsOtpSent, setSmsOtpSent] = useState(false);
  const [smsOtp, setSmsOtp] = useState('');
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
    setSmsOtpSent(false);
    setSmsOtp('');
    onCancelSignupOtp();
  };

  const handlePasswordLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setInlineError(null);
    setInlineSuccess(null);
    const cleanIdentifier = email.trim();
    if (!cleanIdentifier || !password) {
      setInlineError('Email ya 10-digit mobile number aur password dono enter karein.');
      return;
    }
    if (!cleanIdentifier.includes('@')) {
      const normalized = normalizePhoneNumber(cleanIdentifier);
      if (!BLUEPRINT_LIMITS.MOBILE_REGEX.test(normalized)) {
        setInlineError('Valid Email address ya 10-digit Mobile Number enter karein.');
        return;
      }
    }
    setSubmitting(true);
    try {
      await onPasswordSignIn(cleanIdentifier, password);
    } catch (err) {
      setInlineError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePasswordSignUpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setInlineError(null);
    setInlineSuccess(null);
    const cleanName = signupName.trim();
    const cleanMobile = normalizePhoneNumber(signupMobile);
    const cleanEmail = email.trim();
    if (!cleanName) {
      setInlineError('Full name enter karein.');
      return;
    }
    if (!BLUEPRINT_LIMITS.MOBILE_REGEX.test(cleanMobile)) {
      setInlineError('Valid 10-digit mobile number enter karein (e.g. 9876543210).');
      return;
    }
    if (!cleanEmail) {
      setInlineError('Valid email address enter karein.');
      return;
    }
    if (password.length < 6) {
      setInlineError('Password kam se kam 6 characters ka hona chahiye.');
      return;
    }
    if (password !== confirmPassword) {
      setInlineError('Password aur Confirm Password match nahi kar rahe.');
      return;
    }
    setSubmitting(true);
    try {
      if (signupVerifyMethod === 'sms') {
        await onSendSignupOtp(cleanName, cleanMobile, cleanEmail, password, 'ae-sms-recaptcha');
        setSmsOtpSent(true);
        setSmsOtp('');
        setInlineSuccess(
          `6-digit OTP +91 ${cleanMobile} par bheja gaya hai. Neeche OTP enter karke verify karein.`
        );
      } else {
        await onPasswordSignUp(cleanName, cleanMobile, cleanEmail, password);
        setPassword('');
        setConfirmPassword('');
      }
    } catch (err) {
      setInlineError(err instanceof Error ? err.message : 'Signup failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setInlineError(null);
    setInlineSuccess(null);
    const cleanOtp = smsOtp.replace(/\D/g, '');
    if (cleanOtp.length !== 6) {
      setInlineError('SMS me aaya 6-digit OTP enter karein.');
      return;
    }
    setSubmitting(true);
    try {
      await onConfirmSignupOtp(cleanOtp);
      setSmsOtpSent(false);
      setSmsOtp('');
      setPassword('');
      setConfirmPassword('');
    } catch (err) {
      setInlineError(err instanceof Error ? err.message : 'OTP verification failed');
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
      setInlineError('Reset link ke liye registered email ya mobile number enter karein.');
      return;
    }
    if (!cleanIdentifier.includes('@')) {
      const normalized = normalizePhoneNumber(cleanIdentifier);
      if (!BLUEPRINT_LIMITS.MOBILE_REGEX.test(normalized)) {
        setInlineError('Valid email address ya 10-digit mobile number enter karein.');
        return;
      }
    }
    setSubmitting(true);
    try {
      const sentEmail = await onResetPassword(cleanIdentifier);
      setInlineSuccess(
        cleanIdentifier.includes('@')
          ? `Reset link sent to ${sentEmail}. Inbox aur Spam folder check karein.`
          : `Reset link sent to ${maskEmailAddress(sentEmail)}. Inbox aur Spam folder check karein.`
      );
    } catch (err) {
      setInlineError(err instanceof Error ? err.message : 'Could not send reset email');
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
          className="mb-4 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-[13px] font-medium text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
          <span>{inlineError}</span>
        </div>
      )}

      {inlineSuccess && (
        <div
          role="status"
          className="mb-4 flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-[13px] font-medium text-emerald-900"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
          <span>{inlineSuccess}</span>
        </div>
      )}
    </>
  );

  const renderBranchSelector = () => (
    <div className="mb-4">
      <div className="mb-1.5 flex items-center justify-between text-[12.5px] font-semibold text-slate-700">
        <span>Company Branch *</span>
        <span className="text-[12px] font-bold text-amber-700">
          {getBranchShortLabel(selectedBranch)}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        {BRANCHES.map((b) => {
          const active = selectedBranch === b.id;
          return (
            <button
              key={b.id}
              type="button"
              onClick={() => onSelectBranch(b.id)}
              className={`flex min-h-[48px] flex-col items-start justify-center rounded-xl border px-3.5 py-2 text-left transition ${
                active
                  ? 'border-emerald-700 bg-emerald-50/85 text-emerald-950 shadow-sm ring-1 ring-emerald-700/20'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
              }`}
            >
              <div className="flex w-full items-center justify-between gap-1 text-[13px] font-bold">
                <span className="whitespace-nowrap">{b.shortLabel}</span>
                {active && (
                  <span className="flex h-4 w-4 items-center justify-center rounded-full bg-emerald-700 text-white">
                    <Check className="h-2.5 w-2.5" strokeWidth={3} />
                  </span>
                )}
              </div>
              <span className="mt-0.5 text-[11px] font-medium text-slate-500">
                {b.id === 'gursahaiganj' ? 'Kannauj · UP' : 'Kanpur · UP'}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );

  const renderSegmentedTabs = (active: 'login' | 'signup') => (
    <div className="mb-4 grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1 text-[12.5px] font-semibold">
      <button
        type="button"
        onClick={() => switchTab('login')}
        className={`min-h-[40px] whitespace-nowrap rounded-lg px-2.5 py-2 transition ${
          active === 'login'
            ? 'bg-white font-bold text-slate-900 shadow-sm'
            : 'text-slate-600 hover:text-slate-900'
        }`}
      >
        Password Login
      </button>
      <button
        type="button"
        onClick={() => switchTab('signup')}
        className={`min-h-[40px] whitespace-nowrap rounded-lg px-2.5 py-2 transition ${
          active === 'signup'
            ? 'bg-white font-bold text-slate-900 shadow-sm'
            : 'text-slate-600 hover:text-slate-900'
        }`}
      >
        New Account Signup
      </button>
    </div>
  );

  const renderGoogleAndInstallFooter = () => (
    <>
      <div className="my-4 flex items-center gap-3 text-[11px] font-semibold uppercase tracking-widest text-slate-400">
        <span className="h-px flex-1 bg-slate-200" />
        <span>or</span>
        <span className="h-px flex-1 bg-slate-200" />
      </div>

      <button
        type="button"
        disabled={busy}
        onClick={onGoogleSignIn}
        className="flex min-h-[44px] w-full items-center justify-center gap-2.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-[14px] font-bold text-slate-800 shadow-xs transition hover:border-slate-400 hover:bg-slate-50 disabled:opacity-60"
      >
        {authLoading ? (
          <Loader2 className="h-4 w-4 animate-spin text-slate-600" />
        ) : (
          <GoogleLogoIcon />
        )}
        <span className="whitespace-nowrap">
          {authLoading ? 'Connecting…' : 'Continue with Google'}
        </span>
      </button>
    </>
  );

  return (
    <div className="ae-login-shell relative flex min-h-screen w-full flex-col overflow-x-hidden overflow-y-auto px-3.5 py-5 sm:px-6 sm:py-8 md:p-0">
      <div aria-hidden="true" className="ae-login-grid-overlay pointer-events-none fixed inset-0 z-0 md:hidden" />

      <div className="ae-auth-card relative z-10 mx-auto my-auto w-full max-w-[540px] md:m-0 md:flex md:min-h-screen md:max-w-none">
        <div className="ae-saas-card grid w-full grid-cols-1 overflow-hidden rounded-[22px] md:min-h-screen md:rounded-none md:border-0 md:shadow-none md:grid-cols-[0.92fr_1.08fr] lg:grid-cols-[0.9fr_1.1fr]">
          {/* Left Corporate Branding Panel */}
          <BrandPane selectedBranch={selectedBranch} />

          {/* Right Pure-White Corporate Login Panel */}
          <section className="flex flex-col justify-center bg-white px-5 py-6 text-slate-900 sm:px-8 sm:py-8 md:min-h-screen md:px-10 md:py-10 lg:px-16 lg:py-12">
            <div className="mx-auto w-full max-w-[460px]">
            {loginSuccess ? (
              <div key="auth-login-success" className="ae-view-switch py-10 text-center">
                <div className="mx-auto mb-3.5 flex h-12 w-12 items-center justify-center rounded-2xl border border-emerald-200 bg-emerald-50 text-emerald-700">
                  <CheckCircle2 className="h-6 w-6" />
                </div>
                <h2 className="ae-display-font m-0 mb-1 text-[22px] font-extrabold text-slate-900">
                  Welcome Back
                </h2>
                <p className="m-0 text-xs text-slate-600">
                  Signed in cleanly · Opening Ajeet Electronics SM Dashboard…
                </p>
              </div>
            ) : !firebaseUser ? (
              <div key={viewKey} className="ae-view-switch">
                <div className="mb-4">
                  <h2 className="ae-display-font m-0 mb-1 text-[23px] font-extrabold tracking-tight text-slate-900 sm:text-[26px]">
                    {authTab === 'forgot'
                      ? 'Reset Password'
                      : authTab === 'signup'
                        ? 'Create Account'
                        : 'Welcome Back'}
                  </h2>
                  <p className="m-0 text-[13px] text-slate-500">
                    {authTab === 'forgot'
                      ? 'Registered Email ya Mobile Number par password reset link bhejein'
                      : authTab === 'signup'
                        ? 'Email verification ya SMS OTP se naya account banayein'
                        : 'Sign in with Email / Mobile Number & Password or Google'}
                  </p>
                </div>

                {authTab !== 'forgot' &&
                  renderSegmentedTabs(authTab === 'signup' ? 'signup' : 'login')}
                {renderBranchSelector()}
                {renderInlineFeedback()}

                {authTab === 'forgot' ? (
                  <form onSubmit={handleForgotSubmit} className="space-y-3.5">
                    <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs leading-relaxed text-amber-950">
                      Apna registered email ya 10-digit mobile number daalein. Linked email par password reset verification link bheja jayega.
                    </div>
                    <div>
                      <label className="mb-1.5 block text-[13px] font-semibold text-slate-700">
                        Registered Email or Mobile Number
                      </label>
                      <input
                        type="text"
                        inputMode="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="name@example.com or 10-digit mobile"
                        className="ae-saas-input min-h-[44px] w-full rounded-xl px-3.5 py-2.5 text-[15px]"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={busy}
                      className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#064e3b] to-[#047857] px-5 py-3 text-[15px] font-bold text-white shadow-sm transition hover:brightness-105 disabled:opacity-60"
                    >
                      {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                      <span>{busy ? 'Sending…' : 'Send Password Reset Link'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => switchTab('login')}
                      className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-100"
                    >
                      <ArrowLeft className="h-4 w-4" />
                      <span>Back to Password Login</span>
                    </button>
                  </form>
                ) : authTab === 'signup' ? (
                  <>
                    <div id="ae-sms-recaptcha" />
                    {smsOtpSent ? (
                      <form onSubmit={handleConfirmOtpSubmit} className="space-y-3.5">
                        <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-3.5 text-xs leading-relaxed text-emerald-950">
                          SMS OTP sent to <strong>+91 {normalizePhoneNumber(signupMobile)}</strong>. Verify hone ke baad aap Mobile Number ya Email + Password se login kar payenge.
                        </div>
                        <div>
                          <label className="mb-1.5 block text-[13px] font-semibold text-slate-700">
                            Enter 6-Digit SMS OTP *
                          </label>
                          <input
                            type="text"
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            maxLength={6}
                            required
                            value={smsOtp}
                            onChange={(e) => setSmsOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                            placeholder="6-digit OTP"
                            className="ae-saas-input min-h-[48px] w-full rounded-xl px-3.5 py-2.5 text-center text-[18px] font-bold tracking-[0.35em]"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={busy}
                          className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#064e3b] to-[#047857] px-5 py-3 text-[15px] font-bold text-white shadow-sm transition hover:brightness-105 disabled:opacity-60"
                        >
                          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                          <span>{busy ? 'Verifying OTP…' : 'Verify OTP & Create Account'}</span>
                        </button>
                        <div className="grid grid-cols-2 gap-2.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              setInlineError(null);
                              setInlineSuccess(null);
                              setSubmitting(true);
                              try {
                                await onSendSignupOtp(
                                  signupName.trim(),
                                  normalizePhoneNumber(signupMobile),
                                  email.trim(),
                                  password,
                                  'ae-sms-recaptcha'
                                );
                                setInlineSuccess('Naya SMS OTP bhej diya gaya hai.');
                              } catch (err) {
                                setInlineError(
                                  err instanceof Error ? err.message : 'Could not resend OTP'
                                );
                              } finally {
                                setSubmitting(false);
                              }
                            }}
                            className="min-h-[42px] rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-900 transition hover:bg-emerald-100 disabled:opacity-60"
                          >
                            Resend SMS OTP
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setSmsOtpSent(false);
                              setSmsOtp('');
                              setInlineError(null);
                              setInlineSuccess(null);
                              onCancelSignupOtp();
                            }}
                            className="min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
                          >
                            Edit Details
                          </button>
                        </div>
                      </form>
                    ) : (
                      <form onSubmit={handlePasswordSignUpSubmit} className="space-y-3">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div>
                            <label className="mb-1 block text-[13px] font-semibold text-slate-700">
                              Full Name *
                            </label>
                            <input
                              type="text"
                              required
                              maxLength={BLUEPRINT_LIMITS.NAME_MAX}
                              value={signupName}
                              onChange={(e) => setSignupName(e.target.value)}
                              placeholder="Enter your full name"
                              className="ae-saas-input min-h-[44px] w-full rounded-xl px-3.5 py-2.5 text-[15px]"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-[13px] font-semibold text-slate-700">
                              Mobile Number *
                            </label>
                            <input
                              type="tel"
                              inputMode="tel"
                              maxLength={16}
                              required
                              value={signupMobile}
                              onChange={(e) => setSignupMobile(e.target.value)}
                              onBlur={() => {
                                const norm = normalizePhoneNumber(signupMobile);
                                if (BLUEPRINT_LIMITS.MOBILE_REGEX.test(norm)) {
                                  setSignupMobile(norm);
                                }
                              }}
                              placeholder="10-digit mobile"
                              className="ae-saas-input min-h-[44px] w-full rounded-xl px-3.5 py-2.5 text-[15px]"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="mb-1 block text-[13px] font-semibold text-slate-700">
                            Email Address *
                          </label>
                          <input
                            type="email"
                            required
                            autoComplete="email"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="name@example.com"
                            className="ae-saas-input min-h-[44px] w-full rounded-xl px-3.5 py-2.5 text-[15px]"
                          />
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div>
                            <label className="mb-1 block text-[13px] font-semibold text-slate-700">
                              Password *
                            </label>
                            <input
                              type={showPassword ? 'text' : 'password'}
                              required
                              minLength={6}
                              autoComplete="new-password"
                              value={password}
                              onChange={(e) => setPassword(e.target.value)}
                              placeholder="Min 6 characters"
                              className="ae-saas-input min-h-[44px] w-full rounded-xl px-3.5 py-2.5 text-[15px]"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-[13px] font-semibold text-slate-700">
                              Confirm Password *
                            </label>
                            <input
                              type={showPassword ? 'text' : 'password'}
                              required
                              minLength={6}
                              autoComplete="new-password"
                              value={confirmPassword}
                              onChange={(e) => setConfirmPassword(e.target.value)}
                              placeholder="Re-enter password"
                              className="ae-saas-input min-h-[44px] w-full rounded-xl px-3.5 py-2.5 text-[15px]"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="mb-1.5 block text-[12.5px] font-semibold text-slate-700">
                            Verification Method *
                          </label>
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => setSignupVerifyMethod('email')}
                              className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-[12.5px] font-bold transition ${
                                signupVerifyMethod === 'email'
                                  ? 'border-emerald-700 bg-emerald-50 text-emerald-950 ring-1 ring-emerald-700/20'
                                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                              }`}
                            >
                              <MailCheck className="h-4 w-4 shrink-0" />
                              <span>Email Verification</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setSignupVerifyMethod('sms')}
                              className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-[12.5px] font-bold transition ${
                                signupVerifyMethod === 'sms'
                                  ? 'border-emerald-700 bg-emerald-50 text-emerald-950 ring-1 ring-emerald-700/20'
                                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                              }`}
                            >
                              <MessageSquare className="h-4 w-4 shrink-0" />
                              <span>SMS OTP</span>
                            </button>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-xs text-slate-600">
                          <label
                            data-password-toggle="true"
                            onMouseDown={(e) => e.preventDefault()}
                            className="flex cursor-pointer select-none items-center gap-2 hover:text-slate-900"
                          >
                            <input
                              type="checkbox"
                              data-password-toggle="true"
                              checked={showPassword}
                              onChange={(e) => setShowPassword(e.target.checked)}
                              className="h-4 w-4 rounded border-slate-300 accent-emerald-700"
                            />
                            <span>Show passwords</span>
                          </label>
                          <span className="text-slate-500">
                            {signupVerifyMethod === 'sms'
                              ? '6-digit SMS OTP verification'
                              : 'Email verification link'}
                          </span>
                        </div>

                        <button
                          type="submit"
                          disabled={busy}
                          className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#064e3b] to-[#047857] px-5 py-3 text-[15px] font-bold text-white shadow-sm transition hover:brightness-105 disabled:opacity-60"
                        >
                          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                          <span>
                            {busy
                              ? signupVerifyMethod === 'sms'
                                ? 'Sending SMS OTP…'
                                : 'Creating Account…'
                              : signupVerifyMethod === 'sms'
                                ? 'Send SMS OTP & Create Account'
                                : 'Create Account'}
                          </span>
                        </button>
                      </form>
                    )}
                  </>
                ) : (
                  <form onSubmit={handlePasswordLoginSubmit} className="space-y-3.5">
                    <div>
                      <label className="mb-1.5 block text-[13px] font-semibold text-slate-700">
                        Email or Mobile Number
                      </label>
                      <input
                        type="text"
                        inputMode="email"
                        required
                        autoComplete="username"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="name@example.com or 10-digit mobile"
                        className="ae-saas-input min-h-[44px] w-full rounded-xl px-3.5 py-2.5 text-[15px]"
                      />
                    </div>
                    <div>
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <label className="text-[13px] font-semibold text-slate-700">
                          Password
                        </label>
                        <button
                          type="button"
                          onClick={() => switchTab('forgot')}
                          className="text-xs font-semibold text-emerald-800 transition hover:text-emerald-950 hover:underline"
                        >
                          Forgot password?
                        </button>
                      </div>
                      <div className="relative">
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          autoComplete="current-password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Enter password"
                          className="ae-saas-input min-h-[44px] w-full rounded-xl px-3.5 py-2.5 pr-20 text-[15px]"
                        />
                        <button
                          type="button"
                          data-password-toggle="true"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => setShowPassword((v) => !v)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-2 top-1/2 inline-flex min-h-[32px] -translate-y-1/2 items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
                        >
                          {showPassword ? (
                            <>
                              <EyeOff className="h-3.5 w-3.5" />
                              <span>Hide</span>
                            </>
                          ) : (
                            <>
                              <Eye className="h-3.5 w-3.5" />
                              <span>Show</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                    <button
                      type="submit"
                      disabled={busy}
                      className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#064e3b] to-[#047857] px-5 py-3 text-[15px] font-bold text-white shadow-sm transition hover:brightness-105 disabled:opacity-60"
                    >
                      {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                      <span className="whitespace-nowrap">
                        {busy ? 'Signing in…' : 'Securely Sign In'}
                      </span>
                    </button>
                  </form>
                )}

                {authTab !== 'forgot' && renderGoogleAndInstallFooter()}
              </div>
            ) : !isEmailVerified ? (
              <div key="auth-verify" className="ae-view-switch">
                <div className="mb-5">
                  <div className="mb-2 inline-flex items-center gap-2 text-amber-700">
                    <MailCheck className="h-5 w-5" />
                    <span className="text-xs font-semibold uppercase tracking-wider">
                      Email Verification
                    </span>
                  </div>
                  <h2 className="ae-display-font m-0 mb-1.5 text-[23px] font-extrabold text-slate-900">
                    Verify Your Email
                  </h2>
                  <p className="m-0 text-sm text-slate-600">
                    Account: <span className="font-semibold text-slate-900">{firebaseUser.email}</span>
                  </p>
                </div>

                <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-relaxed text-amber-950">
                  Security ke liye email verification zaroori hai. Humne aapke email par verification link bheja hai. Link par click karne ke baad neeche button dabayein.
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
                    className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#064e3b] to-[#047857] py-3 text-[15px] font-bold text-white shadow-sm transition hover:brightness-105 disabled:opacity-60"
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
                    className="min-h-[44px] w-full rounded-xl border border-emerald-200 bg-emerald-50 py-2.5 text-sm font-semibold text-emerald-900 transition hover:bg-emerald-100 disabled:opacity-60"
                  >
                    Resend Verification Email
                  </button>
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-100"
                  >
                    Sign Out / Use Different Account
                  </button>
                </div>
              </div>
            ) : !userProfile ? (
              <div key="auth-staff-request" className="ae-view-switch">
                <div className="mb-5">
                  <h2 className="ae-display-font m-0 mb-1.5 text-[23px] font-extrabold text-slate-900">
                    Staff Approval Request
                  </h2>
                  <p className="m-0 text-sm text-slate-600">
                    Signed in as <span className="font-semibold text-slate-900">{firebaseUser.email}</span>
                  </p>
                </div>

                <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-[13px] leading-relaxed text-emerald-950">
                  Your signup request will be sent for approval. You can access inventory once your account is approved.
                </div>

                <form onSubmit={handleStaffSubmit} className="space-y-3.5">
                  <div>
                    <label className="mb-1.5 block text-[13px] font-semibold text-slate-700">
                      Full Name *
                    </label>
                    <input
                      required
                      maxLength={BLUEPRINT_LIMITS.NAME_MAX}
                      value={staffName}
                      onChange={(e) => setStaffName(e.target.value)}
                      placeholder="Enter staff name"
                      className="ae-saas-input min-h-[44px] w-full rounded-xl px-3.5 py-2.5 text-[15px]"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-[13px] font-semibold text-slate-700">
                      Mobile Number *
                    </label>
                    <input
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
                      className="ae-saas-input min-h-[44px] w-full rounded-xl px-3.5 py-2.5 text-[15px]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="mt-2 flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#064e3b] to-[#047857] py-3.5 text-[15px] font-bold text-white shadow-sm transition hover:brightness-105 disabled:opacity-60"
                  >
                    {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                    <span>{submitting ? 'Sending Request…' : 'Send Approval Request'}</span>
                  </button>
                </form>

                <button
                  type="button"
                  onClick={onSignOut}
                  className="mt-4 min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-100"
                >
                  Use Different Account
                </button>
              </div>
            ) : (
              <div key={`auth-status-${userProfile.status}`} className="ae-view-switch">
                <div className="mb-5">
                  <div
                    className={`mb-2 inline-flex items-center gap-2 ${
                      userProfile.status === 'rejected' ? 'text-red-700' : 'text-amber-700'
                    }`}
                  >
                    {userProfile.status === 'rejected' ? (
                      <ShieldAlert className="h-5 w-5" />
                    ) : (
                      <Clock className="h-5 w-5" />
                    )}
                    <span className="text-xs font-semibold uppercase tracking-wider">
                      {userProfile.status === 'rejected' ? 'Request Declined' : 'Pending Verification'}
                    </span>
                  </div>
                  <h2 className="ae-display-font m-0 mb-1.5 text-[23px] font-extrabold text-slate-900">
                    {userProfile.status === 'rejected'
                      ? 'Access Request Declined'
                      : 'Awaiting Account Approval'}
                  </h2>
                  <p className="m-0 text-sm text-slate-600">
                    Account: <span className="font-semibold text-slate-900">{userProfile.email}</span>
                  </p>
                </div>

                <div
                  className={`mb-5 rounded-xl border p-4 text-sm leading-relaxed ${
                    userProfile.status === 'rejected'
                      ? 'border-red-200 bg-red-50 text-red-900'
                      : 'border-amber-200 bg-amber-50 text-amber-950'
                  }`}
                >
                  {userProfile.status === 'rejected' ? (
                    <>
                      Your staff access request for <strong>{userProfile.name}</strong> ({userProfile.mobile}) was not approved by the Administrator.
                    </>
                  ) : (
                    <>
                      Hello <strong>{userProfile.name}</strong> ({userProfile.mobile}), aapka account abhi Administrator approval ke liye pending hai. Approval milte hi aap yahan se login kar payenge.
                    </>
                  )}
                </div>

                <button
                  type="button"
                  onClick={onSignOut}
                  className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-100"
                >
                  Sign Out / Switch Account
                </button>
              </div>
            )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};

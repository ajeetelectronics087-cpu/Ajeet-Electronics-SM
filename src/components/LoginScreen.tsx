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
  Lock,
  Mail,
  MailCheck,
  MessageSquare,
  Phone,
  Plus,
  ShieldAlert,
  User as UserIcon,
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

const REMEMBER_STORAGE_KEY = 'ae_remember_identifier';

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

const CompanyLogoOrb: React.FC = () => {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div className="mb-2.5 flex flex-col items-center sm:mb-3">
      <div className="ae-neu-logo-ring flex h-16 w-16 items-center justify-center rounded-full p-1.5 sm:h-[76px] sm:w-[76px] sm:p-2">
        <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-white p-1.5 shadow-inner sm:p-2">
          {imgFailed ? (
            <Building2 className="h-7 w-7 text-[#0072ff]" aria-hidden="true" />
          ) : (
            <img
              src="/assets/logo.png"
              alt="Ajeet Electronics SM logo"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="h-full w-full select-none object-contain"
            />
          )}
        </div>
      </div>
      <div className="mt-2 text-center sm:mt-2.5">
        <span className="ae-display-font text-[13.5px] font-bold tracking-tight text-slate-800 sm:text-[15px]">
          Ajeet Electronics SM
        </span>
      </div>
    </div>
  );
};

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

  const cardWidthClass =
    !firebaseUser && authTab === 'signup' ? 'max-w-[500px]' : 'max-w-[440px]';

  const renderInlineFeedback = () => (
    <>
      {inlineError && (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2.5 rounded-2xl border border-red-200/90 bg-red-50/90 px-3.5 py-2.5 text-[13px] font-medium text-red-800 shadow-xs"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
          <span>{inlineError}</span>
        </div>
      )}

      {inlineSuccess && (
        <div
          role="status"
          className="mb-4 flex items-start gap-2.5 rounded-2xl border border-emerald-200/90 bg-emerald-50/90 px-3.5 py-2.5 text-[13px] font-medium text-emerald-900 shadow-xs"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
          <span>{inlineSuccess}</span>
        </div>
      )}
    </>
  );

  const renderBranchSelector = () => (
    <div className="mb-3 sm:mb-4">
      <div className="mb-1.5 flex items-center justify-between text-[12px] font-semibold text-slate-600">
        <span>Company Branch *</span>
        <span className="font-bold text-[#0072ff]">{getBranchShortLabel(selectedBranch)}</span>
      </div>
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
        {BRANCHES.map((b) => {
          const active = selectedBranch === b.id;
          return (
            <button
              key={b.id}
              type="button"
              onClick={() => onSelectBranch(b.id)}
              className={`flex min-h-[44px] flex-col items-start justify-center rounded-2xl px-3 py-1.5 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0072ff] sm:min-h-[48px] sm:px-3.5 sm:py-2 ${
                active
                  ? 'ae-neu-branch-btn-active text-slate-900'
                  : 'ae-neu-branch-btn text-slate-700 hover:text-slate-900'
              }`}
            >
              <div className="flex w-full items-center justify-between gap-1.5 text-[12.5px] font-bold sm:text-[13px]">
                <span className="whitespace-nowrap">{b.shortLabel}</span>
                {active && (
                  <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#0072ff] text-white shadow-xs">
                    <Check className="h-2.5 w-2.5" strokeWidth={3} />
                  </span>
                )}
              </div>
              <span className="mt-0.5 text-[10.5px] font-medium text-slate-500 sm:text-[11px]">
                {b.id === 'gursahaiganj' ? 'Kannauj · UP' : 'Kanpur · UP'}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );

  const renderGoogleDividerAndButton = () => (
    <>
      <div className="my-3 flex items-center gap-3 text-[11px] font-semibold uppercase tracking-widest text-slate-400 sm:my-3.5">
        <span className="h-px flex-1 bg-slate-300/80" />
        <span>or</span>
        <span className="h-px flex-1 bg-slate-300/80" />
      </div>

      <button
        type="button"
        disabled={busy}
        onClick={onGoogleSignIn}
        className="ae-neu-btn-secondary flex min-h-[44px] w-full items-center justify-center gap-2.5 rounded-2xl px-4 py-2 text-[13.5px] font-bold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0072ff] disabled:opacity-60 sm:min-h-[46px] sm:py-2.5 sm:text-[14px]"
      >
        {authLoading ? (
          <Loader2 className="h-4 w-4 animate-spin text-[#0072ff]" />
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
    <div className="ae-neu-shell relative flex min-h-[100dvh] w-full flex-col justify-center overflow-x-hidden overflow-y-auto px-0 py-0 sm:items-center sm:px-6 sm:py-5">
      {/* Floating Neumorphic Spheres (desktop & tablet full-screen stage) */}
      <div
        aria-hidden="true"
        className="ae-neu-orb pointer-events-none fixed left-[6%] top-[10%] hidden h-28 w-28 opacity-90 sm:block lg:left-[14%] lg:top-[14%] lg:h-36 lg:w-36"
      />
      <div
        aria-hidden="true"
        className="ae-neu-orb pointer-events-none fixed right-[9%] top-[24%] hidden h-14 w-14 opacity-90 md:block lg:right-[18%] lg:top-[22%] lg:h-16 lg:w-16"
      />
      <div
        aria-hidden="true"
        className="ae-neu-orb pointer-events-none fixed bottom-[10%] right-[7%] hidden h-24 w-24 opacity-90 sm:block lg:bottom-[14%] lg:right-[15%] lg:h-32 lg:w-32"
      />
      <div
        aria-hidden="true"
        className="ae-neu-orb-inset pointer-events-none fixed bottom-[14%] left-[10%] hidden h-16 w-16 opacity-80 lg:block"
      />

      <main className={`ae-auth-card relative z-10 mx-auto w-full ${cardWidthClass}`}>
        <div className="ae-neu-card flex min-h-[100dvh] w-full flex-col justify-center px-5 py-4 sm:min-h-0 sm:px-8 sm:py-6">
          <div className="mx-auto w-full max-w-[420px] sm:max-w-none">
            <CompanyLogoOrb />

            {loginSuccess ? (
              <div key="auth-login-success" className="ae-view-switch py-6 text-center">
                <div className="ae-neu-logo-ring mx-auto mb-3.5 flex h-12 w-12 items-center justify-center rounded-full text-emerald-700">
                  <CheckCircle2 className="h-6 w-6" />
                </div>
                <h1 className="ae-display-font m-0 mb-1 text-[23px] font-extrabold text-slate-900">
                  Welcome Back
                </h1>
                <p className="m-0 text-xs font-medium text-slate-600">
                  Signed in cleanly · Opening Ajeet Electronics SM Dashboard…
                </p>
              </div>
            ) : !firebaseUser ? (
              <div key={viewKey} className="ae-view-switch">
                <div className="mb-3.5 text-center sm:mb-4">
                  <h1 className="ae-display-font m-0 text-[22px] font-extrabold tracking-tight text-slate-900 sm:text-[26px]">
                    {authTab === 'forgot'
                      ? 'Reset Password'
                      : authTab === 'signup'
                        ? 'Create Account'
                        : 'Welcome'}
                  </h1>
                  <p className="mt-0.5 text-[12.5px] font-medium text-slate-500 sm:text-[13px]">
                    {authTab === 'forgot'
                      ? 'Recover your account via Email or Mobile'
                    : authTab === 'signup'
                      ? 'Register your staff profile · Solar Inventory Portal'
                      : 'Login to continue your journey'}
                </p>
              </div>

              {renderBranchSelector()}
              {renderInlineFeedback()}

              {authTab === 'forgot' ? (
                <form onSubmit={handleForgotSubmit} className="space-y-4">
                  <div className="rounded-2xl border border-amber-300/70 bg-amber-50/80 px-3.5 py-2.5 text-xs leading-relaxed text-amber-950">
                    Apna registered email ya 10-digit mobile number daalein. Linked email par password reset verification link bheja jayega.
                  </div>

                  <div>
                    <label
                      htmlFor="ae-forgot-identifier"
                      className="mb-1.5 block text-[12.5px] font-semibold text-slate-700"
                    >
                      Registered Email or Mobile Number
                    </label>
                    <div className="ae-neu-input-wrap">
                      <div className="relative z-10 flex items-center">
                        <Mail className="pointer-events-none absolute left-3.5 h-4 w-4 text-slate-500" />
                        <input
                          id="ae-forgot-identifier"
                          type="text"
                          inputMode="email"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="name@example.com or 10-digit mobile"
                          className="ae-neu-input min-h-[48px] py-2.5 pl-10 pr-3.5 text-[14.5px]"
                        />
                      </div>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={busy}
                    className="ae-neu-btn-primary flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl px-5 py-3 text-[15px] font-bold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0072ff] disabled:opacity-60"
                  >
                    {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                    <span>{busy ? 'Sending…' : 'Send Password Reset Link'}</span>
                  </button>

                  <div className="pt-1 text-center">
                    <button
                      type="button"
                      onClick={() => switchTab('login')}
                      className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-[13px] font-bold text-[#0072ff] transition hover:underline"
                    >
                      <ArrowLeft className="h-4 w-4" />
                      <span>Back to Login</span>
                    </button>
                  </div>
                </form>
              ) : authTab === 'signup' ? (
                <>
                  <div id="ae-sms-recaptcha" />
                  {smsOtpSent ? (
                    <form onSubmit={handleConfirmOtpSubmit} className="space-y-4">
                      <div className="rounded-2xl border border-emerald-300/70 bg-emerald-50/85 p-3.5 text-xs leading-relaxed text-emerald-950">
                        SMS OTP sent to <strong>+91 {normalizePhoneNumber(signupMobile)}</strong>. Verify hone ke baad aap Mobile Number ya Email + Password se login kar payenge.
                      </div>
                      <div>
                        <label
                          htmlFor="ae-sms-otp"
                          className="mb-1.5 block text-[12.5px] font-semibold text-slate-700"
                        >
                          Enter 6-Digit SMS OTP *
                        </label>
                        <div className="ae-neu-input-wrap">
                          <input
                            id="ae-sms-otp"
                            type="text"
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            maxLength={6}
                            required
                            value={smsOtp}
                            onChange={(e) => setSmsOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                            placeholder="6-digit OTP"
                            className="ae-neu-input min-h-[50px] px-3.5 py-2.5 text-center text-[18px] font-bold tracking-[0.35em]"
                          />
                        </div>
                      </div>
                      <button
                        type="submit"
                        disabled={busy}
                        className="ae-neu-btn-primary flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl px-5 py-3 text-[15px] font-bold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0072ff] disabled:opacity-60"
                      >
                        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                        <span>{busy ? 'Verifying OTP…' : 'Verify OTP & Create Account'}</span>
                      </button>
                      <div className="grid grid-cols-2 gap-3">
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
                          className="ae-neu-btn-secondary min-h-[42px] rounded-2xl px-3 py-2 text-xs font-bold text-[#0072ff] disabled:opacity-60"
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
                          className="ae-neu-btn-secondary min-h-[42px] rounded-2xl px-3 py-2 text-xs font-bold text-slate-700"
                        >
                          Edit Details
                        </button>
                      </div>
                    </form>
                  ) : (
                    <form onSubmit={handlePasswordSignUpSubmit} className="space-y-3.5">
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label
                            htmlFor="ae-signup-name"
                            className="mb-1 block text-[12px] font-semibold text-slate-700"
                          >
                            Full Name *
                          </label>
                          <div className="ae-neu-input-wrap">
                            <div className="relative z-10 flex items-center">
                              <UserIcon className="pointer-events-none absolute left-3 h-4 w-4 text-slate-500" />
                              <input
                                id="ae-signup-name"
                                type="text"
                                required
                                maxLength={BLUEPRINT_LIMITS.NAME_MAX}
                                value={signupName}
                                onChange={(e) => setSignupName(e.target.value)}
                                placeholder="Full name"
                                className="ae-neu-input min-h-[46px] py-2 pl-9 pr-3 text-[14px]"
                              />
                            </div>
                          </div>
                        </div>
                        <div>
                          <label
                            htmlFor="ae-signup-mobile"
                            className="mb-1 block text-[12px] font-semibold text-slate-700"
                          >
                            Mobile Number *
                          </label>
                          <div className="ae-neu-input-wrap">
                            <div className="relative z-10 flex items-center">
                              <Phone className="pointer-events-none absolute left-3 h-4 w-4 text-slate-500" />
                              <input
                                id="ae-signup-mobile"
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
                                className="ae-neu-input min-h-[46px] py-2 pl-9 pr-3 text-[14px]"
                              />
                            </div>
                          </div>
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="ae-signup-email"
                          className="mb-1 block text-[12px] font-semibold text-slate-700"
                        >
                          Email Address *
                        </label>
                        <div className="ae-neu-input-wrap">
                          <div className="relative z-10 flex items-center">
                            <Mail className="pointer-events-none absolute left-3.5 h-4 w-4 text-slate-500" />
                            <input
                              id="ae-signup-email"
                              type="email"
                              required
                              autoComplete="email"
                              value={email}
                              onChange={(e) => setEmail(e.target.value)}
                              placeholder="name@example.com"
                              className="ae-neu-input min-h-[46px] py-2 pl-10 pr-3.5 text-[14px]"
                            />
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label
                            htmlFor="ae-signup-password"
                            className="mb-1 block text-[12px] font-semibold text-slate-700"
                          >
                            Password *
                          </label>
                          <div className="ae-neu-input-wrap">
                            <div className="relative z-10 flex items-center">
                              <Lock className="pointer-events-none absolute left-3 h-4 w-4 text-slate-500" />
                              <input
                                id="ae-signup-password"
                                type={showPassword ? 'text' : 'password'}
                                required
                                minLength={6}
                                autoComplete="new-password"
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                placeholder="Min 6 chars"
                                className="ae-neu-input min-h-[46px] py-2 pl-9 pr-3 text-[14px]"
                              />
                            </div>
                          </div>
                        </div>
                        <div>
                          <label
                            htmlFor="ae-signup-confirm"
                            className="mb-1 block text-[12px] font-semibold text-slate-700"
                          >
                            Confirm Password *
                          </label>
                          <div className="ae-neu-input-wrap">
                            <div className="relative z-10 flex items-center">
                              <Lock className="pointer-events-none absolute left-3 h-4 w-4 text-slate-500" />
                              <input
                                id="ae-signup-confirm"
                                type={showPassword ? 'text' : 'password'}
                                required
                                minLength={6}
                                autoComplete="new-password"
                                value={confirmPassword}
                                onChange={(e) => setConfirmPassword(e.target.value)}
                                placeholder="Re-enter password"
                                className="ae-neu-input min-h-[46px] py-2 pl-9 pr-3 text-[14px]"
                              />
                            </div>
                          </div>
                        </div>
                      </div>

                      <div>
                        <label className="mb-1.5 block text-[12px] font-semibold text-slate-700">
                          Verification Method *
                        </label>
                        <div className="grid grid-cols-2 gap-2.5">
                          <button
                            type="button"
                            onClick={() => setSignupVerifyMethod('email')}
                            className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-2xl px-3 py-2 text-[12.5px] font-bold transition ${
                              signupVerifyMethod === 'email'
                                ? 'ae-neu-branch-btn-active text-[#0072ff]'
                                : 'ae-neu-branch-btn text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            <MailCheck className="h-4 w-4 shrink-0" />
                            <span className="whitespace-nowrap">Email Link</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setSignupVerifyMethod('sms')}
                            className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-2xl px-3 py-2 text-[12.5px] font-bold transition ${
                              signupVerifyMethod === 'sms'
                                ? 'ae-neu-branch-btn-active text-[#0072ff]'
                                : 'ae-neu-branch-btn text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            <MessageSquare className="h-4 w-4 shrink-0" />
                            <span className="whitespace-nowrap">SMS OTP</span>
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
                            className="h-4 w-4 rounded border-slate-400 accent-[#0072ff]"
                          />
                          <span>Show passwords</span>
                        </label>
                        <span className="font-medium text-slate-500">
                          {signupVerifyMethod === 'sms'
                            ? '6-digit SMS OTP verification'
                            : 'Email verification link'}
                        </span>
                      </div>

                      <button
                        type="submit"
                        disabled={busy}
                        className="ae-neu-btn-primary flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl px-5 py-3 text-[15px] font-bold tracking-wide transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0072ff] disabled:opacity-60"
                      >
                        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                        <span className="whitespace-nowrap">
                          {busy
                            ? signupVerifyMethod === 'sms'
                              ? 'Sending SMS OTP…'
                              : 'Creating Account…'
                            : signupVerifyMethod === 'sms'
                              ? 'Send SMS OTP & Sign Up'
                              : 'Create Account'}
                        </span>
                      </button>
                    </form>
                  )}

                  {renderGoogleDividerAndButton()}

                  <div className="mt-4 flex items-center justify-center gap-3 text-[13px] font-medium text-slate-600">
                    <span>Already have an account?</span>
                    <button
                      type="button"
                      onClick={() => switchTab('login')}
                      aria-label="Switch to Login"
                      title="Back to Login"
                      className="ae-neu-switch-circle flex h-9 w-9 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0072ff] sm:h-10 sm:w-10"
                    >
                      <ArrowLeft className="h-4 w-4" strokeWidth={2.5} />
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <form onSubmit={handlePasswordLoginSubmit} className="space-y-3 sm:space-y-3.5">
                    <div>
                      <label
                        htmlFor="ae-login-identifier"
                        className="mb-1 block text-[12px] font-semibold text-slate-700 sm:mb-1.5 sm:text-[12.5px]"
                      >
                        Email or Mobile Number
                      </label>
                      <div className="ae-neu-input-wrap">
                        <div className="relative z-10 flex items-center">
                          <Mail className="pointer-events-none absolute left-3.5 h-4 w-4 text-slate-500" />
                          <input
                            id="ae-login-identifier"
                            type="text"
                            inputMode="email"
                            required
                            autoComplete="username"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="Email address or 10-digit mobile"
                            className="ae-neu-input min-h-[44px] py-2 pl-10 pr-4 text-[14px] sm:min-h-[48px] sm:py-2.5 sm:text-[14.5px]"
                          />
                        </div>
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="ae-login-password"
                        className="mb-1 block text-[12px] font-semibold text-slate-700 sm:mb-1.5 sm:text-[12.5px]"
                      >
                        Password
                      </label>
                      <div className="ae-neu-input-wrap">
                        <div className="relative z-10 flex items-center">
                          <Lock className="pointer-events-none absolute left-3.5 h-4 w-4 text-slate-500" />
                          <input
                            id="ae-login-password"
                            type={showPassword ? 'text' : 'password'}
                            required
                            autoComplete="current-password"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="Enter password"
                            className="ae-neu-input min-h-[44px] py-2 pl-10 pr-14 text-[14px] sm:min-h-[48px] sm:py-2.5 sm:text-[14.5px]"
                          />
                          <button
                            type="button"
                            data-password-toggle="true"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => setShowPassword((v) => !v)}
                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                            className="absolute right-2 z-20 inline-flex min-h-[34px] items-center gap-1 rounded-xl px-2 py-1 text-xs font-semibold text-slate-600 transition hover:bg-white/60 hover:text-slate-900"
                          >
                            {showPassword ? (
                              <EyeOff className="h-4 w-4" />
                            ) : (
                              <Eye className="h-4 w-4" />
                            )}
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[12px] sm:text-[12.5px]">
                      <label className="flex cursor-pointer select-none items-center gap-2 font-medium text-slate-600 hover:text-slate-900">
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
                          className="h-4 w-4 rounded border-slate-400 accent-[#0072ff]"
                        />
                        <span>Remember me</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => switchTab('forgot')}
                        className="font-semibold text-[#0072ff] transition hover:underline"
                      >
                        Forgot Password?
                      </button>
                    </div>

                    <button
                      type="submit"
                      disabled={busy}
                      className="ae-neu-btn-primary flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl px-5 py-2.5 text-[15px] font-bold tracking-wide transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0072ff] disabled:opacity-60 sm:min-h-[48px] sm:py-3"
                    >
                      {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                      <span className="whitespace-nowrap">
                        {busy ? 'Signing in…' : 'Login'}
                      </span>
                    </button>
                  </form>

                  {renderGoogleDividerAndButton()}

                  <div className="mt-3.5 flex items-center justify-center gap-3 text-[12.5px] font-medium text-slate-600 sm:mt-4 sm:text-[13px]">
                    <span>Don&apos;t have an account?</span>
                    <button
                      type="button"
                      onClick={() => switchTab('signup')}
                      aria-label="Create new account"
                      title="Create Account"
                      className="ae-neu-switch-circle flex h-9 w-9 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0072ff] sm:h-10 sm:w-10"
                    >
                      <Plus className="h-4 w-4 sm:h-5 sm:w-5" strokeWidth={2.5} />
                    </button>
                  </div>
                </>
              )}
            </div>
          ) : !isEmailVerified ? (
            <div key="auth-verify" className="ae-view-switch">
              <div className="mb-4 text-center">
                <div className="mb-1 inline-flex items-center gap-1.5 text-amber-700">
                  <MailCheck className="h-4 w-4" />
                  <span className="text-xs font-bold uppercase tracking-wider">
                    Email Verification
                  </span>
                </div>
                <h1 className="ae-display-font m-0 text-[23px] font-extrabold text-slate-900">
                  Verify Your Email
                </h1>
                <p className="mt-1 text-xs font-medium text-slate-600">
                  Account: <span className="font-bold text-slate-900">{firebaseUser.email}</span>
                </p>
              </div>

              <div className="mb-5 rounded-2xl border border-amber-300/70 bg-amber-50/85 p-4 text-sm leading-relaxed text-amber-950">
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
                  className="ae-neu-btn-primary flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 text-[14.5px] font-bold disabled:opacity-60"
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
                  className="ae-neu-btn-secondary min-h-[44px] w-full rounded-2xl py-2.5 text-sm font-bold text-[#0072ff] disabled:opacity-60"
                >
                  Resend Verification Email
                </button>
                <button
                  type="button"
                  onClick={onSignOut}
                  className="ae-neu-btn-secondary min-h-[44px] w-full rounded-2xl py-2.5 text-sm font-semibold text-slate-700"
                >
                  Sign Out / Use Different Account
                </button>
              </div>
            </div>
          ) : !userProfile ? (
            <div key="auth-staff-request" className="ae-view-switch">
              <div className="mb-4 text-center">
                <h1 className="ae-display-font m-0 text-[23px] font-extrabold text-slate-900">
                  Staff Approval Request
                </h1>
                <p className="mt-1 text-xs font-medium text-slate-600">
                  Signed in as <span className="font-bold text-slate-900">{firebaseUser.email}</span>
                </p>
              </div>

              <div className="mb-4 rounded-2xl border border-emerald-300/70 bg-emerald-50/85 p-3.5 text-[13px] leading-relaxed text-emerald-950">
                Your signup request will be sent for approval. You can access inventory once your account is approved.
              </div>

              <form onSubmit={handleStaffSubmit} className="space-y-3.5">
                <div>
                  <label
                    htmlFor="ae-staff-name"
                    className="mb-1.5 block text-[12.5px] font-semibold text-slate-700"
                  >
                    Full Name *
                  </label>
                  <div className="ae-neu-input-wrap">
                    <input
                      id="ae-staff-name"
                      required
                      maxLength={BLUEPRINT_LIMITS.NAME_MAX}
                      value={staffName}
                      onChange={(e) => setStaffName(e.target.value)}
                      placeholder="Enter staff name"
                      className="ae-neu-input min-h-[46px] px-3.5 py-2.5 text-[14.5px]"
                    />
                  </div>
                </div>
                <div>
                  <label
                    htmlFor="ae-staff-mobile"
                    className="mb-1.5 block text-[12.5px] font-semibold text-slate-700"
                  >
                    Mobile Number *
                  </label>
                  <div className="ae-neu-input-wrap">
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
                      className="ae-neu-input min-h-[46px] px-3.5 py-2.5 text-[14.5px]"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="ae-neu-btn-primary mt-2 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl py-3.5 text-[15px] font-bold disabled:opacity-60"
                >
                  {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>{submitting ? 'Sending Request…' : 'Send Approval Request'}</span>
                </button>
              </form>

              <button
                type="button"
                onClick={onSignOut}
                className="ae-neu-btn-secondary mt-4 min-h-[44px] w-full rounded-2xl py-2.5 text-sm font-semibold text-slate-700"
              >
                Use Different Account
              </button>
            </div>
          ) : (
            <div key={`auth-status-${userProfile.status}`} className="ae-view-switch">
              <div className="mb-4 text-center">
                <div
                  className={`mb-1 inline-flex items-center gap-1.5 ${
                    userProfile.status === 'rejected' ? 'text-red-700' : 'text-amber-700'
                  }`}
                >
                  {userProfile.status === 'rejected' ? (
                    <ShieldAlert className="h-4 w-4" />
                  ) : (
                    <Clock className="h-4 w-4" />
                  )}
                  <span className="text-xs font-bold uppercase tracking-wider">
                    {userProfile.status === 'rejected' ? 'Request Declined' : 'Pending Verification'}
                  </span>
                </div>
                <h1 className="ae-display-font m-0 text-[23px] font-extrabold text-slate-900">
                  {userProfile.status === 'rejected'
                    ? 'Access Request Declined'
                    : 'Awaiting Account Approval'}
                </h1>
                <p className="mt-1 text-xs font-medium text-slate-600">
                  Account: <span className="font-bold text-slate-900">{userProfile.email}</span>
                </p>
              </div>

              <div
                className={`mb-5 rounded-2xl border p-4 text-sm leading-relaxed ${
                  userProfile.status === 'rejected'
                    ? 'border-red-300/70 bg-red-50/85 text-red-900'
                    : 'border-amber-300/70 bg-amber-50/85 text-amber-950'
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
                className="ae-neu-btn-secondary min-h-[44px] w-full rounded-2xl py-3 text-sm font-semibold text-slate-700"
              >
                Sign Out / Switch Account
              </button>
            </div>
          )}
          </div>
        </div>
      </main>
    </div>
  );
};

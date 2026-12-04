import React, { useState } from 'react';
import { Download, Smartphone, WifiOff, X, Check, Copy, ShieldCheck } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'header' | 'sidebar' | 'login';
  onNotify?: (msg: string) => void;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'header',
  onNotify,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [guideMode, setGuideMode] = useState<'none' | 'ios' | 'android-safe' | 'browser'>('none');
  const [copied, setCopied] = useState(false);

  if (isInstalled) {
    return null;
  }

  const isAndroid =
    typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent);
  const isPreviewRunApp =
    typeof window !== 'undefined' && window.location.hostname.endsWith('.run.app');

  const handleClick = async () => {
    // On *.run.app preview URLs, Android WebAPK triggers Play Protect warning;
    // guide Android users to safe shortcut or Firebase Hosting instead.
    if (isAndroid && isPreviewRunApp) {
      setGuideMode('android-safe');
      return;
    }

    if (isInstallable) {
      const accepted = await install();
      if (accepted && onNotify) {
        onNotify('Ajeet Electronics SM app install ho gaya hai!');
      }
      return;
    }
    if (isIOS) {
      setGuideMode('ios');
      return;
    }
    setGuideMode('browser');
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setCopied(true);
      onNotify?.('App URL copied!');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      onNotify?.('Browser address bar se URL copy karein.');
    }
  };

  const buttonClasses =
    variant === 'sidebar'
      ? 'flex w-full items-center gap-3 rounded-[9px] bg-[#244c68] px-3.5 py-2.5 text-left text-sm font-semibold text-white hover:bg-[#2f6083] transition'
      : variant === 'login'
        ? 'mt-3 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:border-emerald-700/35 hover:bg-emerald-50/70 hover:text-emerald-950'
        : 'inline-flex items-center gap-1.5 whitespace-nowrap rounded-[10px] bg-[#1b3044] px-3 py-2 text-xs font-bold text-white shadow-sm hover:bg-[#284d6c] transition';

  return (
    <>
      <button type="button" onClick={handleClick} className={buttonClasses}>
        {isIOS ? <Smartphone className="h-4 w-4 shrink-0" /> : <Download className="h-4 w-4 shrink-0" />}
        <span>{isAndroid && isPreviewRunApp ? 'Add to Phone Safely' : 'Install App'}</span>
      </button>

      {guideMode !== 'none' && (
        <div
          className="fixed inset-0 z-[100001] flex items-center justify-center bg-black/50 p-4"
          onClick={() => setGuideMode('none')}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white p-6 text-[#202938] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <img
                  src="/pwa-192x192.png"
                  alt="Ajeet Solar"
                  className="h-10 w-10 rounded-xl border border-[#e2e8f0] bg-white object-contain p-0.5"
                />
                <div>
                  <h3 className="m-0 text-base font-extrabold text-[#1c2938]">
                    {guideMode === 'ios'
                      ? 'Install on iPhone / iPad'
                      : guideMode === 'android-safe'
                        ? 'Phone par Safe Tarike se Chalayein'
                        : 'Install Ajeet Electronics SM'}
                  </h3>
                  <p className="m-0 text-xs text-[#64748b]">
                    {guideMode === 'android-safe'
                      ? 'Bina kisi Harmful App warning ke use karein'
                      : 'Phone aur Desktop par app ki tarah chalayein'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setGuideMode('none')}
                className="rounded-lg p-1 text-[#64748b] hover:bg-slate-100"
                aria-label="Close install guide"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {guideMode === 'ios' ? (
              <ol className="space-y-2 rounded-xl bg-[#f8fafc] p-4 text-sm text-[#334155] list-decimal list-inside">
                <li>
                  Safari browser me neeche <strong>Share</strong> icon par tap karein.
                </li>
                <li>
                  Neeche scroll karke <strong>Add to Home Screen</strong> select karein.
                </li>
                <li>
                  Top-right me <strong>Add</strong> par tap karein — app home screen par aa jayega.
                </li>
              </ol>
            ) : guideMode === 'android-safe' ? (
              <div className="space-y-3 text-sm text-[#334155]">
                <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs leading-relaxed text-emerald-900">
                  <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-emerald-700" />
                  <span>
                    Preview URL (<code>*.run.app</code>) par APK install karne se Play Protect warning aati hai. Bina APK ke safe shortcut banayein:
                  </span>
                </div>
                <ol className="space-y-2 rounded-xl bg-[#f8fafc] p-4 list-decimal list-inside">
                  <li>
                    Chrome me upar right side <strong>⋮ (3 dots)</strong> par tap karein → <strong>Add to Home screen</strong> chunein.
                  </li>
                  <li>
                    <strong>&ldquo;Create shortcut&rdquo;</strong> par tap karein (Install / APK na chunein) — koi warning nahi aayegi aur Home screen par icon ban jayega.
                  </li>
                  <li>
                    Full App Install bina warning ke chalane ke liye is project ko <strong>Firebase Hosting</strong> (<code>.web.app</code>) par deploy karein.
                  </li>
                </ol>
              </div>
            ) : (
              <div className="space-y-3">
                <ol className="space-y-2 rounded-xl bg-[#f8fafc] p-4 text-sm text-[#334155] list-decimal list-inside">
                  <li>
                    <strong>Computer (Chrome / Edge):</strong> Sabse upar right corner me <strong>⋮ (3 dots)</strong> par click karein → <strong>Cast, save, and share</strong> → <strong>Install page as app…</strong> chunein.
                  </li>
                  <li>
                    <strong>Mobile (Android Chrome):</strong> Browser me upar right side <strong>⋮ (3 dots)</strong> → <strong>Add to Home screen → Create shortcut</strong> par tap karein (preview URL par bina warning ke safe chalega).
                  </li>
                </ol>
                <div className="flex items-center gap-2 rounded-xl border border-[#dce3eb] bg-[#f8fafc] px-3 py-2 text-xs text-[#475569]">
                  <span className="truncate flex-1 font-mono">
                    {typeof window !== 'undefined' ? window.location.origin : ''}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyUrl}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#1b3044] px-2.5 py-1.5 font-bold text-white hover:bg-[#284d6c]"
                  >
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copied ? 'Copied' : 'Copy Link'}</span>
                  </button>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setGuideMode('none')}
              className="mt-4 w-full rounded-xl bg-[#e9eef7] py-2.5 text-sm font-bold text-[#26364b] hover:bg-[#dce4f2]"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 z-[100002] flex items-center gap-2 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-bold text-white shadow-lg"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0" />
      <span>Offline Mode — Cached app active</span>
    </div>
  );
};

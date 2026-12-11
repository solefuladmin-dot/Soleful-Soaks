import React, { useEffect, useState } from 'react';
import { CloseIcon } from './Icons';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

const DISMISS_KEY = 'soleful:pwa_dismissed_at';
const DISMISS_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach((fn) => fn());
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e as BeforeInstallPromptEvent;
    notifyListeners();
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    notifyListeners();
  });
}

export function isStandaloneApp(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia?.('(display-mode: standalone)')?.matches === true ||
    nav.standalone === true
  );
}

export function isIosSafari(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent || '';
  const isIos = /iphone|ipad|ipod/i.test(ua);
  const isSafari = /safari/i.test(ua) && !/crios|fxios|edgios/i.test(ua);
  return isIos && isSafari;
}

export function canPromptInstall(): boolean {
  return Boolean(deferredInstallPrompt);
}

export async function triggerPwaInstall(): Promise<'accepted' | 'dismissed' | 'ios' | 'unavailable'> {
  if (deferredInstallPrompt) {
    try {
      await deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      notifyListeners();
      return choice.outcome;
    } catch {
      return 'unavailable';
    }
  }
  if (isIosSafari()) {
    return 'ios';
  }
  return 'unavailable';
}

function isDismissedRecently(): boolean {
  try {
    const raw = localStorage.getItem(DISMISS_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    return Number.isFinite(ts) && Date.now() - ts < DISMISS_DAYS_MS;
  } catch {
    return false;
  }
}

export const PwaInstallBanner: React.FC = () => {
  const [, forceTick] = useState(0);
  const [dismissed, setDismissed] = useState<boolean>(() => isDismissedRecently());
  const [iosTipOpen, setIosTipOpen] = useState(false);

  useEffect(() => {
    const onChange = () => forceTick((t) => t + 1);
    listeners.add(onChange);
    return () => {
      listeners.delete(onChange);
    };
  }, []);

  if (isStandaloneApp() || dismissed) return null;

  const canInstallNative = canPromptInstall();
  const ios = isIosSafari();
  if (!canInstallNative && !ios) return null;

  const handleDismiss = () => {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {}
    setDismissed(true);
  };

  const handleInstall = async () => {
    const res = await triggerPwaInstall();
    if (res === 'ios') {
      setIosTipOpen(true);
    } else if (res === 'accepted') {
      setDismissed(true);
    }
  };

  return (
    <div
      role="dialog"
      aria-label="Pasang Aplikasi Soleful Soaks!"
      style={{
        position: 'fixed',
        bottom: '84px',
        left: '14px',
        right: '14px',
        maxWidth: '440px',
        margin: '0 auto',
        zIndex: 8500,
        background: '#ffffff',
        border: '1px solid #cbd5e1',
        borderRadius: '18px',
        boxShadow: '0 12px 32px rgba(0, 27, 58, 0.2)',
        padding: '14px 16px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
        <img
          src="/solecare_logo.jpg"
          alt="Soleful Soaks!"
          style={{
            width: '44px',
            height: '44px',
            borderRadius: '12px',
            objectFit: 'cover',
            flexShrink: 0,
            border: '1px solid #e2e8f0',
          }}
        />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
            <strong style={{ fontSize: '0.94rem', color: '#0f172a', lineHeight: 1.25 }}>
              Pasang Aplikasi Soleful Soaks!
            </strong>
            <button
              type="button"
              aria-label="Tutup"
              onClick={handleDismiss}
              style={{
                background: 'transparent',
                border: 'none',
                padding: '2px',
                cursor: 'pointer',
                display: 'flex',
                flexShrink: 0,
              }}
            >
              <CloseIcon size={16} color="#94a3b8" />
            </button>
          </div>
          <p style={{ margin: '4px 0 0', fontSize: '0.78rem', color: '#475569', lineHeight: 1.4 }}>
            Buka layar penuh dari layar utama HP langsung ke kasir.
          </p>

          {iosTipOpen && (
            <div
              style={{
                marginTop: '8px',
                padding: '8px 10px',
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                borderRadius: '10px',
                fontSize: '0.75rem',
                color: '#001b3a',
                fontWeight: 600,
                lineHeight: 1.4,
              }}
            >
              Ketuk ikon Bagikan (Share) lalu pilih &apos;Tambah ke Layar Utama&apos;
            </div>
          )}

          <div style={{ display: 'flex', gap: '8px', marginTop: '12px' }}>
            <button
              type="button"
              onClick={handleDismiss}
              style={{
                flex: 1,
                background: '#f1f5f9',
                border: 'none',
                color: '#475569',
                borderRadius: '10px',
                padding: '8px 12px',
                fontSize: '0.8rem',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Nanti Saja
            </button>
            <button
              type="button"
              onClick={() => void handleInstall()}
              style={{
                flex: 1.4,
                background: '#001b3a',
                border: 'none',
                color: '#ffffff',
                borderRadius: '10px',
                padding: '8px 12px',
                fontSize: '0.8rem',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Pasang Sekarang
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

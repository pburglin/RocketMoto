export type InstallPlatform = 'ios' | 'android' | 'other';

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt: () => Promise<void>;
}

export interface StandaloneWindowLike {
  matchMedia?: (query: string) => { matches: boolean };
  navigator?: { standalone?: boolean } | Navigator;
}

export function isStandaloneMode(win?: StandaloneWindowLike): boolean {
  const target = win ?? (typeof window !== 'undefined' ? window : undefined);
  if (!target) return false;
  const nav = target.navigator as { standalone?: boolean } | undefined;
  if (nav?.standalone === true) return true;
  if (typeof target.matchMedia === 'function') {
    return target.matchMedia('(display-mode: standalone)').matches;
  }
  return false;
}

export function detectInstallPlatform(
  userAgent: string = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  maxTouchPoints: number = typeof navigator !== 'undefined' ? navigator.maxTouchPoints : 0,
): InstallPlatform {
  const ua = userAgent.toLowerCase();
  if (/iphone|ipad|ipod/.test(ua)) return 'ios';
  if (ua.includes('macintosh') && maxTouchPoints > 1) return 'ios';
  if (ua.includes('android')) return 'android';
  return 'other';
}

export function shouldRegisterServiceWorker(
  isProd: boolean,
  hasServiceWorker?: boolean,
): boolean {
  const supported =
    hasServiceWorker ?? (typeof navigator !== 'undefined' && 'serviceWorker' in navigator);
  return Boolean(isProd && supported);
}

// Early module-level capture so beforeinstallprompt is never missed before React mounts.
let deferredPrompt: BeforeInstallPromptEvent | null = null;
let capturedInstalled = false;
let initialized = false;
const listeners = new Set<() => void>();

function notifyListeners(): void {
  for (const fn of listeners) {
    fn();
  }
}

export function initPwaListeners(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    notifyListeners();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    capturedInstalled = true;
    notifyListeners();
  });
}

export function subscribePwaEvents(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getDeferredInstallPrompt(): BeforeInstallPromptEvent | null {
  return deferredPrompt;
}

export function clearDeferredInstallPrompt(): void {
  deferredPrompt = null;
  notifyListeners();
}

export function getCapturedInstalled(): boolean {
  return capturedInstalled;
}

export function registerPwaServiceWorker(isProd: boolean): void {
  if (!shouldRegisterServiceWorker(isProd)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
      // Service worker registration failure should never block app usage.
    });
  });
}

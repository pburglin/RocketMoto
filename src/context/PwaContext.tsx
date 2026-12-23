import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  clearDeferredInstallPrompt,
  detectInstallPlatform,
  getCapturedInstalled,
  getDeferredInstallPrompt,
  initPwaListeners,
  isStandaloneMode,
  subscribePwaEvents,
  type InstallPlatform,
} from '../lib/pwa';

export interface PwaContextValue {
  canPrompt: boolean;
  isInstalled: boolean;
  platform: InstallPlatform;
  instructionsOpen: boolean;
  lastOutcome: 'accepted' | 'dismissed' | null;
  triggerInstall: (triggerEl?: HTMLElement | null) => Promise<void>;
  openInstructions: (triggerEl?: HTMLElement | null) => void;
  closeInstructions: () => void;
}

const PwaContext = createContext<PwaContextValue | null>(null);

export function PwaProvider({ children }: { children: React.ReactNode }) {
  const [canPrompt, setCanPrompt] = useState<boolean>(() => Boolean(getDeferredInstallPrompt()));
  const [isInstalled, setIsInstalled] = useState<boolean>(
    () => getCapturedInstalled() || isStandaloneMode(),
  );
  const [instructionsOpen, setInstructionsOpen] = useState(false);
  const [lastOutcome, setLastOutcome] = useState<'accepted' | 'dismissed' | null>(null);
  const lastTriggerRef = useRef<HTMLElement | null>(null);
  const platform = useMemo(() => detectInstallPlatform(), []);

  useEffect(() => {
    initPwaListeners();
    const sync = () => {
      setCanPrompt(Boolean(getDeferredInstallPrompt()));
      if (getCapturedInstalled() || isStandaloneMode()) {
        setIsInstalled(true);
        setInstructionsOpen(false);
      }
    };
    sync();
    const unsub = subscribePwaEvents(sync);

    let mediaQuery: MediaQueryList | null = null;
    const onMediaChange = () => sync();
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      mediaQuery = window.matchMedia('(display-mode: standalone)');
      mediaQuery.addEventListener?.('change', onMediaChange);
    }

    return () => {
      unsub();
      mediaQuery?.removeEventListener?.('change', onMediaChange);
    };
  }, []);

  const closeInstructions = useCallback(() => {
    setInstructionsOpen(false);
    window.requestAnimationFrame(() => {
      lastTriggerRef.current?.focus?.({ preventScroll: true });
    });
  }, []);

  const openInstructions = useCallback((triggerEl?: HTMLElement | null) => {
    if (triggerEl) lastTriggerRef.current = triggerEl;
    setInstructionsOpen(true);
  }, []);

  const triggerInstall = useCallback(async (triggerEl?: HTMLElement | null) => {
    if (triggerEl) lastTriggerRef.current = triggerEl;
    const deferred = getDeferredInstallPrompt();
    if (!deferred) {
      setInstructionsOpen(true);
      return;
    }

    try {
      await deferred.prompt();
      const choice = await deferred.userChoice;
      setLastOutcome(choice.outcome);
      clearDeferredInstallPrompt();
      if (choice.outcome === 'accepted') {
        setIsInstalled(true);
        setInstructionsOpen(false);
      }
    } catch {
      clearDeferredInstallPrompt();
      setInstructionsOpen(true);
    }
  }, []);

  const value = useMemo<PwaContextValue>(
    () => ({
      canPrompt,
      isInstalled,
      platform,
      instructionsOpen,
      lastOutcome,
      triggerInstall,
      openInstructions,
      closeInstructions,
    }),
    [canPrompt, isInstalled, platform, instructionsOpen, lastOutcome, triggerInstall, openInstructions, closeInstructions],
  );

  return <PwaContext.Provider value={value}>{children}</PwaContext.Provider>;
}

export function usePwa(): PwaContextValue {
  const ctx = useContext(PwaContext);
  if (!ctx) throw new Error('usePwa must be used inside PwaProvider');
  return ctx;
}

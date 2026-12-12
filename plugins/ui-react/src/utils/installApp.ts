import { useCallback, useSyncExternalStore } from 'react';
import { useMediaQueryMatch } from './breakpoints';

/**
 * Chrome's install prompt event (`beforeinstallprompt`), not in TypeScript's
 * DOM types: Chromium only. Held back with `preventDefault()` and shown later
 * with `prompt()`, from a button the person presses.
 */
type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

let deferred: InstallPromptEvent | undefined;
const listeners = new Set<() => void>();
let captured = false;

function notify() {
  listeners.forEach(listener => listener());
}

/**
 * Starts listening for the browser's install prompt. Call once, before the
 * app renders (packages/app/src/index.tsx): Chrome fires the event early in
 * the page's life, and one missed is not sent again until the next load.
 */
export function captureInstallPrompt(): void {
  if (captured || typeof window === 'undefined') {
    return;
  }
  captured = true;
  window.addEventListener('beforeinstallprompt', event => {
    // Not Chrome's own mini-infobar: the portal offers it where it fits.
    event.preventDefault();
    deferred = event as InstallPromptEvent;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    deferred = undefined;
    notify();
  });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const getPrompt = () => deferred;

/**
 * iOS and iPadOS, in any browser: they all add to the home screen through the
 * Share sheet and none fires an install prompt. iPadOS reports itself as a
 * Mac, so a Mac with a touch screen counts too.
 */
export function isAppleMobile(): boolean {
  if (typeof navigator === 'undefined') {
    return false;
  }
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

/** How this browser installs the portal, if it can. */
export type InstallMethod =
  /** The browser's own prompt, opened by `install()`. */
  | 'prompt'
  /** iOS: Share, then Add to Home Screen, by hand. */
  | 'share-sheet'
  /** Already installed, or a browser with no way the portal knows of. */
  | 'none';

/**
 * Whether and how the portal can be installed as an app here: the install
 * prompt Chrome offers (Android, desktop), the Share sheet on iOS, or none —
 * which includes running as the installed app already.
 */
export function useInstallApp(): {
  method: InstallMethod;
  /** Opens the browser's prompt; resolves to whether the person accepted. */
  install: () => Promise<boolean>;
} {
  const prompt = useSyncExternalStore(subscribe, getPrompt, () => undefined);
  const isStandalone = useMediaQueryMatch('(display-mode: standalone)');
  const isIosStandalone =
    typeof navigator !== 'undefined' &&
    (navigator as Navigator & { standalone?: boolean }).standalone === true;

  const install = useCallback(async () => {
    if (!prompt) {
      return false;
    }
    await prompt.prompt();
    const { outcome } = await prompt.userChoice;
    // A prompt is good for one call only.
    deferred = undefined;
    notify();
    return outcome === 'accepted';
  }, [prompt]);

  let method: InstallMethod = 'none';
  if (isStandalone || isIosStandalone) {
    method = 'none';
  } else if (prompt) {
    method = 'prompt';
  } else if (isAppleMobile()) {
    method = 'share-sheet';
  }
  return { method, install };
}

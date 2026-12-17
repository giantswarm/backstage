import { useSyncExternalStore } from 'react';

/** The docked panel's default width; a double click on its edge returns it. */
export const SIDE_PANEL_DEFAULT_WIDTH = 420;
/** The narrowest a docked panel goes: a conversation still reads at this. */
export const SIDE_PANEL_MIN_WIDTH = 320;
/**
 * The widest it goes: half the window, so the page beside it keeps the
 * other half (a wizard step its 400px column from a 1280px window up), and
 * never more than this, however wide the window.
 */
export const SIDE_PANEL_MAX_WIDTH = 960;
const SIDE_PANEL_MAX_SHARE = 0.5;

/**
 * Per browser, as the rail's width: the width that suits one screen is not
 * the one that suits another. One width for every side panel, since only one
 * shows at a time.
 */
export const SIDE_PANEL_WIDTH_STORAGE_KEY = 'agentPlatform.sidePanelWidth';

export function sidePanelMaxWidth(windowWidth: number): number {
  return Math.max(
    SIDE_PANEL_MIN_WIDTH,
    Math.min(
      SIDE_PANEL_MAX_WIDTH,
      Math.floor(windowWidth * SIDE_PANEL_MAX_SHARE),
    ),
  );
}

export function clampSidePanelWidth(
  width: number,
  windowWidth: number,
): number {
  return Math.round(
    Math.max(
      SIDE_PANEL_MIN_WIDTH,
      Math.min(width, sidePanelMaxWidth(windowWidth)),
    ),
  );
}

function readStoredWidth(): number {
  try {
    const stored = Number(
      window.localStorage.getItem(SIDE_PANEL_WIDTH_STORAGE_KEY),
    );
    if (Number.isFinite(stored) && stored >= SIDE_PANEL_MIN_WIDTH) {
      return stored;
    }
  } catch {
    // Storage blocked: the default width, unremembered.
  }
  return SIDE_PANEL_DEFAULT_WIDTH;
}

function storeWidth(width: number) {
  try {
    if (width === SIDE_PANEL_DEFAULT_WIDTH) {
      window.localStorage.removeItem(SIDE_PANEL_WIDTH_STORAGE_KEY);
    } else {
      window.localStorage.setItem(SIDE_PANEL_WIDTH_STORAGE_KEY, String(width));
    }
  } catch {
    // Storage blocked: the width holds until the page reloads.
  }
}

// The width as chosen, read from storage on first use; the window's bound is
// applied when it is shown, so a chosen width a narrow window cannot hold
// returns once the window is wide enough again.
let preferred: number | undefined;
let preview: number | undefined;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach(listener => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    window.addEventListener('resize', emit);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      window.removeEventListener('resize', emit);
    }
  };
}

function chosenWidth(): number {
  if (preferred === undefined) {
    preferred = readStoredWidth();
  }
  return preferred;
}

function shownWidth(): number {
  return clampSidePanelWidth(preview ?? chosenWidth(), window.innerWidth);
}

function previewWidth(width: number | undefined) {
  preview =
    width === undefined
      ? undefined
      : clampSidePanelWidth(width, window.innerWidth);
  emit();
}

/**
 * Sets and remembers the width, within the window's bounds, and ends a
 * preview. A width that leaves the panel as it was shown is not remembered,
<<<<<<< HEAD
 * so a press on the edge where the window or the page clamps it (End, or a
 * drag past the limit, in a narrow window or a wizard's frame) keeps a wider
 * chosen width. `wasShown` is that width, as the page showed it before the
 * press or the drag; without it, the shared width as the window clamps it.
 */
function setWidth(width: number, wasShown?: number) {
  const next = clampSidePanelWidth(width, window.innerWidth);
  preview = undefined;
  const before =
    wasShown ?? clampSidePanelWidth(chosenWidth(), window.innerWidth);
  if (next !== before) {
=======
 * so a press on the edge in a narrow window keeps a wider chosen width.
 */
function setWidth(width: number) {
  const next = clampSidePanelWidth(width, window.innerWidth);
  preview = undefined;
  if (next !== clampSidePanelWidth(chosenWidth(), window.innerWidth)) {
>>>>>>> origin/main
    preferred = next;
    storeWidth(next);
  }
  emit();
}

function resetWidth() {
  preview = undefined;
  if (chosenWidth() !== SIDE_PANEL_DEFAULT_WIDTH) {
    preferred = SIDE_PANEL_DEFAULT_WIDTH;
    storeWidth(SIDE_PANEL_DEFAULT_WIDTH);
  }
  emit();
}

export type SidePanelWidth = {
  /** The docked panel's width in px as shown, a drag's preview included. */
  width: number;
  minWidth: number;
  maxWidth: number;
  /** Shows a width without remembering it, for a drag; `undefined` ends it. */
  previewWidth: (width: number | undefined) => void;
<<<<<<< HEAD
  /**
   * Sets and remembers a width; `wasShown`, the width the page showed before,
   * where it clamps the shared one further than the window does.
   */
  setWidth: (width: number, wasShown?: number) => void;
=======
  setWidth: (width: number) => void;
>>>>>>> origin/main
  resetWidth: () => void;
};

/**
 * The docked side panel's width, for the panel, its resize handle and the
 * page that keeps room beside it. Shared by every side panel and kept per
 * browser; follows the window's size.
 */
export function useSidePanelWidth(): SidePanelWidth {
  const width = useSyncExternalStore(subscribe, shownWidth);
  const maxWidth = useSyncExternalStore(subscribe, () =>
    sidePanelMaxWidth(window.innerWidth),
  );
  return {
    width,
    minWidth: SIDE_PANEL_MIN_WIDTH,
    maxWidth,
    previewWidth,
    setWidth,
    resetWidth,
  };
}

/** For tests: forgets the width read, so the next use reads storage again. */
export function resetSidePanelWidth() {
  preferred = undefined;
  preview = undefined;
}

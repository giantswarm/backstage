import { useEffect, useRef, useSyncExternalStore } from 'react';

/**
 * The side panels that want to show, the latest last. Only the latest shows:
 * every side panel sits at the window's right edge at the same width, so two
 * would cover each other, and the page beside them would lose the room twice.
 */
let open: symbol[] = [];
const listeners = new Set<() => void>();

function setOpen(next: symbol[]) {
  open = next;
  listeners.forEach(notify => notify());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const latest = () => open[open.length - 1];

/**
 * The one slot the side panels share: whether this panel, wanting to show
 * (`wantsToShow`), is the one shown. Another panel that opens later takes the
 * slot; this one is hidden meanwhile, keeping its state and its session, and
 * shows again once that one closes. A change of `raise` (a counter of the
 * presses that open the panel) takes the slot back while it wants to show.
 */
export function useSidePanelSlot(wantsToShow: boolean, raise?: unknown) {
  const id = useRef(Symbol('side panel')).current;
  useEffect(() => {
    if (!wantsToShow) {
      return undefined;
    }
    setOpen([...open.filter(other => other !== id), id]);
    return () => setOpen(open.filter(other => other !== id));
  }, [id, wantsToShow, raise]);
  const shown = useSyncExternalStore(subscribe, latest) === id;
  return wantsToShow && shown;
}

/** Exported for tests: forget every panel. */
export function resetSidePanelSlot() {
  setOpen([]);
}

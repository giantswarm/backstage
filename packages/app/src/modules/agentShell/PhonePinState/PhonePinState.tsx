import { createContext, type ReactNode, useContext, useMemo } from 'react';
import {
  SidebarPinStateProvider,
  useSidebarPinState,
} from '@backstage/core-components';
import {
  NARROW_QUERY,
  useMediaQueryMatch,
  usePhoneLayout,
} from '@giantswarm/backstage-plugin-ui-react';

const noop = () => {};

/** SidebarPage's own `isPinned`, which its padding follows; unset outside. */
const SidebarPagePinnedContext = createContext<boolean | undefined>(undefined);

/**
 * Whether SidebarPage itself is pinned, whatever the shell passes down: its
 * padding follows its own state, so the content's offset must too.
 */
export function useSidebarPagePinned(): boolean {
  const own = useContext(SidebarPagePinnedContext);
  const { isPinned } = useSidebarPinState();
  return own ?? isPinned;
}

/**
 * Whether the shell is on a phone held sideways: the phone layout
 * (`usePhoneLayout`, a short touch screen) but wider than SidebarPage's
 * narrow bound. The shell keeps the slim rail on the left there, with the
 * phone bar's items, so the short side keeps its height for the content.
 */
export function useSidewaysPhone(): boolean {
  const isPhone = usePhoneLayout();
  const isNarrow = useMediaQueryMatch(NARROW_QUERY);
  return isPhone && !isNarrow;
}

/**
 * Holds the rail collapsed on a phone held sideways.
 *
 * core-components' `SidebarPage` answers `isMobile` by width alone, which is
 * right for the shell's bottom bar: only a narrow (portrait) phone has it.
 * Held sideways, a phone keeps the phone layout for its content but gets the
 * collapsed rail on the left — never expanded, as an expanded rail would
 * take a third of the width — so `isPinned` is false there and the toggle
 * does nothing (the rail shows none, see `AgentShellNav`).
 *
 * Mounted on classic pages too, passing SidebarPage's state through, so
 * moving between the two areas does not remount the nav or the page.
 */
export function PhonePinState({
  active,
  children,
}: {
  /** The shell's area is showing; elsewhere SidebarPage's state stands. */
  active: boolean;
  children: ReactNode;
}) {
  const pinState = useSidebarPinState();
  const sideways = useSidewaysPhone() && active;
  const value = useMemo(
    () =>
      sideways
        ? {
            ...pinState,
            isMobile: false,
            isPinned: false,
            toggleSidebarPinState: noop,
          }
        : pinState,
    [pinState, sideways],
  );
  return (
    <SidebarPagePinnedContext.Provider value={pinState.isPinned}>
      <SidebarPinStateProvider value={value}>
        {children}
      </SidebarPinStateProvider>
    </SidebarPagePinnedContext.Provider>
  );
}

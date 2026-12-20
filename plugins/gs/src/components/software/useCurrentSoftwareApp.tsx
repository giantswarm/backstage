import { createContext, type ReactNode, useContext } from 'react';
import type { SoftwareAppAddress } from './softwareAppAddress';
import type { SoftwareAppView } from './softwareAppView';

type CurrentSoftwareApp = {
  address: SoftwareAppAddress;
  view: SoftwareAppView;
};

const CurrentSoftwareAppContext = createContext<CurrentSoftwareApp | undefined>(
  undefined,
);

/** Gives an app's page the app it read. */
export function CurrentSoftwareAppProvider({
  value,
  children,
}: {
  value: CurrentSoftwareApp;
  children: ReactNode;
}) {
  return (
    <CurrentSoftwareAppContext.Provider value={value}>
      {children}
    </CurrentSoftwareAppContext.Provider>
  );
}

/** The app the page shows, once read; only inside its page. */
export function useCurrentSoftwareApp(): CurrentSoftwareApp {
  const value = useContext(CurrentSoftwareAppContext);
  if (!value) {
    throw new Error(
      'useCurrentSoftwareApp must be used inside a CurrentSoftwareAppProvider',
    );
  }
  return value;
}

import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useSignedInConfig } from '../../signedInConfig';

type HomeRouting = Record<string, { kagent?: boolean; muster?: boolean }>;

const HomeRoutingContext = createContext(false);

export function HomeInventoryRouting({
  children,
  enabled = true,
}: {
  children: ReactNode;
  enabled?: boolean;
}) {
  return (
    <HomeRoutingContext.Provider value={enabled}>
      {children}
    </HomeRoutingContext.Provider>
  );
}

export function useHomeRouting(): HomeRouting | undefined {
  const enabled = useContext(HomeRoutingContext);
  const { config } = useSignedInConfig();
  return useMemo(
    () =>
      enabled ? config?.getOptional<HomeRouting>('homeRouting') : undefined,
    [enabled, config],
  );
}

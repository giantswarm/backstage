import {
  lazy,
  Suspense,
  useEffect,
  useState,
  useSyncExternalStore,
} from 'react';
import { useApi } from '@backstage/core-plugin-api';
import { agentSessionPanelApiRef } from '@giantswarm/backstage-plugin-agent-platform-react';
import { AgentSessionPanel } from '../../apis/AgentSessionPanel';

const LazyPortalSessionPanel = lazy(() =>
  import('./PortalSessionPanel').then(m => ({
    default: m.PortalSessionPanel,
  })),
);

/**
 * What the app's root mounts for the session panel: nothing, not even the
 * panel's code, until a button that can open it subscribes to the panel's
 * availability; the panel from then on.
 */
export function SessionPanelGate() {
  const api = useApi(agentSessionPanelApiRef);
  if (!(api instanceof AgentSessionPanel)) {
    return null;
  }
  return <Gate panel={api} />;
}

function Gate({ panel }: { panel: AgentSessionPanel }) {
  const interested = useSyncExternalStore(
    panel.subscribeInterest,
    panel.hasInterest,
  );
  const [loaded, setLoaded] = useState(interested);
  useEffect(() => {
    if (interested) {
      setLoaded(true);
    }
  }, [interested]);
  if (!interested && !loaded) {
    return null;
  }
  return (
    <Suspense fallback={null}>
      <LazyPortalSessionPanel panel={panel} />
    </Suspense>
  );
}

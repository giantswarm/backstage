import {
  lazy,
  Suspense,
  useEffect,
  useState,
  useSyncExternalStore,
} from 'react';
<<<<<<< HEAD
import { useApiHolder } from '@backstage/core-plugin-api';
=======
import { useApi } from '@backstage/core-plugin-api';
>>>>>>> origin/main
import { agentSessionPanelApiRef } from '@giantswarm/backstage-plugin-agent-platform-react';
import { AgentSessionPanel } from '../../apis/AgentSessionPanel';

const LazyPortalSessionPanel = lazy(() =>
  import('./PortalSessionPanel').then(m => ({
    default: m.PortalSessionPanel,
  })),
);

/**
<<<<<<< HEAD
 * What the app's layout mounts for the session panel, once, inside the
 * shell's providers (its time zone, its scope, its tag vocabulary) and
 * outside the routes, so the panel and its session stay while the person
 * moves around: nothing, not even the panel's code, until a button that can
 * open it subscribes to the panel's availability; the panel from then on.
 * Nothing, too, where the app has no panel API.
 */
export function SessionPanelGate() {
  const api = useApiHolder().get(agentSessionPanelApiRef);
=======
 * What the app's root mounts for the session panel: nothing, not even the
 * panel's code, until a button that can open it subscribes to the panel's
 * availability; the panel from then on.
 */
export function SessionPanelGate() {
  const api = useApi(agentSessionPanelApiRef);
>>>>>>> origin/main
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

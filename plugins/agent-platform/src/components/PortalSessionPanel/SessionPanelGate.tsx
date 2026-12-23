import {
  Component,
  type ErrorInfo,
  lazy,
  type ReactNode,
  Suspense,
  useEffect,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  type ErrorApi,
  errorApiRef,
  useApiHolder,
} from '@backstage/core-plugin-api';
import { agentSessionPanelApiRef } from '@giantswarm/backstage-plugin-agent-platform-react';
import { AgentSessionPanel } from '../../apis/AgentSessionPanel';

const LazyPortalSessionPanel = lazy(() =>
  import('./PortalSessionPanel').then(m => ({
    default: m.PortalSessionPanel,
  })),
);

/**
 * Keeps a failing panel to itself, as an app-root-element's boundary did: a
 * render error, or its code failing to load (a chunk gone after a deploy),
 * is reported as a notice (`errorApiRef`) and the panel renders nothing,
 * while the page and the rail around it carry on.
 */
class PanelErrorBoundary extends Component<
  { errorApi: ErrorApi | undefined; children: ReactNode },
  { failed: boolean }
> {
  static getDerivedStateFromError() {
    return { failed: true };
  }

  state = { failed: false };

  componentDidCatch(error: Error, _info: ErrorInfo) {
    this.props.errorApi?.post(
      Object.assign(new Error(`The session panel failed: ${error.message}`), {
        name: error.name,
        cause: error,
      }),
    );
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * What the app's layout mounts for the session panel, once, inside the
 * shell's providers (its time zone, its scope, its tag vocabulary) and
 * outside the routes, so the panel and its session stay while the person
 * moves around: nothing, not even the panel's code, until a button that can
 * open it subscribes to the panel's availability; the panel from then on.
 * Nothing, too, where the app has no panel API.
 */
export function SessionPanelGate() {
  const apis = useApiHolder();
  const api = apis.get(agentSessionPanelApiRef);
  if (!(api instanceof AgentSessionPanel)) {
    return null;
  }
  return (
    <PanelErrorBoundary errorApi={apis.get(errorApiRef)}>
      <Gate panel={api} />
    </PanelErrorBoundary>
  );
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

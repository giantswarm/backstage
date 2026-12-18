import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useQueries, useQueryClient, type Query } from '@tanstack/react-query';
import {
  musterInstallationsQueryKey,
  musterServerListQueryKey,
} from '@giantswarm/backstage-plugin-muster-react';
import {
  Agent,
  Harness,
  isNotFoundError,
  type KubeObjectInterface,
  ModelConfig,
  RemoteMCPServer,
  useResources,
} from '@giantswarm/backstage-plugin-kubernetes-react';
import {
  applyInstallationScope,
  installationsSwitchedOffWithComponent,
  type InventoryFailure,
  useInstallationInventory,
  useInstallations,
  useInstallationScope,
  type InstallationScope,
} from '@giantswarm/backstage-plugin-gs-react';
import { awaitsDeployedAgent } from '../../lib/pendingAgentCreations';
import { clientLookupOf } from '../../lib/serving';
import { useAgentManagerAvailability } from '../../hooks/useAgentManager';
import {
  kagentAgentNamespacesQueryKey,
  musterAgentManagerInfoQueryKey,
  musterPublicAgentsQueryKey,
} from '../../lib/queryKeys';
import { useNamespacedFallback } from '../../hooks/useNamespacedResources';
import { publicAgentsQuery } from '../../hooks/publicAgentsQuery';
import { useMusterPluginApi } from '@giantswarm/backstage-plugin-muster-react';
import { useModelConfigs } from '../ModelConfigsProvider';
import { useOptionalServing } from '../ServingProvider';
import {
  AgentRow,
  agentManagerSessionGate,
  BASELINE_REFETCH_INTERVAL_MS,
  getAgentsRefetchInterval,
  type KagentMissing,
  ResolveModelServing,
  selectAgentsInventoryFailure,
  selectKagentMissing,
  selectUnknownPin,
  TRANSITIONAL_REFETCH_INTERVAL_MS,
  publicAgentsToJoin,
  sortAgentRows,
  toAgentRow,
  withPublicAgents,
  type PublicJoinContext,
} from './helpers';
import { useOrganizationDirectory } from '../OrganizationDirectoryProvider';
import { homeFirst } from '../../hooks/homeFirst';

export type AgentsContextValue = {
  /**
   * Agents flattened into plain rows, ordered home installation first, then by
   * installation and name.
   */
  rows: AgentRow[];
  /** The section's installation scope the rows are narrowed to. */
  scope: InstallationScope;
  /**
   * The installations in scope that run kagent and are reachable, home first:
   * the installations the composer may offer agents of.
   */
  installations: string[];
  /**
   * Initial load: no rows to show yet and the fleet is still being queried.
   * Only true until the first installation responds — a single slow or failing
   * installation must not keep the whole table in a skeleton state.
   */
  isLoading: boolean;
  /**
   * Rows are already shown, but some installations are still being queried (so
   * more rows may appear). Lets the UI show a subtle "loading more" hint instead
   * of a blocking skeleton.
   */
  isLoadingMore: boolean;
  /**
   * The installations in scope that may still add rows: not answered yet,
   * or their access or inventory still settling. One that failed, or
   * answered without kagent, is not in it. Lets a caller that only depends
   * on some installations (the session panel's agent) wait for those alone.
   */
  pendingInstallations: string[];
  /** Whether any installation is configured at all. */
  hasInstallations: boolean;
  /**
   * Installations we queried but couldn't read (unreachable, or the user lacks
   * permission to list Agents there). Surfaced instead of silently dropped so
   * an empty result is distinguishable from a partial/failed one.
   */
  unreachableInstallations: string[];
  /**
   * Installations in scope where the person may list agents in no namespace:
   * the cluster-wide list and every namespaced one were refused. Not a
   * failure to read -- no tenant binds them there -- so they are not in
   * `unreachableInstallations`.
   */
  noAccessInstallations: string[];
  /**
   * No agent is listed and every environment in scope answered without
   * kagent: none can be listed or created there, whatever else is still
   * loading. `undefined` otherwise -- including while one of them is still
   * being asked, and under "All environments" while one switched off in
   * Cluster access runs kagent. Read as is: it already holds only when there
   * are no rows.
   */
  kagentMissing: KagentMissing | undefined;
  /**
   * Under "All environments", the environments switched off in Cluster access
   * that run kagent: their agents are not read until one is switched back on.
   * Empty under a pinned scope.
   */
  kagentSwitchedOff: string[];
  /**
   * The pinned environment, when the portal knows none by that name (a stale
   * `?installation=` deep link).
   */
  unknownPin: string | undefined;
  /**
   * The environment that could not be asked whether it runs kagent and so
   * explains what is (not) listed, for the inventory gate to name with its
   * remedy (`selectAgentsInventoryFailure`).
   */
  inventoryFailure: InventoryFailure | undefined;
  /**
   * Reads the agents again on every installation in scope, with what muster
   * says about their namespaces; resolves once those reads have answered.
   * The way forward from `unreachableInstallations`.
   */
  retry: () => Promise<void>;
};

const AgentsContext = createContext<AgentsContextValue | undefined>(undefined);

/**
 * Lists kagent `Agent`s across every installation in the section's
 * scope that runs kagent (all namespaces, or the agent namespaces one by one
 * where the person may not list them cluster-wide) and exposes them as plain
 * rows. Model
 * references are resolved against the ModelConfigs queried by
 * {@link ModelConfigsProvider}, so this must be mounted inside one. Each row's
 * toolset is read off the agent's carrier `RemoteMCPServer`, listed alongside.
 *
 * The public agents of every organization join them, from agent-manager's
 * `list_agents` with `public: true` as the organization directory reads it:
 * each names its organization and carries the Public badge, once, however
 * many reads hold it (`withPublicAgents`). Its summaries make rows only where
 * the installation's own read cannot speak for the agent
 * (`publicAgentsToJoin`): the read has not answered, did not answer in the
 * agent's namespace, or holds no Agent of a release agent-manager says has
 * rendered none; and never from a listing older than the read's loss of the
 * agent, so an agent deleted while the list is mounted does not come back.
 */
/**
 * The Agents list's interval: {@link getAgentsRefetchInterval}, tightened to
 * the transitional tier while the installation's list does not show an agent
 * deployed from this tab yet.
 */
function agentsRefetchInterval(query: Query<KubeObjectInterface[]>): number {
  return awaitsDeployedAgent(query)
    ? TRANSITIONAL_REFETCH_INTERVAL_MS
    : getAgentsRefetchInterval(query);
}

export function AgentsDataProvider({ children }: { children: ReactNode }) {
  const { installations } = useInstallations();
  const {
    directory: organizations,
    platformNamespaceOf,
    isLoadingOf,
    publicOwnerOf,
    publicAgentsOf,
  } = useOrganizationDirectory();
  const allInstallations = installations.map(installation => installation.name);

  // Only query installations whose inventory has the `api.kagent.dev` API group and
  // whose access is healthy, home first (gs `useInstallationInventory`, one
  // `GET /apis` per installation shared by every tab), narrowed to the
  // section's scope: every one of them under "All installations", the pinned
  // one alone otherwise. The fleet-wide list then never fans out to a cluster
  // without kagent (it used to 404 there, two requests per installation per
  // tab) or to an unreachable one (each hangs for the full proxy timeout and
  // retries, dominating the tail). `isProbing` covers the inventory's own
  // probes and the access probes still settling. Same rationale as
  // ModelConfigsProvider.
  const inventory = useInstallationInventory();
  const { scope, home } = useInstallationScope();
  const scopedInstallations = applyInstallationScope(
    inventory.installationsWith('kagent'),
    scope,
  );
  const isProbing = inventory.isLoading || inventory.isProbing;
  // What the inventory says about the scope beyond the installations to
  // query, read by every page that explains an empty agents list. Each
  // derived fresh each render, so the value memo is keyed on their contents.
  const kagentMissing = selectKagentMissing(inventory.entries, scope);
  const kagentMissingKey = kagentMissing
    ? `${kagentMissing.installations.join(',')}|${kagentMissing.canChooseAnother}`
    : '';
  const kagentSwitchedOff = installationsSwitchedOffWithComponent(
    inventory.entries,
    scope,
    'kagent',
  );
  const kagentSwitchedOffKey = kagentSwitchedOff.join(',');
  const unknownPin = selectUnknownPin(inventory, scope);
  // The inputs of `selectAgentsInventoryFailure` beyond the rows: which
  // entries failed and why, and which one is the home.
  const inventoryFailuresKey = `${inventory.home ?? ''}|${inventory.entries
    .filter(entry => entry.probe === 'failed')
    .map(
      entry =>
        `${entry.installation}:${entry.muted}:${entry.error?.name ?? ''}:${
          entry.error?.message ?? ''
        }`,
    )
    .join(',')}`;

  // The installations still settling, by name (`pendingInstallations`): an
  // entry whose inventory or access can still answer and that may run
  // kagent. Muted ones, and those unreachable or signed out, cannot.
  const settlingKey = isProbing
    ? applyInstallationScope(
        inventory.entries
          .filter(
            entry =>
              !entry.muted &&
              (entry.accessState === 'healthy' ||
                entry.accessState === 'connecting' ||
                entry.accessState === 'unknown') &&
              (entry.probe === 'pending' ||
                (entry.probe === 'answered' &&
                  entry.components.kagent &&
                  entry.accessState !== 'healthy')),
          )
          .map(entry => entry.installation),
        scope,
      ).join(',')
    : '';

  // allInstallations/scopedInstallations are derived fresh each render; key
  // memos/effects on their contents rather than their (unstable) identity.
  const allInstallationsKey = allInstallations.join(',');
  const scopedInstallationsKey = scopedInstallations.join(',');

  // Sticky, per-installation caches. The set of installations `useResources`
  // queries churns during a session: it grows as the inventory answers for one
  // installation after another and shrinks when one loses access.
  // `resources`/`errors` only ever reflect the
  // *current* set, so an installation dropping out of that set would otherwise
  // make its agents vanish from the table. We instead remember the last-known
  // result per installation and only ever replace an installation's entry when
  // it responds again — so a healthy installation's agents stay put even after
  // it leaves the queried set (or a background refetch transiently fails).
  const [agentsByInstallation, setAgentsByInstallation] = useState<
    Record<string, Agent[]>
  >({});
  const [erroredInstallations, setErroredInstallations] = useState<string[]>(
    [],
  );
  // Same stickiness for the carriers, for the same reason: a row's toolset must
  // not flip to "unresolved" because one background refetch of the servers
  // missed while the agents' own read succeeded.
  const [carriersByInstallation, setCarriersByInstallation] = useState<
    Record<string, RemoteMCPServer[]>
  >({});
  const [harnessesByInstallation, setHarnessesByInstallation] = useState<
    Record<string, Harness[]>
  >({});
  // What each answered read can speak for, beside its agents: the
  // namespaces a namespace-by-namespace read answered in (an installation
  // read cluster-wide has no entry: every namespace), and the agents a read
  // held and then lost while the list is mounted, each with when the public
  // listing it was lost under answered (`PublicJoinContext.lost`).
  const [readNamespacesByInstallation, setReadNamespacesByInstallation] =
    useState<Record<string, string[]>>({});
  const [lostAgents, setLostAgents] = useState<Record<string, number>>({});

  // The public listing of each installation in scope, as the organization
  // directory reads it: when it answered tells a summary older than the
  // read's loss of an agent from a newer one. Read again at the Agent
  // read's baseline wherever it names public agents, since nothing else
  // refreshes the rows its summaries make (a first install that fails, an
  // agent deleted elsewhere); never asked where it names none.
  const musterApi = useMusterPluginApi();
  const queryClient = useQueryClient();
  const publicListings = useQueries({
    queries: scopedInstallations.map(installation => ({
      ...publicAgentsQuery(musterApi, installation),
      enabled: Boolean(musterApi) && publicAgentsOf(installation).length > 0,
      refetchInterval: BASELINE_REFETCH_INTERVAL_MS,
    })),
  });
  const listedAt: Record<string, number> = Object.fromEntries(
    scopedInstallations.map((installation, index) => [
      installation,
      publicListings[index]?.dataUpdatedAt ?? 0,
    ]),
  );
  const listedAtKey = JSON.stringify(listedAt);

  const { homeSettled, queried: queriedInstallations } = homeFirst(
    scopedInstallations,
    home,
    home !== undefined &&
      (home in agentsByInstallation || erroredInstallations.includes(home)),
  );

  // Single Agent version (v1alpha3), so skip API version discovery — it
  // adds round-trips per cluster for no benefit here. `clustersData` is the raw
  // per-cluster list result (present, and possibly empty, only for clusters that
  // responded successfully); `resources` are those hydrated into Agent instances.
  // The refetch interval is two-tier and evaluated per installation — see
  // `getAgentsRefetchInterval`. It keeps agent readiness fresh without polling
  // the whole fleet fast: only installations with an agent that is still
  // converging, or one just deployed from this portal that the list does not
  // show yet (`awaitsDeployedAgent`), get the short interval.
  //
  // A person whose kagent reads come from a namespaced RoleBinding may not list
  // Agents, Harnesses or RemoteMCPServers cluster-wide: each read lists those
  // installations again, namespace by namespace, with the same options
  // (`useNamespacedFallback`), so they answer with what the person may read
  // instead of "couldn't read".
  const agentsOptions = {
    enableDiscovery: false,
    refetchInterval: agentsRefetchInterval,
  };
  const { resources, clustersData, isLoading, errors, refusedInstallations } =
    useNamespacedFallback(
      useResources(queriedInstallations, Agent, {}, agentsOptions),
      Agent,
      agentsOptions,
    );
  const refusedKey = (refusedInstallations ?? []).join(',');

  const baselineOptions = {
    enableDiscovery: false,
    refetchInterval: BASELINE_REFETCH_INTERVAL_MS,
  };

  // The Harnesses the agents name, for what the list calls each one. A failed
  // read leaves the rows with the Harness name alone.
  const harnesses = useNamespacedFallback(
    useResources(queriedInstallations, Harness, {}, baselineOptions),
    Harness,
    baselineOptions,
  );

  // The toolset carriers: on API v2 an agent's `X-Muster-Toolset` header lives
  // on the `RemoteMCPServer` its gateway binding names, not on the template, so
  // the rows need the same installations' servers to say what each agent may
  // reach. Read at the baseline cadence only — a toolset changes with a release,
  // not while an agent converges. A failure here is not "the installation could
  // not be read": the agents are the rows; a missing server list just leaves
  // each row's toolset unresolved.
  const carriers = useNamespacedFallback(
    useResources(queriedInstallations, RemoteMCPServer, {}, baselineOptions),
    RemoteMCPServer,
    baselineOptions,
  );

  // Model labels resolve progressively as ModelConfigs arrive; we deliberately
  // don't block the agent rows on the ModelConfig query settling.
  const { modelConfigsFor } = useModelConfigs();

  // Likewise the serving state of the model behind each agent — when a
  // ServingProvider is mounted above (the Agents and Sessions tabs mount one);
  // without it the rows simply carry none.
  const serving = useOptionalServing();
  const resolveServing = useMemo<ResolveModelServing | undefined>(
    () =>
      serving
        ? (modelConfig: ModelConfig) =>
            serving.servingStateFor(
              modelConfig.cluster,
              clientLookupOf(modelConfig),
            )
        : undefined,
    [serving],
  );

  // Stable signature of this render's per-cluster outcome, so the reconciling
  // effect runs only when the actual results change (clustersData/errors are
  // fresh arrays every render).
  const readSignature = useMemo(() => {
    const ok = clustersData.map(
      ({ cluster, data, namespaces }) =>
        // Include resourceVersion so an in-place edit to an existing Agent
        // (same name, changed model/description/skills/annotation) changes the
        // signature and the reconcile effect refreshes its cached instance.
        // And the namespaces it answered in, so a namespace that answers or
        // refuses since changes what the read speaks for.
        `ok:${cluster}:${namespaces?.join('+') ?? '*'}:${data
          .map(
            item =>
              `${item.metadata?.name ?? ''}@${
                item.metadata?.resourceVersion ?? ''
              }`,
          )
          .join(',')}`,
    );
    // Include the error discriminator: the reconcile effect classifies by error
    // name (a 404 is an empty read, anything else is a failure), so a same-cluster
    // error→error transition that flips the name (404 ⇄ 403) must change the
    // signature, or the effect wouldn't re-run and would keep the stale verdict.
    const failed = errors.map(
      e =>
        `err:${e.cluster}:${
          e.type === 'incompatibility' ? 'incompat' : e.error.name
        }`,
    );
    return [...ok, ...failed].sort().join('|');
  }, [clustersData, errors]);

  useEffect(() => {
    // A 404 means the api.kagent.dev API group isn't installed on that cluster —
    // kagent was uninstalled since the (hour-long) inventory answered. Treat it
    // as a successful empty read (zero agents), not a "couldn't read" failure:
    // the cluster is reachable and we can list it, there just are no Agents.
    // Genuine failures (403 forbidden, unreachable) still count as errors.
    const notInstalled = new Set(
      errors.filter(isNotFoundError).map(e => e.cluster),
    );

    // Clusters that responded successfully this render (empty result included),
    // plus the kagent-not-installed 404s treated as empty.
    const succeeded = new Set([
      ...clustersData.map(c => c.cluster),
      ...notInstalled,
    ]);
    const nextAgents: Record<string, Agent[]> = {};
    for (const cluster of succeeded) {
      nextAgents[cluster] = [];
    }
    for (const agent of resources) {
      nextAgents[agent.cluster]?.push(agent);
    }
    setAgentsByInstallation(prev => ({ ...prev, ...nextAgents }));
    const answeredIn = new Map(
      clustersData.map(({ cluster, namespaces }) => [cluster, namespaces]),
    );
    setReadNamespacesByInstallation(prev => {
      const next = { ...prev };
      for (const cluster of succeeded) {
        const namespaces = answeredIn.get(cluster);
        if (namespaces) {
          next[cluster] = namespaces;
        } else {
          delete next[cluster];
        }
      }
      return next;
    });
    // The agents an installation's previous answer held and this one does
    // not: deleted, or moved out of reach. Each is noted with the listing it
    // was lost under, which is read again at once.
    const idOf = (agent: Agent) =>
      `${agent.cluster}/${agent.getNamespace() ?? ''}/${agent.getName()}`;
    const lost: Record<string, number> = {};
    const lostOn = new Set<string>();
    for (const cluster of succeeded) {
      const now = new Set(nextAgents[cluster].map(idOf));
      for (const agent of agentsByInstallation[cluster] ?? []) {
        if (!now.has(idOf(agent))) {
          lost[idOf(agent)] = listedAt[cluster] ?? 0;
          lostOn.add(cluster);
        }
      }
    }
    if (lostOn.size > 0) {
      setLostAgents(prev => ({ ...prev, ...lost }));
      for (const cluster of lostOn) {
        queryClient.invalidateQueries({
          queryKey: musterPublicAgentsQueryKey(cluster),
        });
      }
    }

    const failedNow = errors
      .map(e => e.cluster)
      .filter(cluster => !succeeded.has(cluster));
    setErroredInstallations(prev => {
      const next = new Set(prev);
      // A successful read clears any prior "couldn't read" for that cluster;
      // a fresh failure (with no success this render) marks it.
      for (const cluster of succeeded) {
        next.delete(cluster);
      }
      for (const cluster of failedNow) {
        next.add(cluster);
      }
      return Array.from(next).sort();
    });
    // Keyed on the stable signature; clustersData/resources/errors are the
    // fresh-every-render inputs the signature already summarises.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readSignature]);

  // The carriers' signature, same construction as `readSignature`: names and
  // resourceVersions of every server an installation answered with.
  const carriersSignature = useMemo(
    () =>
      carriers.clustersData
        .map(
          ({ cluster, data }) =>
            `${cluster}:${data
              .map(
                item =>
                  `${item.metadata?.namespace ?? ''}/${
                    item.metadata?.name ?? ''
                  }@${item.metadata?.resourceVersion ?? ''}`,
              )
              .join(',')}`,
        )
        .sort()
        .join('|'),
    [carriers.clustersData],
  );

  useEffect(() => {
    const next: Record<string, RemoteMCPServer[]> = {};
    for (const { cluster } of carriers.clustersData) {
      next[cluster] = [];
    }
    for (const server of carriers.resources) {
      next[server.cluster]?.push(server);
    }
    setCarriersByInstallation(prev => ({ ...prev, ...next }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [carriersSignature]);

  const harnessesSignature = useMemo(
    () =>
      harnesses.clustersData
        .map(
          ({ cluster, data }) =>
            `${cluster}:${data
              .map(
                item =>
                  `${item.metadata?.namespace ?? ''}/${
                    item.metadata?.name ?? ''
                  }@${item.metadata?.resourceVersion ?? ''}`,
              )
              .join(',')}`,
        )
        .sort()
        .join('|'),
    [harnesses.clustersData],
  );

  useEffect(() => {
    const next: Record<string, Harness[]> = {};
    for (const { cluster } of harnesses.clustersData) {
      next[cluster] = [];
    }
    for (const harness of harnesses.resources) {
      next[harness.cluster]?.push(harness);
    }
    setHarnessesByInstallation(prev => ({ ...prev, ...next }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [harnessesSignature]);

  // Prune cached entries for installations that have durably left the scoped
  // set (session-expired, degraded, removed from config, or outside a pinned
  // scope). They are no longer queried, so they'd never produce a
  // success/error to refresh or clear them — leaving stale agents shown as if
  // live. A *transient* refetch failure keeps the installation in the set, so
  // its rows are retained; only a durable drop-out is pruned here.
  useEffect(() => {
    const scoped = new Set(scopedInstallations);
    setAgentsByInstallation(prev => {
      const kept = Object.fromEntries(
        Object.entries(prev).filter(([cluster]) => scoped.has(cluster)),
      );
      return Object.keys(kept).length === Object.keys(prev).length
        ? prev
        : kept;
    });
    setErroredInstallations(prev => {
      const kept = prev.filter(cluster => scoped.has(cluster));
      return kept.length === prev.length ? prev : kept;
    });
    setCarriersByInstallation(prev => {
      const kept = Object.fromEntries(
        Object.entries(prev).filter(([cluster]) => scoped.has(cluster)),
      );
      return Object.keys(kept).length === Object.keys(prev).length
        ? prev
        : kept;
    });
    setHarnessesByInstallation(prev => {
      const kept = Object.fromEntries(
        Object.entries(prev).filter(([cluster]) => scoped.has(cluster)),
      );
      return Object.keys(kept).length === Object.keys(prev).length
        ? prev
        : kept;
    });
    setReadNamespacesByInstallation(prev => {
      const kept = Object.fromEntries(
        Object.entries(prev).filter(([cluster]) => scoped.has(cluster)),
      );
      return Object.keys(kept).length === Object.keys(prev).length
        ? prev
        : kept;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopedInstallationsKey]);

  // What an installation's read says about its public listing's summaries.
  const joinContextOf = (cluster: string): PublicJoinContext => ({
    ...(cluster in agentsByInstallation
      ? { read: { namespaces: readNamespacesByInstallation[cluster] } }
      : {}),
    listedAt: listedAt[cluster] ?? 0,
    lost: lostAgents,
  });

  // The installations in scope with public agents whose summaries make rows
  // (`publicAgentsToJoin`): until the installation's read answers, every
  // one agent-manager lists; once it has, the ones the read cannot speak
  // for. Their rows need the installation's session gate too.
  const publicInstallations = scopedInstallations.filter(
    cluster =>
      publicAgentsToJoin(
        cluster,
        publicAgentsOf(cluster),
        joinContextOf(cluster),
      ).length > 0,
  );
  const publicInstallationsKey = publicInstallations.join(',');

  // Sessions start through agent-manager as the person, so an agent on an
  // installation where that cannot happen carries the reason, and every
  // session picker leaves it out (`isStartableAgent`). Asked only of the
  // installations that have agents: no other row needs the answer.
  const agentManager = useAgentManagerAvailability([
    ...new Set([
      ...Object.keys(agentsByInstallation).filter(
        cluster => agentsByInstallation[cluster].length > 0,
      ),
      ...publicInstallations,
    ]),
  ]);

  // Everything an installation's agent read is made of: its Agent lists,
  // cluster-wide and per namespace (one key prefix), and muster's and the
  // controller's answers on which namespaces to read. Active queries refetch;
  // a failed one with `retry: false` included.
  const retry = useCallback(async () => {
    const { group, plural } = Agent;
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: musterInstallationsQueryKey(),
      }),
      ...scopedInstallations.flatMap(installation => [
        queryClient.invalidateQueries({
          predicate: ({ queryKey }) =>
            queryKey[0] === 'cluster' &&
            queryKey[1] === installation &&
            queryKey[2] === 'list' &&
            queryKey[3] === group &&
            queryKey[5] === plural,
        }),
        queryClient.invalidateQueries({
          queryKey: musterServerListQueryKey(installation),
        }),
        queryClient.invalidateQueries({
          queryKey: musterAgentManagerInfoQueryKey(installation),
        }),
        queryClient.invalidateQueries({
          queryKey: kagentAgentNamespacesQueryKey(installation),
        }),
        queryClient.invalidateQueries({
          queryKey: musterPublicAgentsQueryKey(installation),
        }),
      ]),
    ]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryClient, scopedInstallationsKey]);

  const value = useMemo<AgentsContextValue>(() => {
    const clusters = [
      ...new Set([
        ...Object.keys(agentsByInstallation),
        ...(publicInstallationsKey ? publicInstallationsKey.split(',') : []),
      ]),
    ];
    const rows = sortAgentRows(
      clusters.flatMap(cluster => {
        const sessionGate = agentManagerSessionGate(agentManager, cluster);
        const read = (agentsByInstallation[cluster] ?? []).map(agent =>
          toAgentRow(
            agent,
            modelConfigsFor(cluster),
            resolveServing,
            // Undefined until the installation's servers have answered once, so
            // a row is "unresolved" rather than wrongly "implicit full" until then.
            carriersByInstallation[cluster],
            harnessesByInstallation[cluster],
            organizations,
            platformNamespaceOf(cluster),
            isLoadingOf(cluster),
          ),
        );
        return withPublicAgents(
          read,
          cluster,
          publicAgentsToJoin(
            cluster,
            publicAgentsOf(cluster),
            joinContextOf(cluster),
          ),
          namespace => publicOwnerOf(cluster, namespace),
        ).map(row => ({ ...row, ...sessionGate }));
      }),
      home,
    );
    const hasRows = new Set(rows.map(row => row.installation));

    // Surface only the genuinely actionable case: a currently-healthy cluster we
    // have *nothing* for. Intersecting with the scoped (healthy) set means a
    // cluster that degrades mid-session drops out of the card immediately — the
    // sidebar Cluster-access widget owns that state, so we'd otherwise duplicate
    // it. And if we're still showing an installation's last-known agents, don't
    // also claim we couldn't read it.
    const scopedSet = new Set(scopedInstallations);
    const refused = new Set(refusedKey ? refusedKey.split(',') : []);
    const unlisted = erroredInstallations.filter(
      cluster =>
        scopedSet.has(cluster) && !agentsByInstallation[cluster]?.length,
    );
    const unreachableInstallations = unlisted.filter(
      cluster => !refused.has(cluster),
    );
    // Public agents of the installation are agents the person may use there.
    const noAccessInstallations = unlisted.filter(
      cluster => refused.has(cluster) && !hasRows.has(cluster),
    );

    // The fleet-wide query reports "loading" until every installation settles,
    // so gate the blocking state on having no rows yet — otherwise one slow or
    // failing installation would hide agents already loaded from healthy ones.
    // Also gate on hasInstallations, so an instance with none configured shows
    // the "no installations configured" empty state instead of a spinner.
    const hasInstallations = allInstallations.length > 0;
    const isBusy = hasInstallations && (isProbing || isLoading || !homeSettled);
    const isRowsLoading = isBusy && rows.length === 0;

    // "More rows may still arrive", from two independent sources.
    //
    // `pendingInstallations` covers an installation we already know is healthy
    // but which has not reported its first result yet -- including those not
    // asked yet because the home has not answered. Once it has an entry — even
    // an empty one — it can only ever *replace* its rows, never contribute the
    // first ones, so it is settled and a background refetch of it is not
    // "loading more".
    //
    // `isProbing` covers the other half, and is why it cannot be dropped: an
    // installation still `connecting`, or healthy but without an inventory answer
    // yet, is not in `scopedInstallations` at all, so it cannot appear in
    // `pendingInstallations` — yet it may turn out to run kagent and contribute
    // rows seconds later. Without it the bar switches off during exactly the
    // cold-load fan-in it exists for. It does not churn: the cluster-access
    // connector only seeds `connecting` for installations it is not already
    // tracking, and an inventory answer is cached for an hour.
    const pendingInstallations = scopedInstallations.filter(
      cluster =>
        !(cluster in agentsByInstallation) &&
        !erroredInstallations.includes(cluster),
    );
    // By name, those `isProbing` stands for: in scope, access or inventory
    // still settling, possibly running kagent.
    const settling = settlingKey
      ? settlingKey
          .split(',')
          .filter(
            cluster =>
              !(cluster in agentsByInstallation) &&
              !erroredInstallations.includes(cluster),
          )
      : [];

    return {
      rows,
      scope,
      installations: scopedInstallations,
      isLoading: isRowsLoading,
      isLoadingMore:
        rows.length > 0 && (pendingInstallations.length > 0 || isProbing),
      pendingInstallations: [
        ...new Set([...pendingInstallations, ...settling]),
      ],
      hasInstallations,
      unreachableInstallations,
      noAccessInstallations,
      kagentMissing: rows.length === 0 ? kagentMissing : undefined,
      kagentSwitchedOff,
      unknownPin,
      inventoryFailure: selectAgentsInventoryFailure(inventory, scope, {
        unknownPin,
        // Nothing listed, nothing loading, and nowhere to read agents from.
        listsNothing:
          !isRowsLoading &&
          rows.length === 0 &&
          scopedInstallations.length === 0,
      }),
      retry,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    agentsByInstallation,
    agentManager,
    carriersByInstallation,
    harnessesByInstallation,
    erroredInstallations,
    refusedKey,
    isLoading,
    isProbing,
    homeSettled,
    home,
    scope,
    modelConfigsFor,
    resolveServing,
    allInstallationsKey,
    scopedInstallationsKey,
    kagentMissingKey,
    kagentSwitchedOffKey,
    unknownPin,
    inventoryFailuresKey,
    settlingKey,
    retry,
    organizations,
    platformNamespaceOf,
    isLoadingOf,
    publicOwnerOf,
    publicAgentsOf,
    publicInstallationsKey,
    readNamespacesByInstallation,
    lostAgents,
    listedAtKey,
  ]);

  return (
    <AgentsContext.Provider value={value}>{children}</AgentsContext.Provider>
  );
}

export function useAgents(): AgentsContextValue {
  const ctx = useContext(AgentsContext);
  if (!ctx) {
    throw new Error('useAgents must be used within an AgentsDataProvider');
  }
  return ctx;
}

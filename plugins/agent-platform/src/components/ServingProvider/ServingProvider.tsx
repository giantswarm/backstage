import { createContext, useContext, useMemo, type ReactNode } from 'react';
import {
  applyInstallationScope,
  useInstallationInventory,
  useInstallations,
  useInstallationScope,
  type InstallationScope,
} from '@giantswarm/backstage-plugin-gs-react';
import { useReachableInstallations } from '../../hooks/useReachableInstallations';
import {
  findServedModel,
  mergeServingSnapshots,
  NO_SERVING_CAPABILITIES,
  resolveClientServing,
  type ClientServingState,
  type ServedModel,
  type ServedModelLookup,
  type ServingBackend,
  type ServingCapabilities,
  type ServingLoading,
  type ServingSourceSnapshot,
} from '../../lib/serving';
import {
  useKServeServingSource,
  type KServeInstallations,
} from './useKServeServingSource';
import { useModelManagerServingSource } from './useModelManagerServingSource';

export type ServingContextValue = ServingSourceSnapshot & {
  /** The section's installation scope the reads are narrowed to. */
  scope: InstallationScope;
  /**
   * Every reachable installation in scope, with or without a serving layer —
   * what a control that adds one (Add GPU node pool) is offered for.
   */
  reachableInstallations: string[];
  /**
   * The served model a client on `installation` points at — how a kagent
   * ModelConfig is linked to the LLMInferenceService, Ollama model or other
   * backend fronting it (see `findServedModel` for the rules, applied with
   * the installation's declared multi-model hosts). `undefined` for provider
   * defaults, external endpoints, and a client of a multi-model host that
   * names no model listed there.
   */
  servedModelFor: (
    installation: string,
    lookup: ServedModelLookup,
  ) => ServedModel | undefined;
  /** {@link servedModelFor} by endpoint alone. */
  servedModelForEndpoint: (
    installation: string,
    endpoint: string | undefined,
  ) => ServedModel | undefined;
  /**
   * The serving layer's view of a client on `installation`
   * (`resolveClientServing`): the served model it fronts with that model's
   * readiness, or `notServing` for a model the layer knows nothing answers
   * for — an Ollama model deleted while its ModelConfig remained, a KServe
   * LLMInferenceService stopped. `undefined` for provider defaults and external
   * endpoints; and, for the "gone" verdict alone, while any source is still
   * loading, since a model merely not listed *yet* must not read as gone.
   */
  servingStateFor: (
    installation: string,
    lookup: ServedModelLookup,
  ) => ClientServingState | undefined;
  /**
   * The capability flags a row's controls follow: the named backend's on the
   * installation (an installation may run several behind one model-manager),
   * else the installation's — the OR over its sources; every flag false where
   * no source reports any.
   */
  capabilitiesFor: (
    installation: string,
    backend?: ServingBackend,
  ) => ServingCapabilities;
  /**
   * How the named backend on the installation loads models (else the
   * installation's default backend's), where it says; `undefined` where it
   * does not.
   */
  loadingFor: (
    installation: string,
    backend?: ServingBackend,
  ) => ServingLoading | undefined;
};

const ServingContext = createContext<ServingContextValue | undefined>(
  undefined,
);

/**
 * What is being served across the reachable installations, from every serving
 * source the portal knows, merged into one backend-agnostic view.
 *
 * Sources are hooks called here in a fixed order and merged with
 * {@link mergeServingSnapshots}; each applies to its own installations (the
 * KServe source: those whose installation inventory has the `serving.kserve.io`
 * API group; the model-manager source: those the backend proxies a
 * model-manager for), so an installation without any backend contributes
 * nothing and the Serving section stays hidden there. The table, capacity
 * panel and ModelConfig linking below read only the merge.
 *
 * Order matters only where both sources claim one installation (a lab with
 * KServe CRDs *and* a model-manager): the later, model-manager source then
 * decides the installation's backend label, while the served models of both
 * are listed side by side and their capabilities are OR-ed.
 */
export function ServingProvider({ children }: { children: ReactNode }) {
  const { installations } = useInstallations();
  const allInstallations = installations.map(installation => installation.name);

  // The KServe source reads CRs, so it follows the installation inventory: only
  // installations whose API groups include `serving.kserve.io` and whose access
  // is healthy, home first, narrowed to the section's installation scope. The
  // inventory is one `GET /apis` per installation, shared with the Agents,
  // Sessions and Models providers, so KServe costs no discovery request of its
  // own any more.
  const inventory = useInstallationInventory();
  const { scope } = useInstallationScope();
  const kserveInstallations = applyInstallationScope(
    inventory.installationsWith('kserve'),
    scope,
  );
  const kserveKey = kserveInstallations.join(',');
  // An installation whose inventory probe failed could not be asked whether it
  // runs KServe; the source lists it as unreadable, as the old per-installation
  // probe did.
  const failedProbes = inventory.entries.filter(
    entry =>
      entry.probe === 'failed' &&
      entry.accessState === 'healthy' &&
      entry.error &&
      applyInstallationScope([entry.installation], scope).length > 0,
  );
  const failedProbesKey = failedProbes
    .map(entry => entry.installation)
    .join(',');
  const kserveProbing = inventory.isLoading || inventory.isProbing;
  const kserveTargets = useMemo<KServeInstallations>(
    () => ({
      installations: kserveInstallations,
      isProbing: kserveProbing,
      errors: failedProbes.map(entry => ({
        installation: entry.installation,
        error: entry.error as Error,
      })),
    }),
    // Both arrays are derived fresh each render; key on their contents.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [kserveKey, failedProbesKey, kserveProbing],
  );

  // model-manager registers no API group: whether an installation has one is
  // its muster's answer, asked only where the inventory has muster
  // (`useModelManagerInstallations`), over every reachable installation in
  // scope (home first).
  const { installations: allReachableInstallations } =
    useReachableInstallations(allInstallations);
  const reachableInstallations = applyInstallationScope(
    allReachableInstallations,
    scope,
  );

  const kserve = useKServeServingSource(kserveTargets);
  const modelManager = useModelManagerServingSource(reachableInstallations);

  const value = useMemo<ServingContextValue>(() => {
    const snapshot = mergeServingSnapshots([kserve, modelManager]);
    const candidatesOn = (installation: string) =>
      snapshot.servedModels.filter(
        model => model.installation === installation,
      );
    const servedModelFor: ServingContextValue['servedModelFor'] = (
      installation,
      lookup,
    ) =>
      findServedModel(lookup, candidatesOn(installation), {
        sharedHosts: snapshot.sharedHosts?.[installation] ?? [],
      });
    const servingStateFor: ServingContextValue['servingStateFor'] = (
      installation,
      lookup,
    ) => {
      const candidates = candidatesOn(installation);
      // Every backend that has a say on the installation: what each source
      // reported (the merge keeps them all) and whatever the rows carry.
      const backends = Array.from(
        new Set(
          [
            ...(snapshot.sourceBackends?.[installation] ?? []),
            snapshot.backends[installation],
            ...candidates.map(model => model.backend),
          ].filter((backend): backend is ServingBackend => Boolean(backend)),
        ),
      );
      const state = resolveClientServing(lookup, {
        installation,
        candidates,
        backends,
        sharedHosts: snapshot.sharedHosts?.[installation] ?? [],
        gatewayHosts: snapshot.gatewayHosts?.[installation] ?? [],
      });
      if (state && !state.model && snapshot.isLoading) {
        return undefined;
      }
      return state;
    };
    return {
      ...snapshot,
      scope,
      reachableInstallations,
      servedModelFor,
      servedModelForEndpoint: (installation, endpoint) =>
        servedModelFor(installation, { endpoint }),
      servingStateFor,
      capabilitiesFor: (installation, backend) =>
        (backend
          ? snapshot.backendCapabilities?.[installation]?.[backend]
          : undefined) ??
        snapshot.capabilities?.[installation] ??
        NO_SERVING_CAPABILITIES,
      loadingFor: (installation, backend) =>
        (backend
          ? snapshot.backendLoading?.[installation]?.[backend]
          : undefined) ?? snapshot.loading?.[installation],
    };
  }, [kserve, modelManager, reachableInstallations, scope]);

  return (
    <ServingContext.Provider value={value}>{children}</ServingContext.Provider>
  );
}

/**
 * Whether a reachable installation has a serving layer this portal can see, or
 * one that could not be asked. A model-manager that answers counts, backends or
 * not: it ships with none, and the Serving view is where one is registered.
 */
export function hasServingLayer(
  serving: Pick<
    ServingContextValue,
    'installations' | 'unreachableInstallations'
  >,
): boolean {
  return (
    serving.installations.length > 0 ||
    serving.unreachableInstallations.length > 0
  );
}

export function useServing(): ServingContextValue {
  const ctx = useContext(ServingContext);
  if (!ctx) {
    throw new Error('useServing must be used within a ServingProvider');
  }
  return ctx;
}

/**
 * The serving context when a `ServingProvider` is mounted above, else
 * `undefined` — for consumers that only *enrich* with it (the agent rows'
 * model state) and must keep working where nobody mounted one.
 */
export function useOptionalServing(): ServingContextValue | undefined {
  return useContext(ServingContext);
}

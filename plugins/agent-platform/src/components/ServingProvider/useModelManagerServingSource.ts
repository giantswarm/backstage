import { useMemo } from 'react';
import { useApi } from '@backstage/core-plugin-api';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import {
  isAwaitingData,
  type PollingQuery,
} from '@giantswarm/backstage-plugin-ui-react';
import {
  musterPollingOptions,
  musterSignInRequiredOf,
} from '@giantswarm/backstage-plugin-muster-react';
import { modelManagerApiRef } from '../../apis';
import { useModelManagerInstallations } from '../../hooks/useModelManagerInstallations';
import type {
  ModelManagerBackend,
  ModelManagerModel,
  ModelManagerNode,
} from '../../lib/modelManager';
import {
  isModelLoadInProgress,
  modelsRefetchInterval,
} from '../../lib/modelLifecycle';
import {
  sharedHostsOf,
  toGpuNodeFromManager,
  toServedModelFromManager,
  toServingBackend,
  toServingCapabilities,
  toServingLoading,
} from '../../lib/modelManagerServing';
import {
  modelManagerBackendsQueryKey,
  modelManagerModelsQueryKey,
  modelManagerNodesQueryKey,
} from '../../lib/queryKeys';
import {
  NO_SERVING_CAPABILITIES,
  type GpuCapacityUnavailableReason,
  type ServingBackend,
  type ServingCapabilities,
  type ServingLoading,
  type ServingSourceSnapshot,
} from '../../lib/serving';

/**
 * The backend descriptors change when model-manager is reconfigured, and
 * their `healthy` flags when a host backend goes away — so re-read them now
 * and then, but not on every render.
 */
export const BACKEND_REFETCH_MS = 60_000;

/**
 * The inventory changes under the portal's feet: a `keep_alive` expiring
 * unloads a model, a pull started from an agent (MCP) adds one. Poll while the
 * section is visible; mutations invalidate on top.
 */
export const MODELS_REFETCH_MS = 30_000;

/**
 * The node view (memory budgets, what served models reserve, the cache
 * contents) moves with the inventory; model-manager itself reuses a cache scan
 * for a couple of minutes, so polling faster buys nothing.
 */
export const NODES_REFETCH_MS = 60_000;

/** A backend descriptor whose backend name the portal has a vocabulary for. */
export type KnownBackend = ModelManagerBackend & { backend: ServingBackend };

/**
 * The backends model-manager runs per installation, in model-manager's order
 * — the first is its default backend. One entry on a model-manager before
 * 0.17, several where one process fronts an Ollama and a Lemonade Server.
 */
type BackendsByInstallation = Record<string, KnownBackend[]>;

/**
 * The descriptor a model, node or job of an installation belongs to: the one
 * named by its `backend` (model-manager 0.17 on), else the installation's
 * default — the only one a model-manager before 0.17 has.
 */
export function descriptorFor(
  descriptors: KnownBackend[],
  backend: string | undefined,
): KnownBackend | undefined {
  if (backend) {
    const named = descriptors.find(
      descriptor => descriptor.backend === backend,
    );
    if (named) {
      return named;
    }
  }
  return descriptors[0];
}

/**
 * The model-manager serving source: the inventory of the installations whose
 * muster lists model-manager, read through its tools over that muster as the
 * signed-in person (`ModelManagerApiClient`).
 *
 * Per installation with a model-manager (nothing at all is read elsewhere):
 * 1. `list_backends` — every backend the installation's model-manager runs
 *    (Ollama, KServe, Lemonade — one, or several at once), whether each is
 *    healthy, and the capability flags that decide which controls render for
 *    its rows;
 * 2. `list_models` — the downloaded models of every backend, each naming its
 *    backend and already carrying its loaded state, memory footprint and the
 *    ModelConfig model-manager created for it. (`list_loaded_models` says
 *    nothing more, so it is not read here.)
 *
 * A model-manager that answers with **no backend** is a serving layer all the
 * same: it ships that way, and the Serving view is
 * where a backend gets registered. The installation is listed with an empty
 * inventory, no backend label and no capabilities — never as "no serving
 * layer", which is reserved for an installation whose muster lists no
 * model-manager at all.
 *
 * Degradation: an installation whose descriptors or inventory cannot be read
 * (muster refused the person, the person is not connected to model-manager
 * there, model-manager is down) is surfaced as unreachable — never dropped
 * silently, since its muster registers a model-manager. A backend of a name
 * this portal has no vocabulary for is skipped with a console warning; a
 * backend whose host server is down is listed unhealthy (its rows say so),
 * and the inventory of the others still renders — model-manager reports such
 * a backend under `errors` rather than failing the read.
 *
 * Contributes GPU nodes where a backend reports `nodeInventory`: `list_nodes`
 * — each node's memory budget for fit checks, what the models served there
 * reserve of it, and the download cache on it; a backend host (Ollama,
 * Lemonade) is one row per backend. On an installation whose
 * InferenceServices are also read as CRs the provider lays these rows over
 * the CR source's (device-plugin capacity, pod requests), so the GPU panel
 * has one row per node.
 */
export function useModelManagerServingSource(
  reachableInstallations: string[],
): ServingSourceSnapshot {
  const modelManagerApi = useApi(modelManagerApiRef);
  const queryClient = useQueryClient();
  const { installations, isLoading: isListing } = useModelManagerInstallations(
    reachableInstallations,
  );
  const installationsKey = installations.join(',');

  // The three reads poll while the tab is visible, and stop once the last
  // read failed for good (`musterPollingOptions`): a person who is not
  // signed in to model-manager there gets the same answer every time, and
  // each call makes muster create another sign-in challenge. Nor are they
  // read again as the tab becomes visible then: the sign-in on the Serving
  // view reads them again once it lands, and polling resumes.
  //
  // Not from a hidden tab: a tab left open in the background would otherwise
  // call model-manager every minute for as long as it stays open. The one
  // exception is the inventory while a served model is on its way in (below).
  const backendQueries = useQueries({
    queries: installations.map(installation => ({
      queryKey: modelManagerBackendsQueryKey(installation),
      queryFn: () => modelManagerApi.listBackends(installation),
      staleTime: BACKEND_REFETCH_MS,
      ...musterPollingOptions(BACKEND_REFETCH_MS),
    })),
  });

  // useQueries hands back fresh arrays every render, so the memos below key on
  // signatures of what matters — status and the time data last changed — and
  // read the query results through the closure. Same approach as
  // useKagentCapabilitiesMap.
  const backendSignature = backendQueries
    .map(query => `${query.status}:${query.dataUpdatedAt}`)
    .join('|');

  const backends = useMemo<BackendsByInstallation>(() => {
    const result: BackendsByInstallation = {};
    installations.forEach((installation, index) => {
      const descriptors = backendQueries[index]?.data;
      // A persisted cache entry of another shape (an older portal's single
      // descriptor, a corrupt store) must not take the page down: it reads
      // as "not answered yet" until the query refetches.
      if (!Array.isArray(descriptors)) {
        return;
      }
      const known: KnownBackend[] = [];
      for (const descriptor of descriptors) {
        const backend = toServingBackend(descriptor.backend);
        if (!backend) {
          // eslint-disable-next-line no-console
          console.warn(
            `[agent-platform] model-manager on ${installation} reports backend '${descriptor.backend}', which this portal does not know; skipping it.`,
          );
          continue;
        }
        known.push({ ...descriptor, backend });
      }
      // Zero backends is an answer, not "not answered yet": model-manager is
      // reachable and runs none. Only a list made up entirely of backends
      // this portal does not know is left out (warned about above).
      if (known.length > 0 || descriptors.length === 0) {
        result[installation] = known;
      }
    });
    return result;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [installationsKey, backendSignature]);

  const modelQueries = useQueries({
    queries: installations.map(installation => ({
      queryKey: modelManagerModelsQueryKey(installation),
      queryFn: () => modelManagerApi.listModels(installation),
      // Only once the backends answered with at least one: without a
      // descriptor there is no vocabulary to render the models in, a failing
      // descriptor read already marks the installation unreachable, and a
      // model-manager with no backend yet answers `no_backend` to this read
      // — an empty inventory, not an unreadable installation.
      enabled: (backends[installation]?.length ?? 0) > 0,
      staleTime: 10_000,
      // 10 s while a served model is on its way or being deleted, so its
      // timeline moves as model-manager reports the steps; the inventory's
      // own rate otherwise.
      //
      // From a hidden tab too while a served model is on its way in: a GPU
      // pool's serve intent loads one without anybody looking, and its
      // timeline (the pool panel's nested steps, the Serving view's row)
      // keeps moving there until the model answers
      // (giantswarm/backstage#2446). Read per render from the cache, so it
      // stops with the read that shows the model settled.
      ...musterPollingOptions(
        (query: PollingQuery<ModelManagerModel[]>) =>
          modelsRefetchInterval(query.state.data, MODELS_REFETCH_MS),
        {
          inBackground: isModelLoadInProgress(
            queryClient.getQueryData<ModelManagerModel[]>(
              modelManagerModelsQueryKey(installation),
            ),
          ),
        },
      ),
    })),
  });

  const modelsSignature = modelQueries
    .map(
      query =>
        `${query.status}:${isAwaitingData(query)}:${query.dataUpdatedAt}`,
    )
    .join('|');

  const nodeQueries = useQueries({
    queries: installations.map(installation => ({
      queryKey: modelManagerNodesQueryKey(installation),
      queryFn: () => modelManagerApi.listNodes(installation),
      // Only where a backend has a node inventory; asking one without it
      // answers 403.
      enabled: Boolean(
        backends[installation]?.some(
          descriptor => descriptor.capabilities.nodeInventory,
        ),
      ),
      staleTime: 30_000,
      ...musterPollingOptions(NODES_REFETCH_MS),
    })),
  });

  const nodesSignature = nodeQueries
    .map(
      query =>
        `${query.status}:${isAwaitingData(query)}:${query.dataUpdatedAt}`,
    )
    .join('|');

  return useMemo<ServingSourceSnapshot>(() => {
    const active: string[] = [];
    const backendByInstallation: Record<string, ServingBackend> = {};
    const sourceBackends: Record<string, ServingBackend[]> = {};
    const capabilities: Record<string, ServingCapabilities> = {};
    const backendCapabilities: NonNullable<
      ServingSourceSnapshot['backendCapabilities']
    > = {};
    const loading: Record<string, ServingLoading> = {};
    const backendLoading: NonNullable<ServingSourceSnapshot['backendLoading']> =
      {};
    const sharedHosts: Record<string, string[]> = {};
    const unreachable = new Set<string>();
    const signInRequired = new Set<string>();
    const servedModels: ServingSourceSnapshot['servedModels'] = [];
    const gpuNodes: ServingSourceSnapshot['gpuNodes'] = [];
    const gpuCapacityUnavailable: Record<string, GpuCapacityUnavailableReason> =
      {};

    installations.forEach((installation, index) => {
      const backendQuery = backendQueries[index];
      const modelQuery = modelQueries[index];
      const nodeQuery = nodeQueries[index];
      const descriptors = backends[installation];

      // muster asked for the person's sign-in to model-manager (its 401,
      // kept as the cause) on any of the three reads — the descriptors may
      // still be fresh from the cache, or the grant lapsed between their
      // polls: the page offers the sign-in, and the reads stop polling until
      // it lands.
      if (
        [backendQuery, modelQuery, nodeQuery].some(query =>
          musterSignInRequiredOf(query?.error),
        )
      ) {
        signInRequired.add(installation);
      }

      if (backendQuery?.isError) {
        unreachable.add(installation);
        return;
      }
      if (!descriptors) {
        // Still loading, or only unknown backends (already warned about).
        return;
      }

      active.push(installation);
      // The installation's label is its default backend (none while no
      // backend is registered yet); every backend has a say, its own flags
      // and its own loading semantics.
      const [defaultBackend] = descriptors;
      if (defaultBackend) {
        backendByInstallation[installation] = defaultBackend.backend;
      }
      sourceBackends[installation] = descriptors.map(
        descriptor => descriptor.backend,
      );
      const merged = { ...NO_SERVING_CAPABILITIES };
      const perBackendCapabilities: Partial<
        Record<ServingBackend, ServingCapabilities>
      > = {};
      const perBackendLoading: Partial<Record<ServingBackend, ServingLoading>> =
        {};
      for (const descriptor of descriptors) {
        const flags = toServingCapabilities(descriptor.capabilities);
        perBackendCapabilities[descriptor.backend] = flags;
        for (const key of Object.keys(flags) as (keyof ServingCapabilities)[]) {
          merged[key] = merged[key] || flags[key];
        }
        const loadingSemantics = toServingLoading(descriptor.loading);
        if (loadingSemantics) {
          perBackendLoading[descriptor.backend] = loadingSemantics;
        }
      }
      capabilities[installation] = merged;
      backendCapabilities[installation] = perBackendCapabilities;
      const defaultLoading = defaultBackend
        ? perBackendLoading[defaultBackend.backend]
        : undefined;
      if (defaultLoading) {
        loading[installation] = defaultLoading;
      }
      if (Object.keys(perBackendLoading).length > 0) {
        backendLoading[installation] = perBackendLoading;
      }

      if (modelQuery?.isError) {
        // The backends are known but the inventory is not readable (the
        // gateway rejecting this call): the section still shows the
        // installation, and says it could not be read.
        unreachable.add(installation);
        return;
      }
      for (const model of (modelQuery?.data ?? []) as ModelManagerModel[]) {
        const descriptor = descriptorFor(descriptors, model.backend);
        if (!descriptor) {
          continue;
        }
        servedModels.push(
          toServedModelFromManager(installation, descriptor, model),
        );
      }
      // Only once the inventory has been read: a client of the host whose
      // model is merely not listed *yet* must not read as "gone".
      if (modelQuery?.data) {
        const hosts = Array.from(
          new Set(descriptors.flatMap(descriptor => sharedHostsOf(descriptor))),
        );
        if (hosts.length > 0) {
          sharedHosts[installation] = hosts;
        }
      }

      if (
        descriptors.some(descriptor => descriptor.capabilities.nodeInventory)
      ) {
        if (nodeQuery?.isError) {
          // The inventory is readable but the node view is not: the panel
          // says so for this installation, the models still render.
          gpuCapacityUnavailable[installation] =
            (nodeQuery.error as Error | null)?.name === 'ForbiddenError'
              ? 'forbidden'
              : 'error';
        }
        for (const node of (nodeQuery?.data ?? []) as ModelManagerNode[]) {
          const descriptor = descriptorFor(descriptors, node.backend);
          gpuNodes.push(
            toGpuNodeFromManager(installation, node, descriptor?.backend),
          );
        }
      }
    });

    return {
      isLoading:
        isListing ||
        backendQueries.some(query => isAwaitingData(query)) ||
        modelQueries.some(query => isAwaitingData(query)) ||
        nodeQueries.some(query => isAwaitingData(query)),
      // The backends too: a backend serving nothing yet is a group of its own
      // in the served-models list.
      isLoadingServedModels:
        isListing ||
        backendQueries.some(query => isAwaitingData(query)) ||
        modelQueries.some(query => isAwaitingData(query)),
      installations: active,
      backends: backendByInstallation,
      sourceBackends,
      capabilities,
      backendCapabilities,
      loading,
      backendLoading,
      sharedHosts,
      unreachableInstallations: Array.from(unreachable).sort(),
      signInRequiredInstallations: Array.from(signInRequired).sort(),
      servedModels,
      gpuNodes,
      gpuCapacityUnavailable,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    installationsKey,
    isListing,
    backends,
    backendSignature,
    modelsSignature,
    nodesSignature,
  ]);
}

import type { KubeObjectInterface } from '@giantswarm/backstage-plugin-kubernetes-react';
import { Labels } from '@giantswarm/backstage-plugin-gs-common';
import type { FixtureApp } from '@giantswarm/backstage-plugin-gs-common/fixtures';

const APPLICATION = 'application.giantswarm.io';
const SOURCE = 'source.toolkit.fluxcd.io';
const HELM = 'helm.toolkit.fluxcd.io';
const KUSTOMIZE = 'kustomize.toolkit.fluxcd.io';

/** Where the management cluster's Flux Kustomizations are. */
const FLUX_NAMESPACE = 'flux-giantswarm';

/** Where the fixture charts are, a made-up registry. */
const REGISTRY = 'oci://registry.example/charts';

/** An App's release status for each state an App takes. */
const APP_RELEASE_STATUS: Partial<Record<FixtureApp['state'], string>> = {
  deployed: 'deployed',
  'pending-upgrade': 'pending-upgrade',
  failed: 'failed',
};

function metadataOf(app: FixtureApp, kind: string, name = app.name) {
  return {
    name,
    namespace: app.namespace,
    uid: `${app.installation}-${kind}-${app.namespace}-${name}`,
    creationTimestamp: app.updatedAt,
  };
}

/**
 * The labels of an app's object: its own, the cluster it is for, and the
 * Flux Kustomization that applies it.
 */
function labelsOf(app: FixtureApp): Record<string, string> {
  return {
    ...app.labels,
    ...(!app.onManagementCluster && { [Labels.labelCluster]: app.cluster }),
    ...(app.gitOps && {
      [`${KUSTOMIZE}/name`]: app.gitOps,
      [`${KUSTOMIZE}/namespace`]: FLUX_NAMESPACE,
    }),
  };
}

function appObjectOf(app: FixtureApp): KubeObjectInterface {
  return {
    apiVersion: `${APPLICATION}/v1alpha1`,
    kind: 'App',
    metadata: { ...metadataOf(app, 'App'), labels: labelsOf(app) },
    spec: {
      name: app.chart,
      namespace: app.targetNamespace,
      version: app.attemptedVersion,
      catalog: app.sourceName,
      // On the management cluster in-cluster; on a workload cluster through
      // its kubeconfig, as the app platform installs there.
      kubeConfig: app.onManagementCluster
        ? { inCluster: true }
        : {
            inCluster: false,
            secret: {
              name: `${app.cluster}-kubeconfig`,
              namespace: app.clusterNamespace,
            },
          },
    },
    status: {
      version: app.version,
      release: {
        status: APP_RELEASE_STATUS[app.state] ?? 'unknown',
        lastDeployed: app.updatedAt,
        // A failed release carries Helm's error, as app-operator sets it.
        ...(app.state === 'failed' && {
          reason: `release ${app.name} failed: timed out waiting for the condition`,
        }),
      },
    },
  } as KubeObjectInterface;
}

/** A HelmRelease's conditions for each state a HelmRelease takes. */
function conditionsOf(app: FixtureApp) {
  const at = app.updatedAt;
  switch (app.state) {
    case 'failed':
      return [
        {
          type: 'Ready',
          status: 'False',
          reason: 'UpgradeFailed',
          message: `Helm upgrade failed for release ${app.targetNamespace}/${app.chart} with chart ${app.chart}@${app.attemptedVersion}: context deadline exceeded`,
          lastTransitionTime: at,
        },
      ];
    case 'stalled': {
      const message = `HelmChart '${app.namespace}/${app.namespace}-${app.name}' is not ready: chart pull error: no '${app.chart}' chart with version matching '${app.attemptedVersion}' found`;
      return [
        {
          type: 'Stalled',
          status: 'True',
          reason: 'ArtifactFailed',
          message,
          lastTransitionTime: at,
        },
        {
          type: 'Ready',
          status: 'False',
          reason: 'ArtifactFailed',
          message,
          lastTransitionTime: at,
        },
      ];
    }
    case 'remediated': {
      const release = `${app.targetNamespace}/${app.releaseName}`;
      const rollback = `Helm rollback to previous release ${release}.v7 with chart ${app.chart}@${app.version} succeeded`;
      return [
        {
          type: 'Ready',
          status: 'False',
          reason: 'RollbackSucceeded',
          message: rollback,
          lastTransitionTime: at,
        },
        {
          type: 'Released',
          status: 'False',
          reason: 'UpgradeFailed',
          message: `Helm upgrade failed for release ${release} with chart ${app.chart}@${app.attemptedVersion}: resource Deployment/${app.targetNamespace}/${app.releaseName} not ready. status: InProgress, message: Available: 0/1`,
          lastTransitionTime: at,
        },
        {
          type: 'Remediated',
          status: 'True',
          reason: 'RollbackSucceeded',
          message: rollback,
          lastTransitionTime: at,
        },
      ];
    }
    case 'reconciling':
      return [
        {
          type: 'Reconciling',
          status: 'True',
          reason: 'Progressing',
          message: `Fulfilling prerequisites`,
          lastTransitionTime: at,
        },
        {
          type: 'Ready',
          status: 'Unknown',
          reason: 'Progressing',
          message: 'Reconciliation in progress',
          lastTransitionTime: at,
        },
      ];
    default:
      return [
        {
          type: 'Ready',
          status: 'True',
          reason: 'UpgradeSucceeded',
          message: `Helm upgrade succeeded for release ${app.targetNamespace}/${app.chart} with chart ${app.chart}@${app.version}`,
          lastTransitionTime: at,
        },
      ];
  }
}

function helmReleaseObjectsOf(app: FixtureApp): KubeObjectInterface[] {
  const fromOci = app.source === 'ociRepository';
  const release = {
    apiVersion: `${HELM}/v2`,
    kind: 'HelmRelease',
    metadata: { ...metadataOf(app, 'HelmRelease'), labels: labelsOf(app) },
    spec: {
      interval: '10m',
      targetNamespace: app.targetNamespace,
      // Named after its chart, so its workloads and pods are, as Mimir
      // reports them; without one, Flux names it `<targetNamespace>-<name>`.
      ...(!app.noReleaseName && { releaseName: app.chart }),
      ...(!app.onManagementCluster && {
        kubeConfig: { secretRef: { name: `${app.cluster}-kubeconfig` } },
      }),
      ...(fromOci
        ? { chartRef: { kind: 'OCIRepository', name: app.sourceName } }
        : {
            chart: {
              spec: {
                chart: app.chart,
                version: app.attemptedVersion,
                sourceRef: { kind: 'HelmRepository', name: app.sourceName },
              },
            },
          }),
    },
    status: {
      conditions: conditionsOf(app),
      lastAttemptedRevision: app.attemptedVersion,
      history: [
        {
          chartName: app.chart,
          chartVersion: app.version,
          status: 'deployed',
          firstDeployed: app.updatedAt,
          lastDeployed: app.updatedAt,
          name: app.releaseName,
          namespace: app.targetNamespace,
          version: 1,
        },
      ],
    },
  } as KubeObjectInterface;
  const source = fromOci
    ? {
        apiVersion: `${SOURCE}/v1`,
        kind: 'OCIRepository',
        metadata: metadataOf(app, 'OCIRepository', app.sourceName),
        spec: {
          interval: '10m',
          url: `${REGISTRY}/${app.chart}`,
          ref: { tag: app.attemptedVersion },
        },
      }
    : {
        apiVersion: `${SOURCE}/v1`,
        kind: 'HelmRepository',
        metadata: metadataOf(app, 'HelmRepository', app.sourceName),
        spec: {
          interval: '1h',
          url: `https://charts.example/${app.sourceName}`,
        },
      };
  // A source that was deleted is not served: the release still names it.
  return app.sourceMissing
    ? [release]
    : [release, source as KubeObjectInterface];
}

/** An app's own objects: a workload alone has none, Mimir alone reports it. */
function objectsOfApp(app: FixtureApp): KubeObjectInterface[] {
  switch (app.source) {
    case 'app':
      return [appObjectOf(app)];
    case 'workload':
      return [];
    default:
      return helmReleaseObjectsOf(app);
  }
}

/**
 * The objects of an installation's apps: an App per App, a HelmRelease per
 * HelmRelease with the HelmRepository or OCIRepository its chart is from;
 * a workload alone has none, Mimir alone reports it. Repositories two
 * releases share are served once.
 */
export function appObjectsOf(
  apps: readonly FixtureApp[],
  installation: string,
): KubeObjectInterface[] {
  const objects: KubeObjectInterface[] = [];
  const seen = new Set<string | undefined>();
  for (const app of apps) {
    if (app.installation !== installation) {
      continue;
    }
    const own = objectsOfApp(app);
    for (const object of own) {
      if (!seen.has(object.metadata.uid)) {
        seen.add(object.metadata.uid);
        objects.push(object);
      }
    }
  }
  return objects;
}

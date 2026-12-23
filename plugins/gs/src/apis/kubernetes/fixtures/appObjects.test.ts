import {
  App,
  HelmRelease,
  OCIRepository,
} from '@giantswarm/backstage-plugin-kubernetes-react';
import {
  createFixtureDataSet,
  FIXTURE_APPS_PER_INSTALLATION,
  scenarioDataSet,
  setFixtureScenarioForTests,
} from '@giantswarm/backstage-plugin-gs-common/fixtures';
import { collectDeploymentData } from '../../../components/deployments/DeploymentsDataProvider/utils';
import { findResourceByRef } from '../../../components/utils/findResourceByRef';
import { buildWorkloadQuery } from '../../../components/hooks/useMimirWorkloads';
import { resourceUsageQueriesOfPods } from '../../../components/hooks/useMimirResourceUsage';
import { workloadDiagnosticsQueriesOfPods } from '../../../components/hooks/useMimirWorkloadDiagnostics';
import { MimirFixtureApi } from '../../mimir/fixtures/MimirFixtureApi';
import {
  podOwnersQuery,
  podSelectionOf,
} from '../../../components/software/softwareAppWorkloads';
import { helmReleaseName } from '../../../components/software/releaseNames';
import { releaseRefOfResource } from '../../../components/software/releaseRefs';
import { appObjectsOf } from './appObjects';
import { gsKubernetesObjectsOf } from './clusterObjects';

const NOW = Date.UTC(2026, 10, 16, 12);
const data = createFixtureDataSet({ now: NOW });

/** The pod owners of a namespace, as the app page reads them. */
async function podOwnersOf(
  mimir: MimirFixtureApi,
  clusterName: string,
  namespace: string,
) {
  const owners = await mimir.query({
    installationName: 'meadow',
    query: podOwnersQuery(clusterName, namespace),
  });
  return owners.data.result.map(({ metric }) => ({
    ownerKind: metric.owner_kind,
    ownerName: metric.owner_name,
  }));
}

/** The rows the Apps list makes of an installation's App and HelmReleases. */
function rowsOf(installation: string) {
  const objects = appObjectsOf(data.apps, installation);
  const ociRepositories = objects
    .filter(o => o.kind === 'OCIRepository')
    .map(o => new OCIRepository(o as any, installation));
  const resources = [
    ...objects
      .filter(o => o.kind === 'App')
      .map(o => new App(o as any, installation)),
    ...objects
      .filter(o => o.kind === 'HelmRelease')
      .map(o => new HelmRelease(o as any, installation)),
  ];
  return resources.map(resource => {
    const chartRef =
      resource instanceof HelmRelease ? resource.getChartRef() : undefined;
    return collectDeploymentData({
      deployment: resource,
      ociRepository: chartRef
        ? findResourceByRef(ociRepositories, {
            installationName: installation,
            ...chartRef,
          })
        : null,
      catalogEntitiesMap: {},
    });
  });
}

describe('appObjectsOf', () => {
  it('names each App’s release as app-operator does, which its workloads are labelled and named for', () => {
    const objects = appObjectsOf(data.apps, 'meadow');
    const apps = data.apps.filter(
      app => app.installation === 'meadow' && app.source === 'app',
    );
    const refs = objects
      .filter(o => o.kind === 'App')
      .map(o => releaseRefOfResource(new App(o as any, 'meadow'), []));
    // On a workload cluster, the App is named after the cluster and its
    // `spec.name` is its chart's: neither is the release's name.
    const ingress = refs.find(
      ref =>
        ref.name.endsWith('-ingress-nginx') && ref.name !== 'ingress-nginx',
    )!;
    expect(ingress).toMatchObject({
      releaseName: 'ingress-nginx',
      chartName: 'ingress-nginx',
    });
    expect(refs.map(ref => [ref.name, ref.releaseName])).toEqual(
      apps.map(app => [app.name, app.releaseName]),
    );
  });

  it('gives each installation with a management cluster one app of each source and state', () => {
    for (const installation of data.installations) {
      expect(
        data.apps.filter(app => app.installation === installation.name),
      ).toHaveLength(FIXTURE_APPS_PER_INSTALLATION);
    }
    expect(new Set(data.apps.map(app => app.source))).toEqual(
      new Set(['app', 'helmRepository', 'ociRepository', 'workload']),
    );
  });

  it('serves Apps and HelmReleases as the Deployments list reads them', () => {
    const rows = rowsOf('meadow');
    const row = (chart: string) => rows.find(r => r.chartName === chart)!;

    expect(row('kyverno')).toMatchObject({
      kind: 'app',
      status: 'successful',
      clusterName: 'meadow',
      clusterType: 'management',
      sourceKind: 'AppCatalog',
      sourceName: 'giantswarm-catalog',
      version: '3.4.2',
    });
    expect(row('ingress-nginx')).toMatchObject({
      kind: 'app',
      status: 'pending',
      clusterType: 'workload',
      version: '3.9.1',
      attemptedVersion: '3.10.0',
    });
    expect(row('ingress-nginx').clusterName).not.toBe('meadow');
    expect(row('external-dns').status).toBe('failed');
    expect(row('grafana-agent')).toMatchObject({
      kind: 'helmrelease',
      status: 'successful',
      clusterType: 'management',
      sourceKind: 'HelmRepository',
      sourceName: 'grafana',
      version: '0.44.2',
    });
    // The chart's name read off its OCIRepository's address.
    expect(row('podinfo')).toMatchObject({
      kind: 'helmrelease',
      status: 'failed',
      clusterType: 'workload',
      sourceKind: 'OCIRepository',
      version: '6.7.0',
      attemptedVersion: '6.7.1',
    });
    expect(row('redis').status).toBe('pending');
    // A workload alone has no object: Mimir alone reports it.
    expect(rows.find(r => r.chartName === 'payments-api')).toBeUndefined();
  });

  it('serves the workloads in Mimir, on the clusters they run on', async () => {
    const mimir = new MimirFixtureApi(
      () => data,
      () => NOW,
    );
    const clusters = [...new Set(data.apps.map(app => app.cluster))];
    const answer = await mimir.query({
      installationName: 'meadow',
      query: buildWorkloadQuery('kube_deployment_spec_replicas', clusters),
    });
    const desired = Object.fromEntries(
      answer.data.result.map(sample => [
        sample.metric.deployment,
        Number(sample.value[1]),
      ]),
    );
    expect(desired).toEqual({
      kyverno: 3,
      'cert-manager': 2,
      'payments-api': 2,
      // shop-frontend's, which its chart names otherwise.
      storefront: 2,
      checkout: 2,
      'checkout-worker': 1,
      'shipping-label-renderer-batch-processor-primary-eu': 2,
    });
    const statefulsets = await mimir.query({
      installationName: 'meadow',
      query: buildWorkloadQuery('kube_statefulset_replicas', clusters),
    });
    expect(
      statefulsets.data.result.map(sample => sample.metric.statefulset).sort(),
    ).toEqual(['cache-thyme-juniper-redis', 'orders-db']);
  });

  it('serves the pods of an app’s workload, for its page’s usage and diagnostics', async () => {
    const mimir = new MimirFixtureApi(
      () => data,
      () => NOW,
    );
    const checkout = data.apps.find(
      app => app.installation === 'meadow' && app.name === 'checkout',
    )!;
    // Its own pods only, not those of `checkout-worker` beside it, by
    // their owners, joined in the query.
    const pods = podSelectionOf([{ kind: 'deployment', name: 'checkout' }], {
      clusterName: checkout.cluster,
      namespace: 'shop',
      owners: await podOwnersOf(mimir, checkout.cluster, 'shop'),
    });
    expect(pods?.named).toBeUndefined();
    const usage = resourceUsageQueriesOfPods(checkout.cluster, 'shop', pods!);
    const requests = await mimir.query({
      installationName: 'meadow',
      query: usage.requestsQuery,
    });
    expect(
      Object.fromEntries(
        requests.data.result.map(sample => [
          sample.metric.resource,
          Number(sample.value[1]),
        ]),
      ),
    ).toEqual({ cpu: 0.2, memory: 2 * 128 * 1024 ** 2 });
    const cpu = await mimir.query({
      installationName: 'meadow',
      query: usage.cpuUsageQuery,
    });
    expect(Number(cpu.data.result[0].value[1])).toBeGreaterThan(0);

    const diagnostics = workloadDiagnosticsQueriesOfPods(
      checkout.cluster,
      'shop',
      'checkout',
      pods!,
    );
    const waiting = await mimir.query({
      installationName: 'meadow',
      query: diagnostics.waitingQuery,
    });
    expect(waiting.data.result.map(sample => sample.metric.reason)).toEqual([
      'CrashLoopBackOff',
      'CrashLoopBackOff',
    ]);
    const restarts = await mimir.query({
      installationName: 'meadow',
      query: diagnostics.restartsQuery,
    });
    expect(Number(restarts.data.result[0].value[1])).toBe(15);
  });

  it('serves pods’ owners, which name the pods of a long-named Deployment its name pattern also finds', async () => {
    const mimir = new MimirFixtureApi(
      () => data,
      () => NOW,
    );
    const app = data.apps.find(
      a =>
        a.installation === 'meadow' &&
        a.name === 'shipping-label-renderer-batch-processor-primary-eu',
    )!;
    const workload = { kind: 'deployment' as const, name: app.name };
    const owners = await podOwnersOf(mimir, app.cluster, 'shipping');
    expect(owners).toEqual([
      {
        ownerKind: 'ReplicaSet',
        ownerName: `${app.name}-7d9f8c6b5`,
      },
    ]);
    // By their owners, and by their names (Kubernetes cuts `<name>-<hash>-`
    // to 58 characters, within the hash), the same two pods.
    for (const selected of [owners, undefined]) {
      const pods = podSelectionOf([workload], {
        clusterName: app.cluster,
        namespace: 'shipping',
        owners: selected,
      });
      const usage = workloadDiagnosticsQueriesOfPods(
        app.cluster,
        'shipping',
        app.name,
        pods!,
      );
      const phases = await mimir.query({
        installationName: 'meadow',
        query: usage.phasesQuery,
      });
      expect(phases.data.result.map(sample => sample.value[1])).toEqual(['2']);
    }
  });

  it('serves stalled and remediated HelmReleases as Flux reports them', () => {
    const conditions = (name: string) =>
      (
        appObjectsOf(data.apps, 'meadow').find(
          object =>
            object.kind === 'HelmRelease' &&
            object.metadata?.name?.endsWith(name),
        ) as any
      ).status.conditions.map(
        (c: { type: string; status: string }) => `${c.type}=${c.status}`,
      );
    expect(conditions('loki')).toEqual(['Stalled=True', 'Ready=False']);
    expect(conditions('blackbox-exporter')).toEqual([
      'Ready=False',
      'Released=False',
      'Remediated=True',
    ]);
  });

  it('serves a HelmRelease without a release name, its workload named as Flux names the release', () => {
    const object = appObjectsOf(data.apps, 'meadow').find(
      candidate =>
        candidate.kind === 'HelmRelease' &&
        Boolean(candidate.metadata.name?.endsWith('-redis')),
    )!;
    const redis = new HelmRelease(object as any, 'meadow');
    expect(redis.getReleaseName()).toBeUndefined();
    // As Flux recorded it, and as derived without that record.
    expect(helmReleaseName(redis)).toBe('cache-thyme-juniper-redis');
    expect(
      helmReleaseName(
        new HelmRelease({ ...object, status: undefined } as any, 'meadow'),
      ),
    ).toBe('cache-thyme-juniper-redis');
  });

  it('serves no OCIRepository for an app whose source is gone, and Flux’s labels on one it applies', () => {
    const objects = appObjectsOf(data.apps, 'meadow');
    const find = (kind: string, name: string) =>
      objects.find(
        object => object.kind === kind && object.metadata.name === name,
      );
    expect(find('HelmRelease', 'cert-manager')).toBeDefined();
    expect(find('OCIRepository', 'cert-manager')).toBeUndefined();
    expect(find('HelmRelease', 'grafana-agent')?.metadata.labels).toMatchObject(
      {
        'kustomize.toolkit.fluxcd.io/name': 'meadow-management-clusters',
        'kustomize.toolkit.fluxcd.io/namespace': 'flux-giantswarm',
      },
    );
  });

  it('serves no app in a data set without clusters, and longer names where asked', () => {
    expect(
      createFixtureDataSet({
        now: NOW,
        managementClusters: false,
        clusters: { count: 0 },
      }).apps,
    ).toEqual([]);
    const long = createFixtureDataSet({
      now: NOW,
      apps: { nameLength: 63 },
    }).apps;
    expect(long.every(app => app.name.length <= 63)).toBe(true);
    expect(long.some(app => app.name.length > 50)).toBe(true);
  });

  describe.each(['base', 'many', 'long-names'] as const)(
    'in the %s scenario',
    scenario => {
      afterEach(() => setFixtureScenarioForTests(undefined));

      it('serves every app as objects of their own, none sharing a uid or a name', () => {
        setFixtureScenarioForTests(scenario);
        const scenarioData = scenarioDataSet(scenario);
        for (const { name: installation } of scenarioData.installations) {
          const objects = gsKubernetesObjectsOf(installation);
          const uids = objects.map(o => o.metadata.uid);
          expect(new Set(uids).size).toBe(uids.length);
          const names = objects.map(
            o => `${o.kind}/${o.metadata.namespace}/${o.metadata.name}`,
          );
          expect(new Set(names).size).toBe(names.length);

          const apps = scenarioData.apps.filter(
            app =>
              app.installation === installation && app.source !== 'workload',
          );
          const served = new Set(
            appObjectsOf(scenarioData.apps, installation)
              .filter(o => o.kind === 'App' || o.kind === 'HelmRelease')
              .map(o => o.metadata.uid),
          );
          // Not one app deduplicated away, by another app or the cluster's.
          expect(served.size).toBe(apps.length);
          for (const app of apps) {
            expect(app.name.length).toBeLessThanOrEqual(63);
          }
        }
      });
    },
  );
});

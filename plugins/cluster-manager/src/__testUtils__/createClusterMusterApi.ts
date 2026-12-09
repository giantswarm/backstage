// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- cluster-manager is reached and signed in to through muster.
import type { MusterApi } from '@giantswarm/backstage-plugin-muster';

import type {
  ClusterReleasesResult,
  ClusterWriteResult,
} from '../lib/clusterManager';

/**
 * A fake cluster-manager behind muster for the create-cluster tests: its
 * `get_info`, `list_releases`, `list_clusters` and `create_cluster`, dry run
 * and real, in both modes.
 */
export const RELEASES: ClusterReleasesResult = {
  providers: ['aws'],
  releases: [
    {
      name: 'aws-34.0.0',
      provider: 'aws',
      version: '34.0.0',
      state: 'preview',
      releaseChart: {
        url: 'oci://x/release-aws',
        version: '34.0.0',
        published: true,
      },
      offered: false,
      note: 'state preview: create_cluster creates only active releases',
    },
    {
      name: 'aws-33.1.0',
      provider: 'aws',
      version: '33.1.0',
      state: 'active',
      kubernetesVersion: '1.33.4',
      releaseChart: {
        url: 'oci://x/release-aws',
        version: '33.1.0',
        published: true,
      },
      offered: true,
    },
  ],
};

export const DRY_RUN: ClusterWriteResult = {
  cluster: 'demo1',
  namespace: 'org-acme',
  pool: '',
  mode: 'apply',
  dryRun: true,
  release: '33.1.0',
  objects: [
    {
      apiVersion: 'helm.toolkit.fluxcd.io/v2',
      kind: 'HelmRelease',
      name: 'demo1',
      namespace: 'org-acme',
      action: 'would-create',
    },
  ],
  manifests: [
    {
      apiVersion: 'helm.toolkit.fluxcd.io/v2',
      kind: 'HelmRelease',
      metadata: { name: 'demo1', namespace: 'org-acme' },
    },
  ],
};

export const COMMIT = {
  repository: 'acme/fleet',
  base: 'main',
  directory:
    'management-clusters/inst-1/organizations/acme/workload-clusters/demo1',
  kustomization: 'flux-giantswarm/inst-1-gitops',
  prune: true,
  branch: 'cluster-manager/demo1',
  files: [{ path: 'demo1/helmrelease.yaml', action: 'create' }],
};

export type CreateClusterScenario = {
  /** The installation's cluster-manager takes mode commit for create_cluster. */
  commit?: boolean;
  /** create_cluster in mode commit refuses: the organization is not reconciled from git. */
  commitRefused?: boolean;
  /** create_cluster in mode apply refuses: the values do not fit the release chart's schema. */
  applyRefused?: boolean;
  /** create_cluster refuses every call: muster's session is not connected. */
  notConnected?: boolean;
  /** list_releases never answers. */
  releasesPending?: boolean;
  /** list_releases fails this many times before it answers. */
  releasesFailures?: number;
  /** What list_releases answers, in place of `RELEASES`. */
  releases?: ClusterReleasesResult;
  /** create_cluster's dry runs answer once this settles. */
  dryRunGate?: Promise<void>;
  /** create_cluster's writes (not its dry runs) answer once this settles. */
  writeGate?: Promise<void>;
};

export const VALUES_REFUSED =
  'values do not match the release chart schema: global.controlPlane.replicas must be an integer';

export const NOT_FROM_GIT =
  'Organization acme: no Flux Kustomization reconciles it — commit mode needs the repository that owns it';

export function makeCreateClusterMusterApi(
  scenario: CreateClusterScenario = {},
) {
  const callTool = jest.fn(
    async (name: string, args: Record<string, unknown>) => {
      switch (name) {
        case 'x_cluster-manager_get_info':
          return {
            version: '0.25.1',
            modes: {
              apply: true,
              commit: scenario.commit ?? false,
              commitTools: ['create_cluster', 'delete_cluster'],
            },
            tools: ['create_cluster', 'delete_cluster', 'list_releases'],
          };
        case 'x_cluster-manager_list_releases':
          if (scenario.releasesFailures) {
            scenario.releasesFailures -= 1;
            throw new Error('cluster-manager did not answer');
          }
          if (scenario.releasesPending) {
            return new Promise(() => {});
          }
          return scenario.releases ?? RELEASES;
        case 'x_cluster-manager_list_clusters':
          return { clusters: [{ name: 'taken1', namespace: 'org-acme' }] };
        case 'x_cluster-manager_create_cluster': {
          if (scenario.notConnected) {
            throw new Error('tool not found: x_cluster-manager_create_cluster');
          }
          await (args.dryRun ? scenario.dryRunGate : scenario.writeGate);
          if (args.mode === 'commit') {
            if (scenario.commitRefused) {
              throw new Error(NOT_FROM_GIT);
            }
            return {
              ...DRY_RUN,
              mode: 'commit',
              dryRun: Boolean(args.dryRun),
              commit: args.dryRun
                ? COMMIT
                : {
                    ...COMMIT,
                    pullRequest: 'https://github.com/acme/fleet/pull/7',
                    number: 7,
                    author: 'jane',
                  },
            };
          }
          if (scenario.applyRefused) {
            throw new Error(VALUES_REFUSED);
          }
          return args.dryRun
            ? DRY_RUN
            : {
                ...DRY_RUN,
                dryRun: false,
                objects: DRY_RUN.objects.map(o => ({
                  ...o,
                  action: 'created',
                })),
              };
        }
        default:
          throw new Error(`unexpected tool ${name}`);
      }
    },
  );
  return { api: { callTool } as unknown as MusterApi, callTool };
}

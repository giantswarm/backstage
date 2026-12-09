import { dump } from 'js-yaml';
import {
  fixtureClusterNamespaceOf,
  fixtureDataSet,
  onFixtureScenarioReset,
  type FixtureDataSet,
} from '@giantswarm/backstage-plugin-gs-common/fixtures';
// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- the fixture cluster-manager answers its tools.
import type {
  ClusterRelease,
  ClusterReleasesResult,
  ClusterWriteResult,
  Manifest,
  ObjectAction,
} from '@giantswarm/backstage-plugin-cluster-manager';
// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- the managers' commit answer is muster's plumbing.
import type { GitOpsCommit } from '@giantswarm/backstage-plugin-muster';
import type { KubeObjectInterface } from '@giantswarm/backstage-plugin-kubernetes-react';

import { FIXTURE_USER } from './fixtureIdentity';

const NONE: readonly KubeObjectInterface[] = [];

/** The chart registry the fixture releases name: made up. */
const REGISTRY = 'oci://registry.example/charts';

function release(
  provider: string,
  version: string,
  state: ClusterRelease['state'],
  kubernetesVersion: string,
  date: string,
): ClusterRelease {
  const offered = state === 'active';
  return {
    name: `${provider}-${version}`,
    provider,
    version,
    state,
    date,
    kubernetesVersion,
    clusterChart: `cluster-${provider}`,
    releaseChart: {
      url: `${REGISTRY}/release-${provider}`,
      version,
      published: true,
    },
    offered,
    ...(!offered && {
      note: `state ${state}: create_cluster creates only active releases`,
    }),
  };
}

/**
 * The releases of every fixture installation, newest first per provider
 * line, as `list_releases` answers: a preview and a deprecated release that
 * `create_cluster` does not create beside the active ones.
 */
const RELEASES: ClusterRelease[] = [
  release('aws', '34.0.0', 'preview', '1.34.1', '2026-11-20'),
  release('aws', '33.1.0', 'active', '1.33.4', '2026-10-02'),
  release('aws', '32.3.1', 'active', '1.32.9', '2026-07-14'),
  release('aws', '30.4.0', 'deprecated', '1.30.14', '2025-11-03'),
  release('azure', '33.0.2', 'active', '1.33.3', '2026-10-09'),
  release('azure', '32.1.0', 'active', '1.32.7', '2026-07-21'),
];

/**
 * The installation whose cluster-manager creates aws clusters only: its
 * `list_releases` still names the azure line, with no release offered, as
 * an AWS installation's does.
 */
export const AWS_ONLY_INSTALLATION = 'fennel';

/** The releases `list_releases` names on `installation`. */
function releasesOf(installation: string): ClusterRelease[] {
  if (installation !== AWS_ONLY_INSTALLATION) {
    return RELEASES;
  }
  return RELEASES.map(r =>
    r.provider === 'aws'
      ? r
      : {
          ...r,
          offered: false,
          note: `provider ${r.provider}: this installation creates aws clusters only`,
        },
  );
}

/** The values' top-level keys the release charts' schema takes. */
const VALUES_KEYS = ['global'];

/** `create_cluster`'s arguments, as the portal sends them. */
type CreateClusterArgs = {
  organization?: unknown;
  name?: unknown;
  provider?: unknown;
  release?: unknown;
  identity?: unknown;
  description?: unknown;
  values?: unknown;
  mode?: unknown;
  dryRun?: unknown;
};

/** A refusal in cluster-manager's words. */
function refusal(message: string): Error {
  return new Error(message);
}

/**
 * cluster-manager's `list_releases` and `create_cluster` in fixture mode, on
 * the page's data set: the organizations of each installation, and the GitOps
 * repositories its workload clusters are applied from. Mode `commit` lands in
 * an organization's repository where one of its clusters is managed through
 * GitOps (`<organization>-gitops`), and is refused, as cluster-manager
 * refuses it, where none is. Values other than `global` do not match the
 * release chart's schema and are refused in both modes, the dry run's failing
 * state. The clusters created are kept in memory until the page reloads, so
 * a name used once is taken; one applied is served to the Kubernetes fixture
 * as its ConfigMap and its HelmRelease, still reconciling, so its page says
 * it is being created (`kubernetesObjectsOf`); one whose name starts with
 * `fail` has its HelmRelease's install failed, the page's failed state.
 */
/** A deployed cluster whose name starts with this fails to install. */
const FAILING_PREFIX = 'fail';

/** A HelmRelease status whose install failed, as Flux reports it. */
function installFailed(now: string) {
  return {
    conditions: [
      {
        type: 'Ready',
        status: 'False',
        reason: 'InstallFailed',
        message:
          'Helm install failed for release cluster: context deadline exceeded',
        lastTransitionTime: now,
      },
      {
        type: 'Stalled',
        status: 'True',
        reason: 'RetriesExceeded',
        message: 'Failed to install after 3 attempt(s)',
        lastTransitionTime: now,
      },
    ],
  };
}

export class ClusterCreationFixtureState {
  /** The clusters created, per installation: their names and namespaces. */
  private readonly created = new Map<string, Map<string, string>>();
  private pullRequests = 300;
  /** The objects applied, per installation: a new array on every apply. */
  private readonly applied = new Map<string, readonly KubeObjectInterface[]>();

  constructor(private readonly data: FixtureDataSet) {}

  listReleases(installation: string): ClusterReleasesResult {
    const releases = releasesOf(installation);
    const providers = [...new Set(releases.map(r => r.provider))];
    return { providers, releases };
  }

  createCluster(
    installation: string,
    args: CreateClusterArgs,
  ): ClusterWriteResult {
    const organization = String(args.organization ?? '');
    const name = String(args.name ?? '');
    const provider = String(args.provider ?? 'aws');
    const mode = args.mode === 'commit' ? 'commit' : 'apply';
    const dryRun = args.dryRun === true;

    const known = this.data.organizations.some(
      o => o.installation === installation && o.name === organization,
    );
    if (!known) {
      throw refusal(
        `organization ${organization} not found in ${installation}: create_cluster creates clusters in an organization you can see`,
      );
    }
    const chosen = releasesOf(installation).find(
      r =>
        r.provider === provider &&
        (args.release === undefined ? r.offered : r.version === args.release),
    );
    if (!chosen) {
      throw refusal(
        `release ${String(args.release)} of provider ${provider} not found: list_releases names the releases`,
      );
    }
    if (!chosen.offered) {
      throw refusal(`release ${chosen.name}: ${chosen.note}`);
    }
    const takenIn = this.namespaceOf(installation, name);
    if (takenIn) {
      throw refusal(
        `cluster ${name} already exists in ${takenIn}: choose another name`,
      );
    }
    const extra = Object.keys(
      (args.values as Record<string, unknown> | undefined) ?? {},
    ).filter(key => !VALUES_KEYS.includes(key));
    if (extra.length > 0) {
      throw refusal(
        `values do not match the release chart's schema: additional property ${extra[0]} is not allowed (the schema takes ${VALUES_KEYS.join(', ')})`,
      );
    }
    const repository = this.repositoryOf(installation, organization);
    if (mode === 'commit' && !repository) {
      throw refusal(
        `Organization ${organization}: no Flux Kustomization reconciles it — commit mode needs the repository that owns it`,
      );
    }

    const namespace = `org-${organization}`;
    const manifests = this.manifests(chosen, {
      name,
      namespace,
      organization,
      identity: args.identity,
      description: args.description,
      values: args.values,
    });
    const objects: ObjectAction[] = manifests.map(manifest => ({
      apiVersion: String(manifest.apiVersion),
      kind: String(manifest.kind),
      name: String(manifest.metadata?.name),
      namespace,
      action: dryRun ? 'would-create' : 'created',
    }));
    const result: ClusterWriteResult = {
      cluster: name,
      namespace,
      pool: '',
      mode,
      dryRun,
      release: chosen.version,
      kubernetesVersion: chosen.kubernetesVersion,
      objects: mode === 'commit' ? [] : objects,
      manifests,
    };
    if (mode === 'commit') {
      result.commit = this.commit(installation, organization, name, {
        repository: repository!,
        dryRun,
      });
    }
    if (!dryRun) {
      this.markTaken(installation, name, namespace);
      if (mode === 'apply') {
        this.apply(installation, manifests);
      }
    }
    return result;
  }

  /**
   * The objects of the clusters applied in an installation, as its
   * Kubernetes API lists them: the same array until the next apply.
   */
  kubernetesObjectsOf(installation: string): readonly KubeObjectInterface[] {
    return this.applied.get(installation) ?? NONE;
  }

  private apply(installation: string, manifests: Manifest[]) {
    const now = new Date().toISOString();
    const objects = manifests.map((manifest): KubeObjectInterface => ({
      ...(manifest as KubeObjectInterface),
      metadata: {
        ...manifest.metadata,
        uid: `${installation}-${manifest.kind}-${manifest.metadata?.namespace}-${manifest.metadata?.name}`,
        creationTimestamp: now,
      },
      ...(manifest.kind === 'HelmRelease' && {
        status: manifest.metadata?.name?.startsWith(FAILING_PREFIX)
          ? installFailed(now)
          : {
              conditions: [
                {
                  type: 'Reconciling',
                  status: 'True',
                  reason: 'Progressing',
                  message: 'Fulfilling prerequisites',
                  lastTransitionTime: now,
                },
                {
                  type: 'Ready',
                  status: 'Unknown',
                  reason: 'Progressing',
                  message: 'Reconciliation in progress',
                  lastTransitionTime: now,
                },
              ],
            },
      }),
    }));
    this.applied.set(installation, [
      ...this.kubernetesObjectsOf(installation),
      ...objects,
    ]);
  }

  /**
   * The namespace of the installation's cluster of that name, seeded or
   * created: cluster names are unique per installation.
   */
  private namespaceOf(installation: string, name: string): string | undefined {
    const seeded = this.data.clusters.find(
      c => c.installation === installation && c.name === name,
    );
    return seeded
      ? fixtureClusterNamespaceOf(seeded)
      : this.created.get(installation)?.get(name);
  }

  private markTaken(installation: string, name: string, namespace: string) {
    const names = this.created.get(installation) ?? new Map<string, string>();
    names.set(name, namespace);
    this.created.set(installation, names);
  }

  /** The GitOps repository an organization's clusters are applied from, if any. */
  private repositoryOf(
    installation: string,
    organization: string,
  ): string | undefined {
    const repository = this.data.clusters.find(
      c =>
        c.installation === installation &&
        c.organization === organization &&
        c.kind === 'workload' &&
        c.gitOpsRepository,
    )?.gitOpsRepository;
    return repository ? `example/${repository}` : undefined;
  }

  private commit(
    installation: string,
    organization: string,
    name: string,
    { repository, dryRun }: { repository: string; dryRun: boolean },
  ): GitOpsCommit {
    const directory = `management-clusters/${installation}/organizations/${organization}/workload-clusters/${name}`;
    const commit: GitOpsCommit = {
      repository,
      base: 'main',
      directory,
      kustomization: `flux-giantswarm/${installation}-gitops`,
      prune: true,
      branch: `cluster-manager/create-${name}_f1x7`,
      files: [
        { path: `${directory}/configmap.yaml`, action: 'create' },
        { path: `${directory}/helmrelease.yaml`, action: 'create' },
        { path: `${directory}/kustomization.yaml`, action: 'create' },
      ],
    };
    if (dryRun) {
      return commit;
    }
    this.pullRequests += 1;
    return {
      ...commit,
      pullRequest: `https://github.com/${repository}/pull/${this.pullRequests}`,
      number: this.pullRequests,
      author: FIXTURE_USER.email,
    };
  }

  private manifests(
    chosen: ClusterRelease,
    cluster: {
      name: string;
      namespace: string;
      organization: string;
      identity?: unknown;
      description?: unknown;
      values?: unknown;
    },
  ): Manifest[] {
    const composed = {
      metadata: {
        name: cluster.name,
        organization: cluster.organization,
        ...(cluster.description !== undefined && {
          description: String(cluster.description),
        }),
      },
      release: { version: chosen.version },
      ...(cluster.identity !== undefined && {
        providerSpecific: {
          awsClusterRoleIdentityName: String(cluster.identity),
        },
      }),
    };
    // The person's `global` under the composed one: their keys added, the
    // cluster's name, organization and release kept.
    const global = mergeDeep(
      ((cluster.values as Record<string, unknown> | undefined)?.global as
        Record<string, unknown> | undefined) ?? {},
      composed,
    );
    return [
      {
        apiVersion: 'v1',
        kind: 'ConfigMap',
        metadata: {
          name: `${cluster.name}-userconfig`,
          namespace: cluster.namespace,
        },
        data: { values: dump({ global }) },
      },
      {
        apiVersion: 'helm.toolkit.fluxcd.io/v2',
        kind: 'HelmRelease',
        metadata: { name: cluster.name, namespace: cluster.namespace },
        spec: {
          chart: {
            spec: {
              chart: chosen.clusterChart,
              sourceRef: { kind: 'HelmRepository', name: 'cluster-catalog' },
            },
          },
          valuesFrom: [
            { kind: 'ConfigMap', name: `${cluster.name}-userconfig` },
          ],
        },
      },
    ];
  }
}

/** `over` merged onto `base` key by key; `over` wins where both hold a value that is no mapping. */
function mergeDeep(
  base: Record<string, unknown>,
  over: Record<string, unknown>,
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(over)) {
    const under = merged[key];
    merged[key] =
      isMapping(under) && isMapping(value) ? mergeDeep(under, value) : value;
  }
  return merged;
}

function isMapping(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

let shared: ClusterCreationFixtureState | undefined;
onFixtureScenarioReset(() => {
  shared = undefined;
});

/** The state every fixture handler of cluster creation shares, from the page's data set. */
export function clusterCreationFixtureState(): ClusterCreationFixtureState {
  shared ??= new ClusterCreationFixtureState(fixtureDataSet());
  return shared;
}

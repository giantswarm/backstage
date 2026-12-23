import { load, YAML11_SCHEMA } from 'js-yaml';
import {
  fixtureClusterNamespaceOf,
  fixtureDataSet,
  onFixtureScenarioReset,
  type FixtureDataSet,
} from '@giantswarm/backstage-plugin-gs-common/fixtures';
import type { GitOpsCommit } from '@giantswarm/backstage-plugin-muster-react';
import type { KubeObjectInterface } from '@giantswarm/backstage-plugin-kubernetes-react';

import {
  chartValuesFilesOf,
  schemaRefusalOf,
  type FixtureChartFiles,
} from './chartValuesFixture';
import { FIXTURE_USER } from './fixtureIdentity';

const NONE: readonly KubeObjectInterface[] = [];

/*
 * cluster-manager's answers as this fixture writes them: the shapes of the
 * cluster-manager plugin's `ChartVersions` and `AppWriteResult`, declared
 * here so the fixture does not import that plugin once more
 * (docs/plugin-architecture.md); the fixture server's tests read them back
 * through the plugin's client.
 */
type Manifest = KubeObjectInterface & Record<string, unknown>;

type ObjectAction = {
  apiVersion: string;
  kind: string;
  name: string;
  namespace: string;
  action: string;
};

type ChartVersions = {
  chart: string;
  versions: string[];
  latestStable?: string;
  prereleases: boolean;
  ignoredTags?: number;
};

type AppDeploymentInfo = {
  release: string;
  namespace: string;
  chart: string;
  version?: string;
  upgradePolicy: string;
  tag?: string;
  semver?: string;
  semverFilter?: string;
  resolves: string;
  targetNamespace: string;
  valuesSecret: string;
  pullSecret: string;
  schemaChecked: boolean;
};

type AppWriteResult = {
  cluster: string;
  namespace: string;
  pool: string;
  mode: 'apply' | 'commit';
  dryRun: boolean;
  objects: ObjectAction[];
  manifests: Manifest[];
  app: AppDeploymentInfo;
  commit?: GitOpsCommit;
};

/**
 * The registries on every fixture cluster-manager's allow list: Giant
 * Swarm's public one, and a private one (made up) whose charts Flux pulls
 * only with credentials. A chart of any other registry is refused, as
 * cluster-manager refuses it.
 */
export const FIXTURE_ALLOWED_REGISTRIES = [
  'gsoci.azurecr.io',
  'registry.example',
];

/** The registry whose charts need pull credentials. */
export const FIXTURE_PRIVATE_REGISTRY = 'registry.example';

/**
 * The installation whose cluster-manager is older than app deployments
 * (before 0.41): it lists no app tools, and the Deploy flow does not offer
 * it.
 */
export const NO_APP_DEPLOYMENT_INSTALLATION = 'fennel';

/**
 * The chart versions every allowed chart has, newest first: two release
 * candidates newer than the newest stable version, so including
 * pre-releases changes the list.
 */
const VERSIONS = [
  '2.5.0-rc.2',
  '2.5.0-rc.1',
  '2.4.0',
  '2.3.1',
  '2.3.0',
  '2.2.0',
  '1.9.3',
];

/** Charts (by their name) without a stable release: none is listed at first. */
const PRERELEASES_ONLY = new Set(['preview-tool']);

/** A chart's versions, newest first. */
function versionsOf(name: string): string[] {
  return PRERELEASES_ONLY.has(name) ? VERSIONS.filter(isPrerelease) : VERSIONS;
}

/** `deploy_app`'s arguments, as the portal sends them. */
type DeployAppArgs = Record<string, unknown>;

/** A refusal in cluster-manager's words. */
function refusal(message: string): Error {
  return new Error(message);
}

function isPrerelease(version: string): boolean {
  return version.includes('-');
}

/** `oci://<registry>/<repository>` split, or a refusal. */
function parseChart(chart: string): {
  registry: string;
  repository: string;
  name: string;
} {
  const match = /^oci:\/\/([^/]+)\/(.+)$/.exec(chart);
  if (!match) {
    throw refusal(
      `chart ${chart}: not an OCI chart reference (oci://<registry>/<repository>)`,
    );
  }
  const [, registry, repository] = match;
  return { registry, repository, name: repository.split('/').pop()! };
}

/**
 * cluster-manager's chart reads and `deploy_app` (with `check_app_deployment`,
 * its dry run) in fixture mode, on the page's data set. Every allowed chart
 * has {@link VERSIONS}; a chart of a registry not on
 * {@link FIXTURE_ALLOWED_REGISTRIES} is refused. A deployment goes into the
 * workload cluster's organization namespace; its name is taken once used,
 * until the page reloads. Mode `commit` opens a pull request in the
 * cluster's GitOps repository, and is refused where the cluster has none.
 * Values the chart's schema does not take, such as a top-level `fail` key,
 * are refused in both modes, and so is a chart whose schema does not compile;
 * a chart of {@link FIXTURE_PRIVATE_REGISTRY}
 * is refused without registry credentials. A deployment applied is served
 * to the Kubernetes fixture as its OCIRepository and HelmRelease, still
 * reconciling (`kubernetesObjectsOf`), so the app's page shows it coming up.
 */
export class AppDeploymentFixtureState {
  /** The release names used, per installation and namespace. */
  private readonly taken = new Set<string>();
  private pullRequests = 500;
  /** The chart files whose first read failed, by tool and chart version. */
  private readonly failedOnce = new Set<string>();
  private readonly applied = new Map<string, readonly KubeObjectInterface[]>();

  constructor(private readonly data: FixtureDataSet) {}

  listChartVersions(args: Record<string, unknown>): ChartVersions {
    const chart = String(args.chart ?? '');
    const { name } = this.allowed(chart);
    const prereleases = args.includePrereleases === true;
    const versions = versionsOf(name);
    return {
      chart,
      versions: prereleases ? versions : versions.filter(v => !isPrerelease(v)),
      latestStable: versions.find(v => !isPrerelease(v)),
      prereleases,
      ignoredTags: 1,
    };
  }

  getChartDefaultValues(args: Record<string, unknown>) {
    const { chart, version, files } = this.chartFiles('values.yaml', args);
    return files.values === undefined
      ? {
          chart,
          version,
          hasValues: false,
          values: '',
          note: 'the chart ships no values.yaml: it has no default values',
        }
      : { chart, version, hasValues: true, values: files.values };
  }

  getChartValuesSchema(args: Record<string, unknown>) {
    const { chart, version, files } = this.chartFiles(
      'values.schema.json',
      args,
    );
    if (!files.schema) {
      return {
        chart,
        version,
        hasSchema: false,
        compiles: false,
        note: 'the chart ships no values.schema.json: Helm validates its values against no schema',
      };
    }
    return {
      chart,
      version,
      hasSchema: true,
      schema: files.schema,
      ...(files.refs && { refs: files.refs }),
      compiles: !files.compileError,
      ...(files.compileError && {
        note: `the schema does not compile, so deploy_app refuses this version: ${files.compileError}`,
      }),
    };
  }

  /** A chart version's files; the first read of a flaky chart's file fails. */
  private chartFiles(
    file: string,
    args: Record<string, unknown>,
  ): { chart: string; version: string; files: FixtureChartFiles } {
    const chart = String(args.chart ?? '');
    const version = String(args.version ?? '');
    const { registry, name } = this.allowed(chart);
    const files = chartValuesFilesOf(name, version);
    const read = `${file} ${chart} ${version}`;
    if (files.failsOnce && !this.failedOnce.has(read)) {
      this.failedOnce.add(read);
      throw refusal(
        `pull ${chart}:${version}: ${registry} answered 503 service unavailable`,
      );
    }
    return { chart, version, files };
  }

  deployApp(
    installation: string,
    args: DeployAppArgs,
    dryRunForced = false,
  ): AppWriteResult {
    const clusterName = String(args.cluster ?? '');
    const chart = String(args.chart ?? '');
    const mode = args.mode === 'commit' ? 'commit' : 'apply';
    const dryRun = dryRunForced || args.dryRun === true;
    const { registry, name: chartName } = this.allowed(chart);

    const cluster = this.data.clusters.find(
      c =>
        c.installation === installation &&
        c.kind === 'workload' &&
        c.name === clusterName,
    );
    if (!cluster) {
      throw refusal(
        `cluster ${clusterName} not found in ${installation}: deploy_app deploys to a workload cluster you can see`,
      );
    }
    const namespace = fixtureClusterNamespaceOf(cluster);
    const release = String(args.name || `${clusterName}-${chartName}`);
    if (this.taken.has(`${installation}/${namespace}/${release}`)) {
      throw refusal(
        `app deployment ${release} already exists in ${namespace}: choose another name, or edit it`,
      );
    }
    const targetNamespace = String(args.targetNamespace ?? '');
    if (!targetNamespace) {
      throw refusal('targetNamespace is required for a new app deployment');
    }
    const policy = String(args.upgradePolicy ?? 'none');
    if (
      policy === 'none' &&
      (args.semverFilter !== undefined || args.includePrereleases === true)
    ) {
      throw refusal(
        'semverFilter and includePrereleases need an upgrade policy other than none: a pinned version does not follow tags',
      );
    }
    const values = valuesOf(args.values);
    const secretValues = valuesOf(args.secretValues);
    const hasSecretValues = Object.keys(secretValues).length > 0;
    const files = chartValuesFilesOf(chartName, String(args.version ?? ''));
    const schemaRefusal = schemaRefusalOf(files, values, secretValues);
    if (schemaRefusal) {
      throw refusal(`${chart}: ${schemaRefusal}`);
    }
    const credentials = Boolean(args.registryUsername && args.registryPassword);
    if (registry === FIXTURE_PRIVATE_REGISTRY && !credentials) {
      throw refusal(
        `chart ${chart}: ${registry} answered 401 unauthorized: give registryUsername and registryPassword for Flux to pull it`,
      );
    }
    const repository = cluster.gitOpsRepository
      ? `example/${cluster.gitOpsRepository}`
      : undefined;
    if (mode === 'commit' && !repository) {
      throw refusal(
        `Cluster ${clusterName}: no Flux Kustomization reconciles its organization — commit mode needs the repository that owns it`,
      );
    }

    const version = String(args.version ?? '');
    const versions = versionsOf(chartName);
    const semver = semverOf(policy, version, args.range);
    const resolves = semver
      ? (versions.find(
          v => args.includePrereleases === true || !isPrerelease(v),
        ) ?? versions[0])
      : version;
    // A Secret goes into the pull request in mode commit, encrypted.
    const secretAction = mode === 'commit' ? 'pull-request' : 'written';
    const app: AppDeploymentInfo = {
      release,
      namespace,
      chart,
      ...(version && { version }),
      upgradePolicy: policy,
      ...(semver ? { semver } : { tag: version }),
      ...(args.semverFilter !== undefined && {
        semverFilter: String(args.semverFilter),
      }),
      resolves,
      targetNamespace,
      valuesSecret: hasSecretValues ? secretAction : 'none',
      pullSecret: credentials ? secretAction : 'none',
      schemaChecked: Boolean(files.schema),
    };
    const manifests = this.manifests(app, {
      clusterName,
      values,
      hasSecretValues,
      credentials,
    });
    const objects: ObjectAction[] = manifests.map(manifest => ({
      apiVersion: String(manifest.apiVersion),
      kind: String(manifest.kind),
      name: String(manifest.metadata?.name),
      namespace,
      action: dryRun ? 'would-create' : 'created',
    }));
    const result: AppWriteResult = {
      cluster: clusterName,
      namespace,
      pool: '',
      mode,
      dryRun,
      objects: mode === 'commit' ? [] : objects,
      manifests,
      app,
    };
    if (mode === 'commit') {
      result.commit = this.commit(installation, cluster.organization, {
        clusterName,
        release,
        repository: repository!,
        dryRun,
        files: manifests,
      });
    }
    if (!dryRun) {
      this.taken.add(`${installation}/${namespace}/${release}`);
      if (mode === 'apply') {
        this.apply(installation, manifests);
      }
    }
    return result;
  }

  /** The deployments applied in an installation, as its Kubernetes API lists them. */
  kubernetesObjectsOf(installation: string): readonly KubeObjectInterface[] {
    return this.applied.get(installation) ?? NONE;
  }

  /** The chart's parts, or cluster-manager's refusal of a registry not allowed. */
  private allowed(chart: string) {
    const parsed = parseChart(chart);
    if (!FIXTURE_ALLOWED_REGISTRIES.includes(parsed.registry)) {
      throw refusal(
        `registry ${parsed.registry} is not on this cluster-manager's allow list (${FIXTURE_ALLOWED_REGISTRIES.join(', ')})`,
      );
    }
    return parsed;
  }

  private apply(installation: string, manifests: Manifest[]) {
    const now = new Date().toISOString();
    const objects = manifests
      .filter(manifest => manifest.kind !== 'Secret')
      .map((manifest): KubeObjectInterface => ({
        ...(manifest as KubeObjectInterface),
        metadata: {
          ...manifest.metadata,
          uid: `${installation}-${manifest.kind}-${manifest.metadata?.namespace}-${manifest.metadata?.name}`,
          creationTimestamp: now,
        },
        status: {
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
      }));
    this.applied.set(installation, [
      ...this.kubernetesObjectsOf(installation),
      ...objects,
    ]);
  }

  private commit(
    installation: string,
    organization: string,
    {
      clusterName,
      release,
      repository,
      dryRun,
      files,
    }: {
      clusterName: string;
      release: string;
      repository: string;
      dryRun: boolean;
      files: Manifest[];
    },
  ): GitOpsCommit {
    const directory = `management-clusters/${installation}/organizations/${organization}/workload-clusters/${clusterName}/apps/${release}`;
    const commit: GitOpsCommit = {
      repository,
      base: 'main',
      directory,
      kustomization: `flux-giantswarm/${installation}-gitops`,
      prune: true,
      branch: `cluster-manager/deploy-${release}_f1x7`,
      files: [
        ...files.map(manifest => ({
          path: `${directory}/${String(manifest.kind).toLowerCase()}.yaml`,
          action: 'create' as const,
        })),
        { path: `${directory}/kustomization.yaml`, action: 'create' as const },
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
    app: AppDeploymentInfo,
    {
      clusterName,
      values,
      hasSecretValues,
      credentials,
    }: {
      clusterName: string;
      values: Record<string, unknown>;
      hasSecretValues: boolean;
      credentials: boolean;
    },
  ): Manifest[] {
    const { release, namespace } = app;
    const hasValues = Object.keys(values).length > 0;
    const manifests: Manifest[] = [
      {
        apiVersion: 'source.toolkit.fluxcd.io/v1',
        kind: 'OCIRepository',
        metadata: { name: release, namespace },
        spec: {
          interval: '10m',
          url: app.chart,
          ref: app.semver
            ? {
                semver: app.semver,
                ...(app.semverFilter && { semverFilter: app.semverFilter }),
              }
            : { tag: app.tag },
          ...(credentials && { secretRef: { name: `${release}-pull` } }),
        },
      },
      {
        apiVersion: 'helm.toolkit.fluxcd.io/v2',
        kind: 'HelmRelease',
        metadata: {
          name: release,
          namespace,
          labels: { 'giantswarm.io/cluster': clusterName },
        },
        spec: {
          interval: '10m',
          chartRef: { kind: 'OCIRepository', name: release },
          releaseName: release,
          targetNamespace: app.targetNamespace,
          install: { createNamespace: true },
          kubeConfig: {
            secretRef: { name: `${clusterName}-kubeconfig` },
          },
          ...(hasSecretValues && {
            valuesFrom: [{ kind: 'Secret', name: `${release}-values` }],
          }),
          ...(hasValues && { values }),
        },
      },
    ];
    // A Secret shows its keys only, as cluster-manager's manifests do.
    if (hasSecretValues) {
      manifests.push({
        apiVersion: 'v1',
        kind: 'Secret',
        metadata: { name: `${release}-values`, namespace },
        stringData: { 'values.yaml': '<hidden>' },
      });
    }
    if (credentials) {
      manifests.push({
        apiVersion: 'v1',
        kind: 'Secret',
        metadata: { name: `${release}-pull`, namespace },
        type: 'kubernetes.io/dockerconfigjson',
        stringData: { '.dockerconfigjson': '<hidden>' },
      });
    }
    return manifests;
  }
}

/** The values given as an object or as YAML text, which is read as YAML 1.1, as cluster-manager does. */
function valuesOf(given: unknown): Record<string, unknown> {
  const values =
    typeof given === 'string' ? load(given, { schema: YAML11_SCHEMA }) : given;
  return (values as Record<string, unknown> | null | undefined) ?? {};
}

/** The range an upgrade policy follows from a version, as cluster-manager writes it. */
function semverOf(
  policy: string,
  version: string,
  range: unknown,
): string | undefined {
  if (policy === 'custom') {
    return String(range ?? '');
  }
  const [major, minor] = version.split('.');
  switch (policy) {
    case 'patch':
      return `>=${version} <${major}.${Number(minor) + 1}.0`;
    case 'minor':
      return `>=${version} <${Number(major) + 1}.0.0`;
    case 'major':
      return `>=${version}`;
    default:
      return undefined;
  }
}

let shared: AppDeploymentFixtureState | undefined;
onFixtureScenarioReset(() => {
  shared = undefined;
});

/** The state every fixture handler of app deployments shares, from the page's data set. */
export function appDeploymentFixtureState(): AppDeploymentFixtureState {
  shared ??= new AppDeploymentFixtureState(fixtureDataSet());
  return shared;
}

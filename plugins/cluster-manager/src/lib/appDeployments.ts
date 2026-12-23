/**
 * App deployments: a catalog chart deployed to a workload cluster through
 * cluster-manager (0.41+), as the Software section's Deploy flow sends and
 * reads them. The tools: `list_chart_versions`, `get_chart_default_values` and
 * `get_chart_values_schema` read a chart of a registry on cluster-manager's
 * allow list;
 * `check_app_deployment` is `deploy_app`'s dry run, a tool of its own so
 * muster does not ask the person for it; `deploy_app` writes, after the
 * person approved it where muster asks (giantswarm/giantswarm#40048).
 */

import { parseChartRef } from '@giantswarm/backstage-plugin-gs-common';

import {
  CLUSTER_MANAGER_TOOLS,
  offersTool,
  type ClusterManagerInfo,
  type ClusterWriteResult,
} from './clusterManager';
import { loadHelmYaml, SelfReferenceError, yamlErrorPlace } from './helmYaml';

/** `list_chart_versions`: the chart's tags that are a strict semantic version, newest first. */
export type ChartVersions = {
  chart: string;
  versions: string[];
  /** The newest version without a pre-release part. */
  latestStable?: string;
  /** Whether pre-releases were asked for. */
  prereleases: boolean;
  /** Tags that are no version (`latest`, `v1.2.3`). */
  ignoredTags?: number;
};

/** `get_chart_default_values`: the chart version's `values.yaml`, comments kept. */
export type ChartDefaultValues = {
  chart: string;
  version: string;
  hasValues: boolean;
  values: string;
  note?: string;
};

/**
 * `get_chart_values_schema`: the chart version's `values.schema.json` as
 * shipped, not bundled.
 */
export type ChartValuesSchema = {
  chart: string;
  version: string;
  hasSchema: boolean;
  schema?: unknown;
  /** The chart's other files the schema references, by their path in the chart. */
  refs?: Record<string, unknown>;
  /**
   * Whether the schema compiles with its references resolved inside the
   * chart. Where it does not (a reference out of the archive), `note` says
   * why and `deploy_app` refuses the version.
   */
  compiles: boolean;
  note?: string;
};

/** How a deployment follows new chart versions: `deploy_app`'s `upgradePolicy`. */
export type UpgradePolicy = 'none' | 'patch' | 'minor' | 'major' | 'custom';

/** The upgrade policies the Version step offers, in its order, with their labels. */
export const UPGRADE_POLICY_LABELS: Record<
  Exclude<UpgradePolicy, 'custom'>,
  string
> = {
  none: 'No automatic upgrades',
  patch: 'Patch upgrades',
  minor: 'Minor and patch upgrades',
  major: 'Major, minor and patch upgrades',
};

/** What the Deploy flow sends to `check_app_deployment` and `deploy_app`. */
export type DeployAppInput = {
  cluster: string;
  /** The cluster's org namespace; cluster-manager finds it when absent. */
  namespace?: string;
  /** The release name; cluster-manager's default is `<cluster>-<chart>`. */
  name?: string;
  /** `oci://<registry>/<repository>`. */
  chart: string;
  /** The pinned tag, or the floor of a range; not taken with `custom`. */
  version?: string;
  upgradePolicy?: UpgradePolicy;
  range?: string;
  semverFilter?: string;
  includePrereleases?: boolean;
  /** The namespace in the cluster the chart installs into. */
  targetNamespace?: string;
  /**
   * The chart's values as the person's YAML text. cluster-manager parses it
   * as Helm does (YAML 1.1: `0644` is octal, `no` is false, `<<` merges);
   * parsed here, those values would arrive changed.
   */
  values?: string;
  /**
   * Values for the deployment's values Secret, as the person's YAML text like
   * `values`, which wins where both set one: write-only.
   */
  secretValues?: string;
  /** Flux's pull credential for a chart from a private registry: write-only. */
  registryUsername?: string;
  registryPassword?: string;
};

/** `deploy_app`'s account of the deployment: what it wrote, never a Secret's content. */
export type AppDeploymentInfo = {
  release: string;
  namespace: string;
  chart: string;
  version?: string;
  upgradePolicy: UpgradePolicy | string;
  tag?: string;
  semver?: string;
  semverFilter?: string;
  /** The version Flux installs now. */
  resolves: string;
  targetNamespace: string;
  /** What happens to the values Secret and the pull Secret. */
  valuesSecret: 'written' | 'kept' | 'none' | 'pull-request' | string;
  pullSecret: 'written' | 'kept' | 'none' | 'pull-request' | string;
  adopted?: boolean;
  /** False for a chart that ships no values schema: nothing was checked. */
  schemaChecked: boolean;
};

/** `check_app_deployment` and `deploy_app`: the write's answer. */
export type AppWriteResult = ClusterWriteResult & { app?: AppDeploymentInfo };

/** The tag an entity's deployable charts are marked with. */
export const DEPLOYABLE_TAG = 'helmchart-deployable';

/** The annotation that names an entity's charts, comma-separated. */
export const HELM_CHARTS_ANNOTATION = 'giantswarm.io/helmcharts';

/** A chart an entity names, as the Deploy flow deploys it. */
export type DeployableChart = {
  /** The annotation's reference, `<registry>/<repository>`. */
  ref: string;
  /** `oci://<registry>/<repository>`, as cluster-manager takes it. */
  url: string;
  registry: string;
  /** The chart's name, the repository's last part. */
  name: string;
};

/** A chart reference of the annotation as the Deploy flow deploys it. */
export function deployableChartOf(reference: string): DeployableChart {
  const ref = reference.trim().replace(/^oci:\/\//, '');
  const { registry, name } = parseChartRef(ref);
  return { ref, url: `oci://${ref}`, registry, name };
}

/** The minimum of a catalog entity the Deploy flow reads. */
export type DeployableEntity = {
  metadata: {
    name: string;
    title?: string;
    tags?: string[];
    annotations?: Record<string, string>;
  };
};

/**
 * The charts an entity can be deployed with: those its `giantswarm.io/helmcharts`
 * annotation names, each once, when it is tagged `helmchart-deployable`;
 * none otherwise. The same rule as the classic catalog's Deploy card.
 */
export function deployableChartsOf(
  entity: DeployableEntity,
): DeployableChart[] {
  if (!(entity.metadata.tags ?? []).includes(DEPLOYABLE_TAG)) {
    return [];
  }
  const annotation = entity.metadata.annotations?.[HELM_CHARTS_ANNOTATION];
  const refs = (annotation ?? '')
    .split(',')
    .map(ref => ref.trim())
    .filter(Boolean);
  const seen = new Set<string>();
  return refs.map(deployableChartOf).filter(chart => {
    if (seen.has(chart.url)) {
      return false;
    }
    seen.add(chart.url);
    return true;
  });
}

/** Whether an installation's cluster-manager deploys apps (0.41+). */
export function offersAppDeployment(
  info: Pick<ClusterManagerInfo, 'tools'> | undefined,
): boolean {
  return (
    offersTool(info, CLUSTER_MANAGER_TOOLS.deployApp) &&
    offersTool(info, CLUSTER_MANAGER_TOOLS.listChartVersions)
  );
}

/**
 * Whether cluster-manager refused a chart because its registry is not on its
 * allow list: the Deploy flow does not offer the installation then.
 */
export function isRegistryNotAllowed(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /allow list/i.test(message);
}

/**
 * A release name `deploy_app` takes: a DNS label of at most 53 characters
 * (Helm's limit for a release name).
 */
export const RELEASE_NAME_PATTERN = /^[a-z0-9]([-a-z0-9]{0,51}[a-z0-9])?$/;

/** A Kubernetes namespace name: a DNS label of at most 63 characters. */
export const NAMESPACE_PATTERN = /^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$/;

/** The name preselected for a deployment: `<cluster>-<chart>`, as cluster-manager names it. */
export function defaultReleaseName(cluster: string, chart: string): string {
  return `${cluster}-${chart}`;
}

/** Why a release name cannot be used; `undefined` when it can, or is empty. */
export function releaseNameProblem(name: string): string | undefined {
  if (!name) {
    return undefined;
  }
  return RELEASE_NAME_PATTERN.test(name)
    ? undefined
    : 'Use at most 53 lowercase letters, digits and dashes, starting and ending with a letter or digit.';
}

/** Why a namespace name cannot be used; `undefined` when it can, or is empty. */
export function namespaceProblem(name: string): string | undefined {
  if (!name) {
    return undefined;
  }
  return NAMESPACE_PATTERN.test(name)
    ? undefined
    : 'Use at most 63 lowercase letters, digits and dashes, starting and ending with a letter or digit.';
}

/** Whether a version is a pre-release (SemVer 2.0.0 §9: a part after `-`). */
export function isPrerelease(version: string): boolean {
  return /^\d+\.\d+\.\d+-/.test(version);
}

/** The version settings of the Version step, as the person chose them. */
export type VersionSettings = {
  version: string;
  upgradePolicy: Exclude<UpgradePolicy, 'custom'>;
  includePrereleases: boolean;
  /** Advanced: a range of the person's, which replaces the policy. */
  range: string;
  /** Advanced: a regular expression on the tags a range picks from. */
  semverFilter: string;
};

/**
 * The version arguments `deploy_app` takes for the settings: a pinned tag,
 * a policy's range from the version, or the person's own range. A filter
 * or pre-releases go only with a range, as cluster-manager refuses them
 * with a pinned tag.
 */
export function versionArgumentsOf(
  settings: VersionSettings,
): Pick<
  DeployAppInput,
  'version' | 'upgradePolicy' | 'range' | 'semverFilter' | 'includePrereleases'
> {
  const range = settings.range.trim();
  const filter = settings.semverFilter.trim();
  if (range) {
    return {
      upgradePolicy: 'custom',
      range,
      ...(filter && { semverFilter: filter }),
      ...(settings.includePrereleases && { includePrereleases: true }),
    };
  }
  if (settings.upgradePolicy === 'none') {
    return { version: settings.version, upgradePolicy: 'none' };
  }
  return {
    version: settings.version,
    upgradePolicy: settings.upgradePolicy,
    ...(filter && { semverFilter: filter }),
    ...(settings.includePrereleases && { includePrereleases: true }),
  };
}

/** Why the version settings cannot be sent; `undefined` when they can. */
export function versionSettingsProblem(
  settings: VersionSettings,
): string | undefined {
  if (!settings.range.trim() && !settings.version) {
    return 'Choose a version.';
  }
  if (
    settings.semverFilter.trim() &&
    !settings.range.trim() &&
    settings.upgradePolicy === 'none'
  ) {
    return 'A tag filter narrows automatic upgrades: choose automatic upgrades or a version range, or clear the filter.';
  }
  // Whether the filter is an expression is cluster-manager's to say, in the
  // dry run: Flux reads it as Go's RE2, which JavaScript cannot check.
  return undefined;
}

/** An editor's values: as `deploy_app` takes them, parsed, or why they cannot be. */
export type CheckedValues = {
  /** The text as written; none where it holds no value. */
  values?: string;
  /** What the text says, for the check against the chart's schema only. */
  parsed: Record<string, unknown>;
  problem?: string;
};

/**
 * A values editor's text as `deploy_app` takes it: as written, none where it
 * holds no value, or why it is no YAML mapping. Only checked here, as Helm
 * reads values (`loadHelmYaml`), never sent parsed. A problem of `secret`
 * values names its place alone: the parser's message quotes the text.
 */
export function checkAppValues(
  text: string,
  { secret = false }: { secret?: boolean } = {},
): CheckedValues {
  const what = secret ? 'The secret values' : 'The values';
  // Comments only, a hint such as `# replicaCount: 2`: no values. js-yaml
  // refuses a document without content.
  const content = text
    .split('\n')
    .some(line => line.trim() !== '' && !line.trim().startsWith('#'));
  if (!content) {
    return { parsed: {} };
  }
  try {
    const parsed = loadHelmYaml(text);
    if (parsed === null || parsed === undefined) {
      return { parsed: {} };
    }
    if (typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {
        parsed: {},
        problem: `${what} must be a mapping (key: value).`,
      };
    }
    return { values: text, parsed: parsed as Record<string, unknown> };
  } catch (error) {
    if (error instanceof SelfReferenceError) {
      return {
        parsed: {},
        problem: `${what} refer to themselves: an alias (*name) stands inside the anchor (&name) it names. They cannot be used like this.`,
      };
    }
    return {
      parsed: {},
      problem: secret
        ? `${what} are no valid YAML${yamlErrorPlace(error)}.`
        : `${what} are no valid YAML: ${(error as Error).message}`,
    };
  }
}

/** How the review names what Flux installs: the pinned version, or the range and what it picks now. */
export function describeVersion(app: AppDeploymentInfo): string {
  if (app.semver) {
    return `${app.semver}${app.semverFilter ? ` (tags matching ${app.semverFilter})` : ''}, ${app.resolves} for now`;
  }
  return app.resolves || app.tag || app.version || '';
}

/**
 * Why no environment deploys a chart, once every one of them answered: their
 * cluster-manager deploys no apps, or does not take the chart's registry.
 */
export function chartNotOfferedReason(chart: DeployableChart): string {
  return `None of your environments deploys ${chart.ref}: their cluster-manager deploys no apps, or does not allow charts from ${chart.registry}.`;
}

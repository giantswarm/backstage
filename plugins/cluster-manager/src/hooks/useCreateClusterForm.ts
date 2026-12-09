import { useEffect, useMemo, useRef, useState } from 'react';
import { load } from 'js-yaml';
import {
  AWSClusterRoleIdentity,
  Organization,
  useResources,
} from '@giantswarm/backstage-plugin-kubernetes-react';
import {
  useFieldValidation,
  useOpenGeneration,
  useSelectFieldError,
} from '@giantswarm/backstage-plugin-ui-react';

import {
  useClusterManagerInfo,
  useClusterReleases,
  useClusterWrite,
  useManagedClusters,
} from './useClusterManager';
import {
  CLUSTER_MANAGER_TOOLS,
  isValidClusterName,
  offersCommit,
  type ClusterRelease,
  type ClusterWriteResult,
  type CreateClusterInput,
  type WriteMode,
} from '../lib/clusterManager';
import {
  judgeModes,
  notConnectedOf,
  preferredMode,
  previewOf,
  type ModeVerdicts,
} from '../lib/clusterWrites';

/** The providers whose cloud identity is an `AWSClusterRoleIdentity`. */
const AWS_IDENTITY_PROVIDERS = ['aws', 'eks'];

/** The identity choice that leaves it to the chart. */
export const CHART_DEFAULT = '';

/** The release preselected: the newest one `create_cluster` offers on the line. */
export function defaultRelease(
  releases: ClusterRelease[],
  provider: string | undefined,
): string | undefined {
  return releases.find(
    release => release.provider === provider && release.offered,
  )?.version;
}

/** Why the name cannot be used; `undefined` when it can, or is still empty. */
export function clusterNameProblem(
  name: string,
  taken: string[],
): string | undefined {
  if (!name) {
    return undefined;
  }
  if (!isValidClusterName(name)) {
    return 'Use at most 20 lowercase letters, digits and dashes, starting with a letter.';
  }
  return taken.includes(name)
    ? `A cluster named ${name} already exists on this installation.`
    : undefined;
}

/** The values editor's YAML as the object `create_cluster` takes, or why it is not one. */
export function parseValues(text: string): {
  values?: Record<string, unknown>;
  problem?: string;
} {
  if (!text.trim()) {
    return {};
  }
  try {
    const parsed = load(text);
    if (parsed === null || parsed === undefined) {
      return {};
    }
    if (typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { problem: 'Values are a YAML mapping (key: value).' };
    }
    return { values: parsed as Record<string, unknown> };
  } catch (error) {
    return { problem: (error as Error).message };
  }
}

/** Why no provider is in effect: no installation yet, still reading, unreadable, or none offered. */
function providerProblem(
  target: string | undefined,
  releases: {
    isLoading: boolean;
    error?: unknown;
  },
): string {
  if (!target) {
    return 'Choose an environment first.';
  }
  if (releases.isLoading) {
    return 'Wait until the providers are read, then choose one.';
  }
  if (releases.error) {
    return 'The providers could not be read; see the warning above.';
  }
  return 'This installation offers no provider to create a cluster with.';
}

/**
 * The create-cluster form and its review, shared by the classic Clusters
 * page's dialog and the Platform section's page: the fields, each field's
 * problem (the `forms` skill), the dry runs of both modes (`judgeModes`) and
 * the write. `isActive` false (a closed dialog) clears it all.
 */
export function useCreateClusterForm({
  installations,
  isActive,
  chooseInstallation = false,
}: {
  /** The installations whose cluster-manager offers `create_cluster`. */
  installations: string[];
  isActive: boolean;
  /**
   * The person picks the installation, even of one: none is preselected
   * (the Platform section's Environment). Otherwise the first is.
   */
  chooseInstallation?: boolean;
}) {
  const [installation, setInstallationState] = useState<string>();
  const [provider, setProviderState] = useState<string>();
  const [release, setRelease] = useState<string>();
  const [organization, setOrganization] = useState<string>();
  const [name, setName] = useState('');
  const [identity, setIdentity] = useState(CHART_DEFAULT);
  const [description, setDescription] = useState('');
  const [valuesText, setValuesText] = useState('');
  const [verdicts, setVerdicts] = useState<ModeVerdicts>();
  // The input the verdicts are about: what Deploy and Commit send, whatever
  // the fields say since.
  const [reviewed, setReviewed] = useState<CreateClusterInput>();
  const [mode, setMode] = useState<WriteMode>();
  const [judging, setJudging] = useState(false);
  const [applied, setApplied] = useState<ClusterWriteResult>();
  const [committed, setCommitted] = useState<ClusterWriteResult>();

  const target =
    installation ?? (chooseInstallation ? undefined : installations[0]);
  const { info } = useClusterManagerInfo(target);
  const releases = useClusterReleases(target);
  const clusters = useManagedClusters(target);
  const write = useClusterWrite(target);
  const startAnswer = useOpenGeneration(isActive);
  const organizations = useResources(target ?? [], Organization, undefined, {
    enabled: Boolean(target) && isActive,
  });
  // The provider line in effect: the person's choice, else the first line
  // `list_releases` offers, which the form shows preselected.
  const line = provider ?? releases.providers[0];
  const awsIdentity = AWS_IDENTITY_PROVIDERS.includes(line ?? '');
  const identities = useResources(
    target ?? [],
    AWSClusterRoleIdentity,
    undefined,
    { enabled: Boolean(target) && isActive && awsIdentity },
  );

  const chosenRelease = release ?? defaultRelease(releases.releases, line);
  // Only what `create_cluster` creates: the others are not a choice.
  const lineReleases = releases.releases.filter(
    candidate => candidate.provider === line && candidate.offered,
  );
  const organizationNames = useMemo(
    () => organizations.resources.map(org => org.getName()).sort(),
    [organizations.resources],
  );
  const identityNames = useMemo(
    () => identities.resources.map(id => id.getName()).sort(),
    [identities.resources],
  );
  const nameProblem = clusterNameProblem(
    name,
    clusters.clusters.map(cluster => cluster.name),
  );
  const parsedValues = parseValues(valuesText);
  // Each field's problem, shown once the person leaves it or presses Review.
  const errors = {
    installation: target ? undefined : 'Choose an environment.',
    provider: line ? undefined : providerProblem(target, releases),
    organization: organization ? undefined : 'Choose an organization.',
    name: name ? nameProblem : 'Enter a name for the cluster.',
    values: parsedValues.problem,
  };
  const scope = useRef<HTMLDivElement>(null);
  const validation = useFieldValidation(scope, { isOpen: isActive });
  const installationError = useSelectFieldError(
    validation.errorFor('installation', errors.installation),
  );
  const providerError = useSelectFieldError(
    validation.errorFor('provider', errors.provider),
  );
  const organizationError = useSelectFieldError(
    validation.errorFor('organization', errors.organization),
  );

  useEffect(() => {
    if (!isActive) {
      setInstallationState(undefined);
      setProviderState(undefined);
      setRelease(undefined);
      setOrganization(undefined);
      setName('');
      setIdentity(CHART_DEFAULT);
      setDescription('');
      setValuesText('');
      setVerdicts(undefined);
      setReviewed(undefined);
      setJudging(false);
      setMode(undefined);
      setApplied(undefined);
      setCommitted(undefined);
      write.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isActive]);

  /** Another installation: what it offers differs, so its choices start over. */
  const setInstallation = (next: string) => {
    setInstallationState(next);
    setProviderState(undefined);
    setRelease(undefined);
    setOrganization(undefined);
    setIdentity(CHART_DEFAULT);
  };

  /** Another provider line: its releases and identities differ. */
  const setProvider = (next: string) => {
    setProviderState(next);
    setRelease(undefined);
    setIdentity(CHART_DEFAULT);
  };

  const input: CreateClusterInput | undefined =
    target &&
    line &&
    organization &&
    name &&
    !nameProblem &&
    !parsedValues.problem
      ? {
          organization,
          name,
          provider: line,
          release: chosenRelease,
          identity: identity.trim() || undefined,
          description: description.trim() || undefined,
          values: parsedValues.values,
        }
      : undefined;

  /** The dry runs of the form as it stands, one per mode offered. */
  const judge = async (judged: CreateClusterInput): Promise<boolean> => {
    setJudging(true);
    // A new review is about another cluster: an earlier write's outcome goes.
    setApplied(undefined);
    setCommitted(undefined);
    const isCurrent = startAnswer();
    try {
      const answers = await judgeModes(
        dryRunMode => write.create(judged, { mode: dryRunMode, dryRun: true }),
        offersCommit(info, CLUSTER_MANAGER_TOOLS.createCluster),
      );
      if (!isCurrent()) {
        return false;
      }
      write.reset();
      setVerdicts(answers);
      setReviewed(judged);
      setMode(preferredMode(answers));
      return true;
    } finally {
      if (isCurrent()) {
        setJudging(false);
      }
    }
  };

  /**
   * Review: every field's problem shown, or the dry runs asked. True once the
   * review's answers are in.
   */
  const review = async (): Promise<boolean> => {
    if (judging) {
      return false;
    }
    if (!input) {
      validation.reveal();
      return false;
    }
    return judge(input);
  };

  /**
   * Deploy or Commit, and Continue after a partial Deploy: the same call, of
   * the input the review's dry runs checked. The result, or `undefined` where
   * cluster-manager refused (`write.failure`).
   */
  const submit = async (): Promise<ClusterWriteResult | undefined> => {
    if (!reviewed || !mode) {
      return undefined;
    }
    try {
      const result = await write.create(reviewed, { mode });
      if (mode === 'commit') {
        setCommitted(result);
      } else {
        setApplied(result);
      }
      return result;
    } catch {
      // Shown from `write.failure`.
      return undefined;
    }
  };

  /**
   * Back from the review to the form, which keeps what was typed: the review
   * and an earlier write's outcome go, so the form can create another.
   */
  const backToForm = () => {
    setVerdicts(undefined);
    setReviewed(undefined);
    setApplied(undefined);
    setCommitted(undefined);
    write.reset();
  };

  /** Signed in to cluster-manager: refused dry runs ask again. */
  const onSignedIn = () => {
    write.reset();
    if (reviewed && notConnectedOf(verdicts)) {
      void judge(reviewed);
    }
  };

  const notConnected =
    write.failure?.kind === 'not-connected'
      ? write.failure
      : notConnectedOf(verdicts);

  return {
    installations,
    target,
    setInstallation,
    line,
    setProvider,
    chosenRelease,
    setRelease,
    organization,
    setOrganization,
    name,
    setName,
    identity,
    setIdentity,
    description,
    setDescription,
    valuesText,
    setValuesText,
    releases,
    lineReleases,
    organizations,
    organizationNames,
    identityNames,
    awsIdentity,
    errors,
    scope,
    validation,
    installationError,
    chooseInstallation,
    providerError,
    organizationError,
    input,
    reviewed,
    verdicts,
    mode,
    setMode,
    judging,
    applied,
    committed,
    write,
    review,
    submit,
    backToForm,
    onSignedIn,
    isReviewing: Boolean(verdicts),
    isDone: Boolean((applied && !applied.partial) || committed),
    isBusy: write.isBusy || judging,
    notConnected,
    preview: previewOf(verdicts),
    commitPreview:
      verdicts?.commit.state === 'ready'
        ? verdicts.commit.result.commit
        : undefined,
  };
}

export type CreateClusterForm = ReturnType<typeof useCreateClusterForm>;

import { useCallback, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTrackedMutation } from '@giantswarm/backstage-plugin-analytics-react';
import {
  MusterInputNotAcceptedError,
  useToolCallApproval,
  type MusterCallOptions,
} from '@giantswarm/backstage-plugin-muster-react';
import {
  useFieldValidation,
  useSelectFieldError,
} from '@giantswarm/backstage-plugin-ui-react';

import {
  CLUSTER_MANAGER_TOOLS,
  classifyNodePoolWriteFailure,
  offersCommit,
  offersTool,
  type ManagedCluster,
  type NodePoolWriteFailure,
  type WriteMode,
} from '../lib/clusterManager';
import {
  defaultReleaseName,
  namespaceProblem,
  checkAppValues,
  releaseNameProblem,
  versionArgumentsOf,
  versionSettingsProblem,
  type AppWriteResult,
  type DeployableChart,
  type DeployAppInput,
  type UpgradePolicy,
  type VersionSettings,
} from '../lib/appDeployments';
import {
  judgeModes,
  notConnectedOf,
  preferredMode,
  previewOf,
  type ModeVerdicts,
} from '../lib/clusterWrites';
import { musterClustersQueryKey } from '../lib/queryKeys';
import {
  useClusterManagerClient,
  useClusterManagerInfo,
  useManagedClusters,
} from './useClusterManager';
import {
  chartOfferOf,
  useAppDeploymentOffers,
  useChartVersions,
} from './useAppDeploymentOffer';

/** The Deploy flow's steps, in their order. */
export const DEPLOY_APP_STEPS = [
  'version',
  'cluster',
  'configuration',
  'review',
] as const;
export type DeployAppStep = (typeof DEPLOY_APP_STEPS)[number];

/** The Configuration step's tabs: the person's values, and the chart's files. */
export type ConfigurationTab = 'values' | 'defaults' | 'schema';

type Write = {
  input: DeployAppInput;
  mode: WriteMode;
  approvalPage?: MusterCallOptions['approvalPage'];
};

/**
 * The Deploy flow's state, kept above its steps while the person moves
 * between them: the chart and its version settings (Version), where it goes
 * (Cluster), its values (Configuration), and the dry runs of both modes and
 * the write (Review). The write waits for the person's approval where muster
 * asks for `deploy_app`: the approval shows inline (`writeApproval`), and
 * the flow stays on Review until the write ended (`isWriting`).
 */
export function useDeployAppForm({
  charts,
}: {
  /** The charts the entity deploys; the first one found deployed is preselected. */
  charts: DeployableChart[];
}) {
  const [chartUrl, setChartUrl] = useState<string>();
  // What belongs to the chart: chooseChart resets it.
  const [version, setVersion] = useState<string>();
  // The environment the versions are read from, kept while it deploys the
  // chart: they are the same everywhere, and another one answering later
  // would only read them again.
  const [versionsFrom, setVersionsFrom] = useState<string>();
  const [name, setNameState] = useState<string>();
  const [targetNamespace, setTargetNamespaceState] = useState<string>();
  const [registryUsername, setRegistryUsername] = useState('');
  const [registryPassword, setRegistryPassword] = useState('');
  const [secretValuesText, setSecretValuesText] = useState('');
  /**
   * A review's manifests were built with the secret values: from then on the
   * page does not show them any more. They are still sent.
   */
  const [secretValuesSealed, setSecretValuesSealed] = useState(false);
  const changeSecretValues = (text: string) => {
    setSecretValuesText(text);
    setSecretValuesSealed(false);
  };
  /**
   * The chart, chosen by the person or preselected. What belongs to the one
   * shown before goes with it, the registry credentials and the secret values
   * above all: they must never be sent to another chart's registry, nor
   * with another chart.
   */
  const chooseChart = (next: string) => {
    setChartUrl(next);
    if (next === (chartUrl ?? charts[0]?.url)) {
      return;
    }
    setVersion(undefined);
    setVersionsFrom(undefined);
    setNameState(undefined);
    setTargetNamespaceState(undefined);
    setRegistryUsername('');
    setRegistryPassword('');
    changeSecretValues('');
  };
  const offers = useAppDeploymentOffers(charts);
  // Preselected once: the first chart an environment is found to deploy. The
  // environments answer one by one, and a later answer must not change what
  // the person sees; from here on only they do.
  const firstOffered = offers.charts.find(
    o => o.installations.length > 0,
  )?.chart;
  if (!chartUrl && firstOffered) {
    chooseChart(firstOffered.url);
  }
  const chart =
    charts.find(c => c.url === chartUrl) ?? firstOffered ?? charts[0];
  const offer = chartOfferOf(offers, chart);

  // Version
  const [upgradePolicy, setUpgradePolicy] =
    useState<VersionSettings['upgradePolicy']>('none');
  const [includePrereleases, setIncludePrereleases] = useState(false);
  const [range, setRange] = useState('');
  const [semverFilter, setSemverFilter] = useState('');
  const versionsInstallation =
    versionsFrom && offer.installations.includes(versionsFrom)
      ? versionsFrom
      : offer.installations[0];
  if (versionsInstallation !== versionsFrom) {
    setVersionsFrom(versionsInstallation);
  }
  const versions = useChartVersions(
    versionsInstallation,
    chart,
    includePrereleases,
  );
  const versionList = versions.versions?.versions ?? [];
  const chosenVersion =
    version && versionList.includes(version)
      ? version
      : (versions.versions?.latestStable ?? versionList[0] ?? '');

  // Cluster
  const [installation, setInstallation] = useState<string>();
  const [clusterName, setClusterName] = useState<string>();
  /** The environment, chosen or preselected: a cluster belongs to one. */
  const chooseInstallation = (next: string) => {
    setInstallation(next);
    setClusterName(undefined);
  };
  // The only environment that deploys the chart is preselected, once all
  // have answered; of several, the person picks one. A choice stays, whatever
  // answers later.
  const target =
    installation && offer.installations.includes(installation)
      ? installation
      : undefined;
  if (!target && !offers.isLoading && offer.installations.length === 1) {
    chooseInstallation(offer.installations[0]);
  }
  const managed = useManagedClusters(target, 'environment');
  const workloadClusters = useMemo(
    () => managed.clusters.filter(c => !c.ownCluster),
    [managed.clusters],
  );
  const cluster: ManagedCluster | undefined = workloadClusters.find(
    c => c.name === clusterName,
  );
  const releaseName =
    name ??
    (cluster && chart ? defaultReleaseName(cluster.name, chart.name) : '');
  const namespace = targetNamespace ?? chart?.name ?? '';

  // Configuration. The values stay with a change of version, and are kept per
  // chart: another chart starts empty, and going back finds them again.
  const [valuesOf, setValuesOf] = useState<Record<string, string>>({});
  const valuesText = valuesOf[chart?.url ?? ''] ?? '';
  const setValuesText = (text: string) =>
    setValuesOf(all => ({ ...all, [chart?.url ?? '']: text }));
  /** Text typed for any chart: leaving the flow loses it. */
  const hasTypedValues = [...Object.values(valuesOf), secretValuesText].some(
    text => text !== '',
  );
  const checkedValues = checkAppValues(valuesText);
  const checkedSecretValues = checkAppValues(secretValuesText, {
    secret: true,
  });
  const [configurationTab, setConfigurationTab] =
    useState<ConfigurationTab>('values');

  // Review
  const { info } = useClusterManagerInfo(target);
  const client = useClusterManagerClient(target);
  const queryClient = useQueryClient();
  // The dry runs' approvals and the write's, each with its own queue: leaving
  // the step cancels the first, and the second keeps the flow on Review.
  const checkApproval = useToolCallApproval(target);
  const writeApproval = useToolCallApproval(target);
  const [verdicts, setVerdicts] = useState<ModeVerdicts>();
  const [reviewed, setReviewed] = useState<DeployAppInput>();
  const [mode, setMode] = useState<WriteMode>();
  const [judging, setJudging] = useState(false);
  const [applied, setApplied] = useState<AppWriteResult>();
  const [committed, setCommitted] = useState<AppWriteResult>();
  const [failure, setFailure] = useState<NodePoolWriteFailure>();
  /** The person withheld muster's approval of the write: nothing was written. */
  const [withheld, setWithheld] = useState(false);
  /**
   * The person withheld muster's approval of a dry run: nothing was checked
   * or written, and the review stopped there.
   */
  const [checkDeclined, setCheckDeclined] = useState(false);
  // Moves on with every change to the form: a dry run answered for an
  // earlier state of it is dropped.
  const generation = useRef(0);

  const settings: VersionSettings = {
    version: chosenVersion,
    upgradePolicy,
    includePrereleases,
    range,
    semverFilter,
  };
  let credentialsProblem: string | undefined;
  if (registryUsername && !registryPassword) {
    credentialsProblem =
      'Enter the password or token for this username, or clear the username.';
  } else if (registryPassword && !registryUsername) {
    credentialsProblem =
      'Enter the username this password or token belongs to, or clear it.';
  }

  const errors = {
    chart: chart ? undefined : 'This entity names no chart to deploy.',
    version:
      settings.range.trim() || settings.version
        ? undefined
        : 'Choose a version.',
    semverFilter: settings.semverFilter.trim()
      ? versionSettingsProblem(settings)
      : undefined,
    installation: target ? undefined : 'Choose an environment.',
    cluster: cluster ? undefined : 'Choose a workload cluster.',
    name: releaseName
      ? releaseNameProblem(releaseName)
      : 'Enter a name for the deployment.',
    namespace: namespace
      ? namespaceProblem(namespace)
      : 'Enter the namespace in the cluster the app installs into.',
    registry: credentialsProblem,
    values: checkedValues.problem,
    secretValues: checkedSecretValues.problem,
  };

  const scope = useRef<HTMLDivElement>(null);
  const validation = useFieldValidation(scope, { isOpen: true });
  // How often Next opened each folded section, as its field blocked it.
  const [opened, setOpened] = useState({
    advanced: 0,
    registry: 0,
    secretValues: 0,
  });
  /**
   * For the blocked button: every problem shown and the first one focused,
   * the folded section or the tab that holds one opened for it.
   */
  const reveal = () => {
    if (errors.values) {
      setConfigurationTab('values');
    }
    setOpened(({ advanced, registry, secretValues }) => ({
      advanced: errors.semverFilter ? advanced + 1 : advanced,
      registry: errors.registry ? registry + 1 : registry,
      secretValues: errors.secretValues ? secretValues + 1 : secretValues,
    }));
    validation.reveal();
  };
  const installationError = useSelectFieldError(
    validation.errorFor('installation', errors.installation),
  );
  const clusterError = useSelectFieldError(
    validation.errorFor('cluster', errors.cluster),
  );
  const versionError = useSelectFieldError(
    validation.errorFor('version', errors.version),
  );

  /** Whether a step's fields are complete, so the next one may open. */
  const stepComplete: Record<DeployAppStep, boolean> = {
    version: Boolean(chart) && !errors.version && !errors.semverFilter,
    cluster:
      !errors.installation &&
      !errors.cluster &&
      !errors.name &&
      !errors.namespace &&
      !errors.registry,
    configuration: !errors.values && !errors.secretValues,
    review: Boolean(verdicts),
  };

  /** The first step whose fields are not complete; `review` when all are. */
  const firstIncomplete: DeployAppStep =
    DEPLOY_APP_STEPS.find(step => step !== 'review' && !stepComplete[step]) ??
    'review';

  const input: DeployAppInput | undefined =
    chart && cluster && firstIncomplete === 'review'
      ? {
          cluster: cluster.name,
          namespace: cluster.namespace,
          name: releaseName,
          chart: chart.url,
          ...versionArgumentsOf(settings),
          targetNamespace: namespace,
          values: checkedValues.values,
          secretValues: checkedSecretValues.values,
          ...(registryUsername &&
            registryPassword && { registryUsername, registryPassword }),
        }
      : undefined;

  /**
   * The dry runs running are no longer wanted: their answers are dropped,
   * and the approvals they wait for are cancelled, so none shows later.
   */
  const cancelChecks = () => {
    generation.current += 1;
    setJudging(false);
    checkApproval.cancelAll();
  };

  /** Anything chosen since the review: it is no longer about the form. */
  const invalidateReview = () => {
    cancelChecks();
    setCheckDeclined(false);
    setVerdicts(undefined);
    setReviewed(undefined);
    setMode(undefined);
    setFailure(undefined);
    setWithheld(false);
  };
  const changed =
    <T>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      invalidateReview();
    };

  const checkTool = offersTool(info, CLUSTER_MANAGER_TOOLS.checkAppDeployment);
  const commitOffered = offersCommit(info, CLUSTER_MANAGER_TOOLS.deployApp);

  /**
   * The dry runs of the form as it stands, one per mode offered. Through
   * `deploy_app` (no check tool) muster asks for each, so they run one after
   * the other, Commit's first, and the person decides one request at a time.
   */
  const judge = async (judged: DeployAppInput): Promise<boolean> => {
    if (!client) {
      return false;
    }
    cancelChecks();
    const started = generation.current;
    const isCurrent = () => generation.current === started;
    const approvalPage = checkApproval.startApproval();
    setJudging(true);
    setApplied(undefined);
    setCommitted(undefined);
    setFailure(undefined);
    setWithheld(false);
    setCheckDeclined(false);
    try {
      let answers: ModeVerdicts;
      try {
        answers = await judgeModes(
          dryRunMode =>
            client.checkAppDeployment(judged, dryRunMode, {
              checkTool,
              approvalPage,
            }),
          commitOffered,
          {
            sequential: !checkTool,
            stopOn: error => error instanceof MusterInputNotAcceptedError,
          },
        );
      } catch (error) {
        // A check the person did not approve: no verdict, and no other.
        if (isCurrent() && error instanceof MusterInputNotAcceptedError) {
          setCheckDeclined(true);
        }
        return false;
      }
      if (!isCurrent()) {
        return false;
      }
      setVerdicts(answers);
      setReviewed(judged);
      setMode(preferredMode(answers));
      if (judged.secretValues && previewOf(answers)) {
        setSecretValuesSealed(true);
      }
      return true;
    } finally {
      if (isCurrent()) {
        setJudging(false);
      }
    }
  };

  const write = useTrackedMutation({
    // The input holds secrets. A mutation paused while the browser is offline
    // would be written to its storage with the query cache, and one that
    // ended would keep them in memory: neither happens to this one.
    networkMode: 'always',
    gcTime: 0,
    // Continue after a partial apply is the same call: the call that
    // completes the deployment reports it.
    event: (result: AppWriteResult, { mode: sent }: Write) =>
      result.partial
        ? null
        : { name: 'Software.appDeployed', attributes: { mode: sent } },
    mutationFn: ({ input: sent, mode: sentMode, approvalPage }: Write) => {
      if (!client) {
        throw new Error(
          'cluster-manager is not reachable: muster is not installed',
        );
      }
      return client.deployApp(sent, sentMode, approvalPage);
    },
    onMutate: () => {
      setFailure(undefined);
      setWithheld(false);
    },
    onSuccess: async () => {
      if (target) {
        await queryClient.invalidateQueries({
          queryKey: musterClustersQueryKey(target),
        });
      }
    },
    onError: (error: Error) => {
      if (error instanceof MusterInputNotAcceptedError) {
        setWithheld(true);
      } else {
        setFailure(classifyNodePoolWriteFailure(error));
      }
    },
  });
  const { mutateAsync } = write;
  const { startApproval: startWriteApproval } = writeApproval;

  /** Review: every field's problem shown, or the dry runs asked. */
  const review = async (): Promise<boolean> => {
    if (judging) {
      return false;
    }
    if (!input) {
      reveal();
      return false;
    }
    return judge(input);
  };

  /**
   * Deploy or Commit, and Continue after a partial Deploy: the input the dry
   * runs checked, in the chosen mode. The result, or `undefined` where it
   * did not happen (`failure`).
   */
  const submit = useCallback(async (): Promise<AppWriteResult | undefined> => {
    if (!reviewed || !mode) {
      return undefined;
    }
    try {
      const result = await mutateAsync({
        input: reviewed,
        mode,
        approvalPage: startWriteApproval(),
      });
      if (mode === 'commit') {
        setCommitted(result);
      } else {
        setApplied(result);
      }
      return result;
    } catch {
      return undefined;
    }
  }, [reviewed, mode, mutateAsync, startWriteApproval]);

  /** The dry runs of the review on screen, asked again. */
  const checkAgain = () => {
    if (reviewed) {
      void judge(reviewed);
    }
  };

  /** Signed in to cluster-manager: refused dry runs ask again. */
  const onSignedIn = () => {
    setFailure(undefined);
    if (notConnectedOf(verdicts)) {
      checkAgain();
    }
  };

  const chosen = mode && verdicts?.[mode];
  /** The dry run of the mode chosen; of either where none can be. */
  const preview = (
    chosen?.state === 'ready' ? chosen.result : previewOf(verdicts)
  ) as AppWriteResult | undefined;
  const notConnected =
    failure?.kind === 'not-connected' ? failure : notConnectedOf(verdicts);

  return {
    charts,
    chart,
    setChartUrl: changed(chooseChart),
    offers,
    offer,
    // Version
    versions,
    versionList,
    chosenVersion,
    setVersion: changed(setVersion),
    upgradePolicy,
    setUpgradePolicy: changed(setUpgradePolicy),
    includePrereleases,
    setIncludePrereleases: changed(setIncludePrereleases),
    range,
    setRange: changed(setRange),
    semverFilter,
    setSemverFilter: changed(setSemverFilter),
    // Cluster
    target,
    setInstallation: changed(chooseInstallation),
    managed,
    workloadClusters,
    cluster,
    setClusterName: changed(setClusterName),
    releaseName,
    setName: changed((next: string) => setNameState(next)),
    namespace,
    setTargetNamespace: changed((next: string) =>
      setTargetNamespaceState(next),
    ),
    registryUsername,
    setRegistryUsername: changed(setRegistryUsername),
    registryPassword,
    setRegistryPassword: changed(setRegistryPassword),
    // Configuration
    valuesText,
    setValuesText: changed(setValuesText),
    hasTypedValues,
    checkedValues,
    secretValuesText,
    setSecretValuesText: changed(changeSecretValues),
    secretValuesSealed,
    checkedSecretValues,
    configurationTab,
    setConfigurationTab,
    // Validation
    errors,
    scope,
    validation,
    reveal,
    opened,
    installationError,
    clusterError,
    versionError,
    stepComplete,
    firstIncomplete,
    input,
    // Review
    info,
    commitOffered,
    verdicts,
    reviewed,
    mode,
    setMode,
    judging,
    review,
    checkAgain,
    submit,
    applied,
    committed,
    failure,
    withheld,
    notConnected,
    onSignedIn,
    checkApproval,
    writeApproval,
    checkDeclined,
    cancelChecks,
    isWriting: write.isPending,
    isBusy: write.isPending || judging,
    isDone: Boolean((applied && !applied.partial) || committed),
    isReviewing: Boolean(verdicts),
    /** A Deploy that stopped partway: Continue finishes it, nothing else. */
    isPartial: Boolean(applied?.partial),
    preview,
    /**
     * The objects written: Commit's dry run lists files instead, so
     * Deploy's, the same objects, stand in for it.
     */
    objects: preview?.objects?.length
      ? preview.objects
      : (previewOf(verdicts)?.objects ?? []),
    commitPreview:
      verdicts?.commit.state === 'ready'
        ? verdicts.commit.result.commit
        : undefined,
  };
}

export type DeployAppForm = ReturnType<typeof useDeployAppForm>;

/** The upgrade policies the Version step offers, as its radio values. */
export const OFFERED_POLICIES: Exclude<UpgradePolicy, 'custom'>[] = [
  'none',
  'patch',
  'minor',
  'major',
];

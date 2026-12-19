import { Flex, Text } from '@backstage/ui';
import { useGitOpsSource } from '@giantswarm/backstage-plugin-flux-react';
import {
  App,
  HelmRelease,
  type Kustomization,
} from '@giantswarm/backstage-plugin-kubernetes-react';
import {
  AsyncValue,
  CommitSha,
  DateComponent,
  ExternalLink,
  type Fact,
  FactList,
  GitOpsIcon,
  CopyableErrorAlert,
  StatusDot,
  type StatusDotTone,
} from '@giantswarm/backstage-plugin-ui-react';
import { PlatformPanel } from '../PlatformPanel';

/** The label column's width in an Overview's fact lists, as the design has it. */
const LABEL_WIDTH = 170;

/**
 * The repository a source link points into, as its host's path names it:
 * `owner/repo`, a GitLab subgroup's `group/sub/repo`, an Azure DevOps
 * `org/project/repo`, without a trailing `.git`. The link itself where it is
 * no URL.
 */
export function repositoryOf(url: string): string {
  let path: string;
  try {
    path = new URL(url).pathname;
  } catch {
    return url;
  }
  // Where the path stops naming the repository: a GitLab `/-/…`, a GitHub
  // or Gitea `/tree/…` or `/blob/…`, a Bitbucket `/src/…`.
  const browse = path.search(/\/(?:-|tree|blob|src)\//);
  const repository = (browse >= 0 ? path.slice(0, browse) : path)
    .replace(/\/_git\//, '/')
    .replace(/\.git$/, '')
    .replace(/^\/+|\/+$/g, '');
  return repository || url;
}

const APPLIED_STATES: Record<string, { tone: StatusDotTone; label: string }> = {
  True: { tone: 'success', label: 'Applied' },
  False: { tone: 'danger', label: 'Failed' },
};
const APPLYING = { tone: 'info' as StatusDotTone, label: 'Applying' };

/**
 * The Kustomization's last apply: its Ready state, since when, and the
 * revision it applied.
 */
function LastApplied({ kustomization }: { kustomization: Kustomization }) {
  const ready = kustomization.findReadyCondition();
  const revision = kustomization.getLastAppliedRevision();
  const state = (ready?.status && APPLIED_STATES[ready.status]) || APPLYING;
  return (
    <Flex align="center" gap="2" style={{ flexWrap: 'wrap' }}>
      <StatusDot tone={state.tone} label={state.label} />
      <span>
        {ready?.lastTransitionTime && (
          <DateComponent value={ready.lastTransitionTime} relative />
        )}
        {revision && (
          <>
            , revision <CommitSha value={revision} />
          </>
        )}
      </span>
    </Flex>
  );
}

/**
 * Where a resource's definition lives in Git, for an App or a HelmRelease a
 * Flux Kustomization applies (a cluster's installer, an app): the
 * Kustomization, its last apply and the repository. Renders nothing where
 * the resource is not in Git, as the classic pages' GitOps card does.
 */
export function PlatformGitOpsPanel({
  resource,
  installationName,
  footnote,
  copyableError = false,
}: {
  resource: App | HelmRelease;
  installationName: string;
  /** What going through the repository means for this resource. */
  footnote: string;
  /**
   * Whether a source that could not be read is said in an alert above the
   * facts, with its message to copy, as the Software section's pages say
   * it; by default in the Source fact, as the cluster page always has.
   */
  copyableError?: boolean;
}) {
  const source = useGitOpsSource(resource, installationName);
  if (!source.inGit) {
    return null;
  }
  // What the lookup already read: no second read of either.
  const { kustomization, gitRepository } = source.resources;
  const branch = gitRepository?.getReference()?.branch;
  const facts: Fact[] = [];
  if (source.kustomization) {
    facts.push({
      label: 'Managed by',
      value: `Flux · Kustomization ${source.kustomization.name}`,
    });
  }
  if (kustomization) {
    facts.push({
      label: 'Last applied',
      value: <LastApplied kustomization={kustomization} />,
    });
  }
  facts.push({
    label: 'Source',
    value:
      copyableError && source.errorMessage ? (
        // The panel's alert says why.
        <Text variant="body-medium" color="secondary">
          —
        </Text>
      ) : (
        <AsyncValue
          isLoading={source.isLoading}
          value={source.url}
          errorMessage={copyableError ? undefined : source.errorMessage}
        >
          {url => (
            <span>
              <ExternalLink href={url} display="inline">
                {repositoryOf(url)}
              </ExternalLink>
              {branch && `, branch ${branch}`}
            </span>
          )}
        </AsyncValue>
      ),
  });
  return (
    <PlatformPanel
      title="GitOps delivery"
      icon={<GitOpsIcon fontSize="inherit" />}
      footnote={footnote}
    >
      {copyableError ? (
        <Flex direction="column" gap="3">
          {source.errorMessage && (
            <CopyableErrorAlert
              title={`Could not read the GitOps source in ${installationName}`}
              message={source.errorMessage}
            />
          )}
          <FactList facts={facts} labelWidth={LABEL_WIDTH} size="medium" />
        </Flex>
      ) : (
        <FactList facts={facts} labelWidth={LABEL_WIDTH} size="medium" />
      )}
    </PlatformPanel>
  );
}

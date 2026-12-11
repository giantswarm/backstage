import { ReactNode, useMemo } from 'react';
import { Link } from '@backstage/core-components';
import { Badge, Button, Flex, Text } from '@backstage/ui';
import { makeStyles } from '@material-ui/core';
import SecurityIcon from '@material-ui/icons/Security';
import {
  Agent,
  AgentSkill,
  Harness,
  ModelConfig,
} from '@giantswarm/backstage-plugin-kubernetes-react';
import { ConnectorLogo } from '@giantswarm/backstage-plugin-muster-react';
import {
  CollapsibleMarkdown,
  DateComponent,
  type Fact,
  InfoHint,
  Mono,
  PageSection,
  ShowMore,
  TechnicalDetailsFoldOut,
  TagList,
  tagHref,
} from '@giantswarm/backstage-plugin-ui-react';

import { useAgentToolset } from '../../hooks/useAgentToolset';
import { useAgentApproval } from '../../hooks/useAgentApproval';
import {
  agentToolListOf,
  entrySelector,
  entrySetting,
  reportSummary,
} from '../../lib/agentApproval';
import { useReachCatalogue } from '../../hooks/useReachCatalogue';
import { useSkillCatalog } from '../../hooks/useSkillCatalog';
import { underlyingModelLine } from '../../hooks/useUnderlyingModel';
import { modelLabel } from '../../lib/modelLabel';
import {
  harnessChoiceOf,
  PLATFORM_DEFAULT_LABEL,
  RUNTIME_DESCRIPTION,
  RUNTIME_LABEL,
  runtimeLabel,
} from '../../lib/harnesses';
import type { ClientServingSummary } from '../../lib/serving';
import {
  canonicalSkillId,
  repoSlug,
  sameCommit,
  type DiscoveredSkill,
} from '../../lib/skills';
import { connectorMarks, namedPresets } from '../../lib/connectorMarks';
import {
  bindsGateway,
  type DeclaredToolset,
  parseSelector,
} from '../../lib/toolset';
import {
  PLATFORM_TOOLS_LABELS,
  PLATFORM_TOOLS_PRESET,
  platformToolsStatus,
} from '../../lib/platformTools';
import { useAgentManagerAgent } from '../../hooks/useAgentManagerAgent';
import {
  describeReach,
  reachedConnectors,
  reachNeedsCatalogue,
} from '../../lib/toolsetReach';
import { useMusterServers } from '../../hooks/useMusterServers';
import { useToolsetPresetIconsByInstallation } from '../../hooks/useToolsetPresets';
import { useCustomizePaths } from '../../hooks/useCustomizePaths';
import { useSkillPaths } from '../../hooks/useSkillPaths';
import { SKILL_CARDS_SHOWN } from '../CustomizeSkillsPanel';
import { HarnessSummary } from '../HarnessSummary';
import { ModelServingStatus } from '../ModelServingStatus';
import { OwnerValue } from '../OwnerValue';
import { AgentTechnicalDetails } from './AgentTechnicalDetails';
import { FailureMarker } from './FailureMarker';
import {
  CREATED_BY_ANNOTATION,
  CREATED_BY_NAME_ANNOTATION,
  creatorOf,
  tenantKindOf,
  OWNER_LABEL,
} from '../../lib/tenants';
import {
  EMPTY_ORGANIZATION_DIRECTORY,
  type OrganizationDirectory,
} from '../../lib/organizations';
import {
  DEFAULT_WORKSPACE_ANNOTATION,
  defaultWorkspaceName,
} from '../../lib/defaultWorkspace';
import {
  connectorIcons,
  describeToolScope,
  directServerName,
  isGatewayServerBinding,
  mcpBindingId,
  skillLabel,
} from './helpers';

const useStyles = makeStyles(theme => ({
  sections: {
    display: 'flex',
    flexDirection: 'column',
    gap: theme.spacing(4),
  },
  // Readable cards that each open the skill's own page: what it is, in its
  // own words, and where it comes from.
  skillGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
    gap: theme.spacing(1.5),
    margin: 0,
    padding: 0,
    listStyle: 'none',
  },
  skillCard: {
    display: 'flex',
    flexDirection: 'column',
    gap: theme.spacing(0.5),
    height: '100%',
    boxSizing: 'border-box',
    padding: theme.spacing(1.5, 2),
    border: '1px solid var(--bui-border-1, #e3ebef)',
    borderRadius: 12,
    background: 'var(--bui-bg-surface-1, #fff)',
    minWidth: 0,
  },
  clamp: {
    display: '-webkit-box',
    WebkitLineClamp: 2,
    WebkitBoxOrient: 'vertical',
    overflow: 'hidden',
  },
  rows: {
    display: 'flex',
    flexDirection: 'column',
    gap: theme.spacing(1),
  },
  logos: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: theme.spacing(1),
    margin: 0,
    padding: 0,
    listStyle: 'none',
  },
  logo: {
    position: 'relative',
    display: 'inline-flex',
  },
  // The approval request's shield, small on the logo's corner.
  approvalMark: {
    position: 'absolute',
    right: -4,
    bottom: -4,
    width: 16,
    height: 16,
    borderRadius: '50%',
    backgroundColor: 'var(--bui-warning-bg-subdued, #fff3e8)',
    color: 'var(--bui-warning-fg-subdued, #7d3900)',
    boxShadow: '0 0 0 2px var(--bui-bg-surface-1, #fff)',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    pointerEvents: 'none',
    '& svg': { width: 11, height: 11 },
  },
}));

/** The skill as the agent's installation's catalog has it, when it does. */
function useCatalogSkills(installation: string): Map<string, DiscoveredSkill> {
  const { skills } = useSkillCatalog(installation);
  return useMemo(
    () => new Map(skills.map(skill => [canonicalSkillId(skill), skill])),
    [skills],
  );
}

/**
 * One mounted skill as a readable card: its name, what it is for in its own
 * words when the skill catalog has it, and where it comes from — opening the
 * skill's own page where there is one (a git skill on github.com).
 */
function SkillCard({
  skill,
  discovered,
}: {
  skill: AgentSkill;
  discovered?: DiscoveredSkill;
}) {
  const classes = useStyles();
  const skillPaths = useSkillPaths();
  const label = discovered?.name || skillLabel(skill);
  const href =
    skill.source === 'git'
      ? skillPaths.detail({ repoUrl: skill.url, path: skill.path ?? '' })
      : undefined;
  const from = skill.source === 'git' ? repoSlug(skill.url) : skill.url;
  // Behind the catalog's head of the skill's branch — the comparison Skill ›
  // Used by makes, from the catalog this page has read already: no read of
  // its own. Unknown (no catalog entry, no pin) says nothing.
  const isBehind =
    skill.source === 'git' &&
    Boolean(discovered?.commit && skill.pin) &&
    !sameCommit(skill.pin, discovered!.commit);
  const name = href ? (
    // core-components' `Link`, which routes client-side.
    <Link to={href}>
      <Text as="span" variant="body-medium" style={{ color: 'inherit' }}>
        {label}
      </Text>
    </Link>
  ) : (
    <Text variant="body-medium">{label}</Text>
  );

  return (
    <li className={classes.skillCard}>
      {isBehind ? (
        <Flex align="center" gap="2" style={{ flexWrap: 'wrap' }}>
          {name}
          <Badge size="small">Update available</Badge>
        </Flex>
      ) : (
        name
      )}
      {discovered?.description && (
        <Text
          variant="body-small"
          color="secondary"
          className={classes.clamp}
          title={discovered.description}
        >
          {discovered.description}
        </Text>
      )}
      <Text
        variant="body-x-small"
        color="secondary"
        style={{ overflowWrap: 'anywhere' }}
      >
        From {from}
      </Text>
    </li>
  );
}

function SkillsSection({
  agent,
  installation,
  onUpdateSkills,
  onAddSkills,
  isGitOpsOwned,
  isPlatformOwned = false,
}: {
  agent: Agent;
  installation: string;
  onUpdateSkills?: () => void;
  onAddSkills?: () => void;
  isGitOpsOwned: boolean;
  isPlatformOwned?: boolean;
}) {
  const classes = useStyles();
  const skills = agent.getSkills();
  const catalog = useCatalogSkills(installation);

  const action =
    onUpdateSkills && skills.length > 0 ? (
      <Button variant="secondary" size="small" onPress={onUpdateSkills}>
        Update all skills to latest…
      </Button>
    ) : undefined;

  return (
    <PageSection title="Skills" action={action}>
      {skills.length === 0 ? (
        <Flex direction="column" gap="2" align="start">
          <Text variant="body-medium" color="secondary">
            No skills yet. Skills add know-how and procedures.
          </Text>
          {isPlatformOwned && (
            <Text variant="body-small" color="secondary">
              It is owned by the platform, so it is read-only.
            </Text>
          )}
          {isGitOpsOwned && (
            <Text variant="body-small" color="secondary">
              {onAddSkills
                ? 'It is deployed from GitOps, so adding skills opens a pull request there.'
                : 'It is deployed from GitOps, so add skills there.'}
            </Text>
          )}
          {onAddSkills && (
            <Button variant="secondary" size="small" onPress={onAddSkills}>
              Add skills
            </Button>
          )}
        </Flex>
      ) : (
        // A page of cards at a time, at the Customize skills grid's size:
        // an agent may pin many skills, never an unbounded grid.
        <ShowMore items={skills} initial={SKILL_CARDS_SHOWN} noun="skill">
          {visible => (
            <ul className={classes.skillGrid} aria-label="Skills">
              {visible.map((skill, index) => (
                <SkillCard
                  // The same source can be mounted at several paths, so the
                  // index is part of the key.
                  key={`${skill.url}#${skill.path ?? ''}#${index}`}
                  skill={skill}
                  discovered={
                    skill.source === 'git'
                      ? catalog.get(
                          canonicalSkillId({
                            repoUrl: skill.url,
                            path: skill.path ?? '',
                          }),
                        )
                      : undefined
                  }
                />
              ))}
            </ul>
          )}
        </ShowMore>
      )}
    </PageSection>
  );
}

/**
 * Whether the agent can use the platform's tools (agent chart 4.0 composes
 * them into every agent): On, Off, Partly on where a more specific entry
 * wins over an opt-out's Block (the entries named), and a link to the edit
 * wizard's tools step, which changes it with a reviewed change. Shown for a
 * chat-only agent too, which has no Tools tab.
 */
function PlatformToolsLine({
  agent,
  declared,
  reachedServers,
  reachedServersUnread,
  editToolsHref,
}: {
  agent: Agent;
  declared: DeclaredToolset;
  /** The servers the section already read for the connectors it names. */
  reachedServers: ReturnType<typeof useMusterServers>['servers'];
  /** Whether those servers are still loading or could not be read. */
  reachedServersUnread: boolean;
  editToolsHref?: string;
}) {
  const {
    agent: managerAgent,
    isLoading: managerLoading,
    failure: managerFailure,
  } = useAgentManagerAgent(
    agent.cluster,
    agent.getNamespace() ?? '',
    agent.getName(),
  );
  const entries = agentToolListOf(managerAgent);
  // The platform's own servers, by their tool-group label, to find the
  // entries that still select one: the section's read where the toolset
  // names connectors, one of its own where an opt-out Blocks the preset.
  // A Block that covers the platform's tools (on a preset that selects them,
  // or the default) is where an exception matters.
  const presetBlocked =
    declared.state === 'declared' &&
    (managerAgent?.defaultApproval === 'Block' ||
      entries?.some(
        entry =>
          [PLATFORM_TOOLS_PRESET, 'preset:full'].includes(
            entrySelector(entry),
          ) && entrySetting(entry) === 'Block',
      ));
  const own = useMusterServers(presetBlocked ? agent.cluster : undefined);
  const platformServers = useMemo(
    () =>
      (presetBlocked ? own.servers : reachedServers).filter(
        server => server.group === 'agent-platform',
      ),
    [presetBlocked, own.servers, reachedServers],
  );
  // Settings or servers not read yet, or not readable: an On or Off from a
  // partial reading could hide a Block or an exception, so nothing is said.
  const serversUnread = presetBlocked
    ? own.isLoading || own.isUnavailable
    : reachedServersUnread;
  const unread = managerLoading || Boolean(managerFailure) || serversUnread;
  const { status, exceptions } = platformToolsStatus(
    declared,
    entries,
    selector => {
      const parsed = parseSelector(selector);
      if (parsed?.kind === 'server') {
        return platformServers.some(server => server.name === parsed.name);
      }
      return (
        parsed?.kind === 'tool' &&
        platformServers.some(server =>
          parsed.name.startsWith(`${server.toolNamePrefix}_`),
        )
      );
    },
    managerAgent?.defaultApproval,
  );
  if (unread || status === 'unknown') {
    return null;
  }
  return (
    <Text variant="body-small" color="secondary">
      Platform tools: {PLATFORM_TOOLS_LABELS[status]}
      {exceptions.length > 0 && ` (still selected: ${exceptions.join(', ')})`}
      {editToolsHref && (
        <>
          {' · '}
          <Link to={editToolsHref}>Change</Link>
        </>
      )}
    </Text>
  );
}

/**
 * What the agent can reach, in the words the composer's reach line uses —
 * read from the toolset it declares; the exact tools are the Tools tab. The
 * connectors it names, and the servers it binds directly rather than through
 * the gateway, follow as a row of logos, each named on hover or focus; agents
 * it calls as tools follow by name.
 */
function ConnectorsSection({
  agent,
  isFailing,
  toolsHref,
  editToolsHref,
}: {
  agent: Agent;
  isFailing: boolean;
  toolsHref?: string;
  editToolsHref?: string;
}) {
  // The agent's approval settings in one line, the tools themselves on the
  // Tools tab (tool approval).
  const approval = useAgentApproval(
    agent.cluster,
    agent.getNamespace(),
    agent.getName(),
  );
  const classes = useStyles();
  const { declared, isReading, isUnreadable, servers } = useAgentToolset(agent);
  const groups = useReachCatalogue(
    agent.cluster,
    reachNeedsCatalogue(declared),
  );
  const direct = agent
    .getMcpBindings()
    .filter(binding => !isGatewayServerBinding(agent, binding));
  const hasGateway = bindsGateway(agent);
  const reached = hasGateway ? reachedConnectors(declared, groups) : [];
  // Labels and icons: read only when the toolset names a connector, as the
  // composer's reach line does.
  const muster = useMusterServers(
    reached.length > 0 ? agent.cluster : undefined,
  );
  const subAgents = agent.getSubAgentBindings();
  // Muster's preset icons: read only when the toolset names a preset.
  const presetScope =
    hasGateway && namedPresets(declared).length > 0 ? agent.cluster : undefined;
  const presetInstallations = useMemo(
    () => (presetScope ? [presetScope] : []),
    [presetScope],
  );
  const presetIcons = useToolsetPresetIconsByInstallation(presetInstallations);

  const icons = useMemo(() => connectorIcons(muster.servers), [muster.servers]);

  const marks = connectorMarks({
    toolset: hasGateway ? declared : undefined,
    groups,
    icons,
    labels: muster.labels,
    presetIcons: presetScope ? presetIcons.get(presetScope) : undefined,
    direct: direct.map((binding, index) => ({
      // The server name is not unique: two bindings may scope one server
      // differently.
      key: `${mcpBindingId(binding)}#${index}`,
      name: directServerName(binding, servers),
      detail: `${describeToolScope(binding)}${
        binding.requireApproval ? ' · asks you before every call' : ''
      }`,
      approval: Boolean(binding.requireApproval),
    })),
  });
  const asksFirst = [
    ...new Set(marks.filter(mark => mark.approval).map(mark => mark.name)),
  ];

  let reach: string;
  if (!hasGateway) {
    reach =
      direct.length > 0 || subAgents.length > 0
        ? 'Uses only what is listed below'
        : 'It has no connectors, only its instructions and skills.';
  } else if (isReading) {
    reach = 'Reading what it can reach…';
  } else {
    reach =
      describeReach(declared, groups, muster.labels) ??
      (isUnreadable
        ? 'What it can reach could not be read.'
        : 'What it can reach is not known.');
  }

  return (
    <PageSection title="Connectors">
      <Text variant="body-medium">{reach}</Text>
      {marks.length > 0 && (
        <ul className={classes.logos} aria-label="Connectors">
          {marks.map(mark => (
            <li key={mark.key} className={classes.logo}>
              <ConnectorLogo
                name={mark.name}
                icon={mark.icon}
                detail={mark.detail}
                tooltip
              />
              {mark.approval && (
                <span
                  className={classes.approvalMark}
                  data-testid="approval-mark"
                  aria-hidden
                >
                  <SecurityIcon />
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {asksFirst.length > 0 && (
        <Text variant="body-small" color="secondary">
          Asks before every call: {asksFirst.join(', ')}
        </Text>
      )}
      <PlatformToolsLine
        agent={agent}
        declared={declared}
        reachedServers={muster.servers}
        reachedServersUnread={muster.isLoading || muster.isUnavailable}
        editToolsHref={editToolsHref}
      />
      {approval.active && approval.report.status === 'ready' && (
        <Text variant="body-small" color="secondary">
          Approval:{' '}
          {reportSummary(
            approval.report,
            approval.notEnforced,
            approval.pending,
          )}
          {toolsHref && (
            <>
              {' · '}
              <Link to={toolsHref}>See each tool</Link>
            </>
          )}
        </Text>
      )}
      {subAgents.length > 0 && (
        <div className={classes.rows}>
          {subAgents.map(ref => (
            <Flex
              key={`agent/${ref.name}/${ref.templateRef.name}`}
              direction="column"
              gap="1"
            >
              <Text variant="body-medium">{ref.templateRef.name}</Text>
              <Text variant="body-small" color="secondary">
                Another agent it can hand work to
              </Text>
            </Flex>
          ))}
        </div>
      )}
      {isFailing && <FailureMarker />}
    </PageSection>
  );
}

function InstructionsSection({
  agent,
  isFailing,
}: {
  agent: Agent;
  isFailing: boolean;
}) {
  const instructions = agent.getSystemMessage();
  const source = agent.getSystemMessageSource();

  let body: ReactNode;
  if (instructions) {
    body = (
      <CollapsibleMarkdown
        content={instructions}
        toggleLabels={{
          expand: 'Show all instructions',
          collapse: 'Show less',
        }}
      />
    );
  } else if (source) {
    body = (
      <Text variant="body-medium" color="secondary">
        It is kept in a separate configuration, named under Technical details.
      </Text>
    );
  } else {
    body = (
      <Text variant="body-medium" color="secondary">
        Nothing is set, so the runtime's defaults apply.
      </Text>
    );
  }

  return (
    <PageSection title="Instructions">
      {body}
      {isFailing && <FailureMarker />}
    </PageSection>
  );
}

export type AgentPlainOverviewProps = {
  agent: Agent;
  installation: string;
  modelConfig: ModelConfig | undefined;
  modelServing: ClientServingSummary | undefined;
  /** The Tools tab, which resolves the toolset to exact tools. */
  toolsHref?: string;
  /**
   * The edit wizard's tools step, where the platform's tools are turned on or
   * off with a reviewed change. Absent when the page cannot write the agent.
   */
  editToolsHref?: string;
  /** Opens Update all skills to latest. Absent when the page cannot write the agent. */
  onUpdateSkills?: () => void;
  /** Opens the edit page, where skills are added. Absent when not editable. */
  onAddSkills?: () => void;
  isGitOpsOwned: boolean;
  /** The platform's own agent (`managed: 'platform'`): read-only. */
  isPlatformOwned?: boolean;
  releaseDetailsUnavailable?: boolean;
};

/**
 * The agent in plain words, per the prototype's Overview: what it is for, the
 * instructions it follows, the skills it draws on and what it can reach —
 * and, folded in place below them, the technical details (where it runs, the
 * controllers' verdict, the HelmRelease behind it), which is where this page
 * used to start. A fold-out, never a page-wide switch: technical detail opens
 * where it sits, like the create flow's review step.
 *
 * The fold-out starts open for an agent that is not ready: the conditions are
 * what explains it then.
 */
export function AgentPlainOverview({
  agent,
  installation,
  modelConfig,
  modelServing,
  toolsHref,
  editToolsHref,
  onUpdateSkills,
  onAddSkills,
  isGitOpsOwned,
  isPlatformOwned,
  releaseDetailsUnavailable,
}: AgentPlainOverviewProps) {
  const classes = useStyles();
  const failure = agent.getFailure();
  const description = agent.getDescription();
  const tags = agent.getTags();
  const { agents: agentsPath } = useCustomizePaths();

  return (
    <div className={classes.sections}>
      <PageSection title="What it’s for">
        {description ? (
          <Text as="p" variant="body-medium" style={{ margin: 0 }}>
            {description}
          </Text>
        ) : (
          <Text as="p" variant="body-medium" color="secondary">
            No description yet.
          </Text>
        )}
        <TagList
          tags={tags}
          getHref={agentsPath ? tag => tagHref(agentsPath, tag) : undefined}
        />
      </PageSection>

      <InstructionsSection
        agent={agent}
        isFailing={failure?.field === 'systemPrompt'}
      />

      <SkillsSection
        agent={agent}
        installation={installation}
        onUpdateSkills={onUpdateSkills}
        onAddSkills={onAddSkills}
        isGitOpsOwned={isGitOpsOwned}
        isPlatformOwned={isPlatformOwned}
      />

      <ConnectorsSection
        agent={agent}
        isFailing={failure?.field === 'tools'}
        toolsHref={toolsHref}
        editToolsHref={editToolsHref}
      />

      <TechnicalDetailsFoldOut
        defaultExpanded={agent.getReadiness() !== 'ready'}
      >
        <AgentTechnicalDetails
          agent={agent}
          installation={installation}
          modelConfig={modelConfig}
          modelServing={modelServing}
          failure={failure}
          toolsHref={toolsHref}
          releaseDetailsUnavailable={releaseDetailsUnavailable}
        />
      </TechnicalDetailsFoldOut>
    </div>
  );
}

/**
 * The model behind the agent, by its friendly name and linked to its page,
 * with the serving layer's word on it where there is one.
 */
function ModelFact({
  agent,
  installation,
  modelConfig,
  modelServing,
  isFailing,
}: {
  agent: Agent;
  installation: string;
  modelConfig?: ModelConfig;
  modelServing?: ClientServingSummary;
  isFailing: boolean;
}) {
  const { modelDetail: modelDetailRoute } = useCustomizePaths();
  const modelConfigName = agent.getModelConfigName();
  if (!modelConfigName) {
    return isFailing ? <FailureMarker /> : <Text variant="body-small">—</Text>;
  }
  const label = modelLabel(modelConfig) ?? modelConfigName;
  const underlyingModel = underlyingModelLine(modelConfig, label);
  // The model's page, where the ModelConfig could be read: for a reader who
  // cannot read it (normal for a non-admin), the page could only say so. The
  // ModelConfig sits in the agent's namespace; without one there is no page
  // to resolve either. Plain text in both cases.
  const namespace = agent.getNamespace();
  const href =
    modelConfig && namespace
      ? modelDetailRoute?.({ installation, namespace, name: modelConfigName })
      : undefined;

  return (
    <Flex direction="column" gap="1">
      {href ? (
        <Link to={href}>
          <Text as="span" variant="body-small" style={{ color: 'inherit' }}>
            {label}
          </Text>
        </Link>
      ) : (
        <Text variant="body-small">{label}</Text>
      )}
      {underlyingModel && (
        <Text
          variant="body-small"
          color="secondary"
          style={{ fontFamily: 'monospace', overflowWrap: 'anywhere' }}
        >
          {underlyingModel}
        </Text>
      )}
      {modelServing && <ModelServingStatus serving={modelServing} />}
      {isFailing && <FailureMarker />}
    </Flex>
  );
}

/**
 * The Harness the agent runs on, in the create form's words: the runtime
 * card's `HarnessSummary`, with the platform default's mark once
 * agent-manager has said which Harness that is. A Harness the person cannot
 * read is known by its name alone, and an agent whose runtime is not known
 * says so rather than leaving the fact blank.
 */
function RuntimeFact({
  agent,
  harness,
  isReading,
  platformHarness,
}: {
  agent: Agent;
  harness?: Harness;
  isReading: boolean;
  platformHarness?: string;
}) {
  const name = agent.getHarnessName();
  const hint = (
    <InfoHint label="What the runtime is" size="medium">
      {RUNTIME_DESCRIPTION}
    </InfoHint>
  );
  const mark =
    name !== undefined && name === platformHarness
      ? PLATFORM_DEFAULT_LABEL
      : undefined;

  if (harness) {
    return (
      <Flex direction="column" gap="1">
        <HarnessSummary
          choice={harnessChoiceOf(harness)}
          mark={mark}
          titleAddon={hint}
          compact
        />
      </Flex>
    );
  }

  let title: ReactNode;
  let note: string | undefined;
  if (name) {
    title = <Mono>{name}</Mono>;
    note = isReading ? undefined : 'Its runtime could not be read.';
  } else {
    // An inline Harness, which the chart never renders: its runtime family
    // is all there is to name, when this client knows it.
    const inlineRuntime = agent.getInlineHarnessRuntime();
    title = <Text variant="body-small">{runtimeLabel(inlineRuntime)}</Text>;
    if (!agent.hasInlineHarness()) {
      note = 'The agent names no Harness.';
    } else if (!inlineRuntime) {
      note = 'Its runtime is not known.';
    }
  }

  return (
    <Flex direction="column" gap="1">
      <Flex align="center" gap="1">
        {title}
        {hint}
      </Flex>
      {mark && (
        <Text variant="body-small" color="secondary">
          {mark}
        </Text>
      )}
      {note && (
        <Text variant="body-small" color="secondary">
          {note}
        </Text>
      )}
    </Flex>
  );
}

/**
 * The facts beside the overview: the model and the runtime, where it runs,
 * its owner (the platform or an organization), who created it and how long ago.
 */
export function agentFacts({
  agent,
  installation,
  modelConfig,
  modelServing,
  harness,
  isReadingHarness = false,
  platformHarness,
  directory = EMPTY_ORGANIZATION_DIRECTORY,
  platformNamespace,
}: {
  agent: Agent;
  installation: string;
  modelConfig?: ModelConfig;
  modelServing?: ClientServingSummary;
  /** The Harness the agent names, once read. */
  harness?: Harness;
  isReadingHarness?: boolean;
  /**
   * agent-manager's platform Harness, marked as the default; undefined until
   * (or unless) `get_info` names it, so no Harness is marked on a guess.
   */
  platformHarness?: string;
  /** Which namespace is which organization, for who created the agent. */
  directory?: OrganizationDirectory;
  /** The platform's namespace on the installation, as `get_info` names it. */
  platformNamespace?: string;
}): Fact[] {
  const failure = agent.getFailure();
  const created = agent.getCreatedTimestamp();
  const facts: Fact[] = [
    {
      label: 'Model',
      value: (
        <ModelFact
          agent={agent}
          installation={installation}
          modelConfig={modelConfig}
          modelServing={modelServing}
          isFailing={failure?.field === 'model'}
        />
      ),
    },
    {
      label: RUNTIME_LABEL,
      value: (
        <RuntimeFact
          agent={agent}
          harness={harness}
          isReading={isReadingHarness}
          platformHarness={platformHarness}
        />
      ),
    },
    { label: 'Environment', value: installation },
    {
      label: OWNER_LABEL,
      value: (
        <OwnerValue
          namespace={agent.getNamespace() ?? ''}
          installation={installation}
        />
      ),
    },
  ];
  const defaultWorkspace = defaultWorkspaceName(
    agent.getAnnotations()?.[DEFAULT_WORKSPACE_ANNOTATION],
  );
  if (defaultWorkspace) {
    facts.push({ label: 'Default workspace', value: defaultWorkspace });
  }
  const createdBy = agent.getAnnotations()?.[CREATED_BY_ANNOTATION]?.trim();
  const creator = creatorOf(
    createdBy,
    tenantKindOf(agent.getNamespace() ?? '', directory, platformNamespace),
    agent.getAnnotations()?.[CREATED_BY_NAME_ANNOTATION]?.trim(),
  );
  if (creator) {
    facts.push({
      label: 'Created by',
      // A name, with the email it stands for as the secondary line.
      value:
        createdBy && creator !== createdBy ? (
          <Flex direction="column" gap="1">
            <Text variant="body-small">{creator}</Text>
            <Text
              variant="body-small"
              color="secondary"
              style={{ overflowWrap: 'anywhere' }}
            >
              {createdBy}
            </Text>
          </Flex>
        ) : (
          creator
        ),
    });
  }
  if (created) {
    facts.push({
      label: 'Created',
      value: (
        <Text variant="body-small">
          <DateComponent value={created} relative />
        </Text>
      ),
    });
  }
  return facts;
}

import { ReactNode } from 'react';
import { Box, Flex, Link, Text } from '@backstage/ui';
import { useRouteRef } from '@backstage/frontend-plugin-api';
import {
  Agent,
  AgentFailure,
  AgentMcpBinding,
  getHelmReleaseName,
  getHelmReleaseNamespace,
  ModelConfig,
} from '@giantswarm/backstage-plugin-kubernetes-react';
import {
  InfoCard,
  MONO,
  NotAvailable,
  StructuredMetadataList,
} from '@giantswarm/backstage-plugin-ui-react';

import { useAgentToolset } from '../../hooks/useAgentToolset';
import { useCustomizePaths } from '../../hooks/useCustomizePaths';
import { PLATFORM_EGRESS_COPY } from '../../lib/egressCopy';
import type { ClientServingSummary } from '../../lib/serving';
import { bindsGateway, describeToolset } from '../../lib/toolset';
import { deploymentDetailsExternalRouteRef } from '../../routes';
import { ModelServingStatus } from '../ModelServingStatus';
import { PickedEgressPolicies } from '../PickedEgressPolicies';
import { FailureMarker } from './FailureMarker';
import {
  describeToolScope,
  isGatewayServerBinding,
  mcpBindingId,
} from './helpers';

/**
 * How the model is described: the ModelConfig's friendly name, with the model id
 * and provider underneath (or leading, when the ModelConfig has no display
 * name) — and, where the serving layer has a word on the
 * model behind it, whether that model is serving (the same label the Model
 * configs and Agents views show; `Not serving` links to the Serving view).
 *
 * Falls back to the bare reference when the ModelConfig cannot be read — which is
 * normal for a non-admin, since ModelConfigs live in namespaces they may not have
 * access to — rather than implying the agent has no model.
 *
 * The ModelConfig line opens the model's page, which says why a model is not
 * accepted, where the ModelConfig could be read: otherwise the page could only
 * say it cannot load it. Plain text too where the agent has no namespace to
 * resolve it in. It names the ModelConfig alone: the agent references one in
 * its own namespace, which the Resource card states.
 */
function ModelValue({
  modelConfigName,
  modelConfig,
  modelServing,
  installation,
  namespace,
  isFailing,
}: {
  modelConfigName?: string;
  modelConfig?: ModelConfig;
  modelServing?: ClientServingSummary;
  installation: string;
  namespace?: string;
  isFailing: boolean;
}) {
  const { modelDetail: modelDetailHref } = useCustomizePaths();
  if (!modelConfigName) {
    return isFailing ? <FailureMarker /> : <NotAvailable />;
  }

  const modelLine = [modelConfig?.getModel(), modelConfig?.getProvider()]
    .filter(Boolean)
    .join(' · ');
  // Without a display name the resource name is all there is, and the
  // ModelConfig line below already shows it. The model itself leads instead,
  // still in monospace like every identifier here.
  const displayName = modelConfig?.getDisplayNameAnnotation();
  const href =
    modelConfig && namespace
      ? modelDetailHref?.({ installation, namespace, name: modelConfigName })
      : undefined;

  return (
    <Flex direction="column" gap="1">
      {displayName ? (
        <Text variant="body-medium">{displayName}</Text>
      ) : (
        <Text variant="body-medium" style={MONO}>
          {modelLine || modelConfigName}
        </Text>
      )}
      {displayName && modelLine && (
        <Text variant="body-small" color="secondary" style={MONO}>
          {modelLine}
        </Text>
      )}
      <Text variant="body-small" color="secondary">
        ModelConfig{' '}
        {href ? (
          <Link href={href} variant="body-small" color="secondary" style={MONO}>
            {modelConfigName}
          </Link>
        ) : (
          <span style={MONO}>{modelConfigName}</span>
        )}
      </Text>
      {modelServing && <ModelServingStatus serving={modelServing} />}
      {isFailing && <FailureMarker />}
    </Flex>
  );
}

/**
 * One MCP server binding outside the gateway: a same-namespace
 * `RemoteMCPServer` the agent draws tools from directly, and how much of it.
 */
function McpBindingRow({ binding }: { binding: AgentMcpBinding }) {
  return (
    <Flex direction="column" gap="1">
      <Text variant="body-medium" style={MONO}>
        {mcpBindingId(binding)}
      </Text>
      <Text variant="body-small" color="secondary">
        {describeToolScope(binding)}
      </Text>
      {/* Rare, and the only per-binding setting that changes what a user will
          experience mid-session (the turn pauses for a decision), so it is
          worth naming. */}
      {binding.requireApproval && (
        <Text variant="body-small" color="secondary">
          Requires approval before every call
        </Text>
      )}
    </Flex>
  );
}

/**
 * What the agent can reach through the gateway, in the words the Agents list
 * uses for it — read from the toolset its carrier `RemoteMCPServer` declares,
 * which is a Kubernetes read. Resolving it to tools needs muster, so that is
 * left to the Tools tab, linked here.
 */
function GatewayToolsetSummary({
  agent,
  toolsHref,
}: {
  agent: Agent;
  toolsHref?: string;
}) {
  const { declared, isReading, isUnreadable } = useAgentToolset(agent);
  // The read answered and the carrier is not in it: the binding reaches
  // nothing, which describeToolset — written for a list cell that cannot tell
  // the two apart — would call "not readable".
  const isCarrierMissing =
    !isReading &&
    !isUnreadable &&
    declared.state === 'unresolved' &&
    !declared.sourced;
  const isSourced = declared.state === 'unresolved' && declared.sourced;
  let shown: { summary: string; detail?: string } = describeToolset(declared);
  if (isSourced) {
    shown = {
      summary: 'Toolset not shown',
      detail: `${declared.carrier} takes its toolset header from a ConfigMap or Secret`,
    };
  } else if (isCarrierMissing) {
    shown = {
      summary: 'Gateway server missing',
      detail: `${declared.carrier} does not exist`,
    };
  }
  const { summary, detail } = shown;

  return (
    <Flex direction="column" gap="1">
      <Flex align="center" gap="2" style={{ flexWrap: 'wrap' }}>
        <Text variant="body-medium">
          {isReading ? 'Reading the toolset…' : summary}
        </Text>
        {toolsHref && (
          <Link href={toolsHref} variant="body-medium">
            See tools
          </Link>
        )}
      </Flex>
      {!isReading && detail && (
        <Text variant="body-small" color="secondary" style={MONO}>
          {detail}
        </Text>
      )}
    </Flex>
  );
}

/**
 * The tools block: what the agent reaches through the gateway in one line,
 * then any MCP server bound directly and any agents invoked as tools.
 */
function ToolsValue({
  agent,
  toolsHref,
  isFailing,
}: {
  agent: Agent;
  toolsHref?: string;
  isFailing: boolean;
}) {
  const mcpBindings = agent.getMcpBindings();
  const directBindings = mcpBindings.filter(
    binding => !isGatewayServerBinding(agent, binding),
  );
  const hasGateway = bindsGateway(agent);
  const agentRefs = agent.getSubAgentBindings();

  if (mcpBindings.length === 0 && agentRefs.length === 0) {
    return (
      <Flex direction="column" gap="1">
        <Text variant="body-medium">No tools</Text>
        <Text variant="body-small" color="secondary">
          It relies on its own reasoning alone.
        </Text>
      </Flex>
    );
  }

  return (
    <Flex direction="column" gap="3">
      {hasGateway && (
        <GatewayToolsetSummary agent={agent} toolsHref={toolsHref} />
      )}

      {directBindings.map((binding, index) => (
        <McpBindingRow
          // The server name is not unique: nothing stops two bindings referencing
          // the same server with different `tools`/`requireApproval`, which is
          // how you express "these tools need approval, those don't" for one
          // server. Same reasoning as the skill cards.
          key={`${mcpBindingId(binding)}#${index}`}
          binding={binding}
        />
      ))}

      {agentRefs.map(ref => {
        // A same-namespace AgentTemplate compiled into this agent's runtime,
        // so named alone, as the Resource card states the namespace.
        // `name` is what the agent calls the tool, `templateRef.name` the
        // template behind it; a template is not an agent, so there is no
        // detail page to link.
        const target = ref.templateRef.name;

        return (
          <Flex key={`agent/${ref.name}/${target}`} direction="column" gap="1">
            <Text variant="body-medium">
              Sub-agent <span style={MONO}>{target}</span>
            </Text>
            <Text variant="body-small" color="secondary">
              Called as the tool <span style={MONO}>{ref.name}</span>, running
              inside this agent
            </Text>
          </Flex>
        );
      })}

      {isFailing && <FailureMarker />}
    </Flex>
  );
}

/**
 * The owning HelmRelease, linked to its deployment page when gs is enabled.
 * Named alone, with its namespace on a line of its own where it is not the
 * agent's, which the Resource card states.
 */
function DeployedByValue({ agent }: { agent: Agent }) {
  const deploymentDetailsRoute = useRouteRef(deploymentDetailsExternalRouteRef);

  const name = getHelmReleaseName(agent);
  if (!name) {
    // No Flux Helm labels: applied directly (kubectl, or a chart that doesn't
    // stamp them). Saying "n/a" is honest here — we know of no owner.
    return <NotAvailable />;
  }

  const agentNamespace = agent.getNamespace();
  const namespace = getHelmReleaseNamespace(agent) ?? agentNamespace ?? '';
  const label = `HelmRelease ${name}`;
  const href = deploymentDetailsRoute?.({
    installationName: agent.cluster,
    kind: 'helmrelease',
    namespace,
    name,
  });

  return (
    <Flex direction="column" gap="1">
      {href ? (
        <Link href={href} variant="body-medium">
          {label}
        </Link>
      ) : (
        <Text variant="body-medium" style={MONO}>
          {label}
        </Text>
      )}
      {namespace && namespace !== agentNamespace && (
        <Text variant="body-small" color="secondary">
          Namespace <span style={MONO}>{namespace}</span>
        </Text>
      )}
      <Text variant="body-small" color="secondary">
        Reconciling this agent's chart
      </Text>
    </Flex>
  );
}

export type AgentConfigurationCardProps = {
  agent: Agent;
  /** The page's installation, as the overview's model fact links with it. */
  installation: string;
  modelConfig?: ModelConfig;
  /** The serving layer's word on the model behind `modelConfig`, when it has one. */
  modelServing?: ClientServingSummary;
  /** A failed agent's root cause, which marks the field it is about. */
  failure?: AgentFailure;
  /** The Tools tab, which resolves the toolset this card summarises. */
  toolsHref?: string;
  /**
   * The runtime of a coding Harness, as a person names it, whose egress the
   * platform sets (`platformEgressRuntimeOf`): its origins are not the
   * agent's own Extra egress, so they show as the platform's. `null` for any
   * other runtime; `undefined` while the Harness is read, when no egress
   * shows rather than the wrong label.
   */
  platformEgressRuntime?: string | null;
  releaseDetailsUnavailable?: boolean;
};

/**
 * What the agent *is*, as its template defines it. Where it runs — the
 * installation in the page header, its namespace and name in the Resource
 * card, the Harness in the Status card — is not repeated here.
 *
 * Read-only here: the values behind it are changed through **Edit agent…** in
 * the header's actions, which goes through agent-manager as the person.
 */
export function AgentConfigurationCard({
  agent,
  installation,
  modelConfig,
  modelServing,
  failure,
  toolsHref,
  platformEgressRuntime,
  releaseDetailsUnavailable,
}: AgentConfigurationCardProps) {
  const namespace = agent.getNamespace();
  const egress = agent.getEgress();
  const egressPolicyRefs = agent.getEgressPolicyRefs();

  const metadata: Record<string, ReactNode> = {
    Model: (
      <ModelValue
        modelConfigName={agent.getModelConfigName()}
        modelConfig={modelConfig}
        modelServing={modelServing}
        installation={installation}
        namespace={namespace}
        isFailing={failure?.field === 'model'}
      />
    ),
    Tools: (
      <ToolsValue
        agent={agent}
        toolsHref={toolsHref}
        isFailing={failure?.field === 'tools'}
      />
    ),
    ...(egressPolicyRefs.length > 0 && {
      EgressPolicies: (
        <PickedEgressPolicies
          installation={installation}
          namespace={namespace}
          names={egressPolicyRefs}
          variant="body-medium"
        />
      ),
    }),
    ...(platformEgressRuntime && {
      [PLATFORM_EGRESS_COPY.label]: (
        <Text variant="body-medium">
          {egress.length > 0
            ? PLATFORM_EGRESS_COPY.listed(platformEgressRuntime, egress)
            : PLATFORM_EGRESS_COPY.unlisted(platformEgressRuntime)}
        </Text>
      ),
    }),
    ...(platformEgressRuntime === null &&
      egress.length > 0 && {
        'Extra egress': (
          <Flex direction="column" gap="1">
            {egress.map(origin => (
              <Text key={origin} variant="body-medium" style={MONO}>
                {origin}
              </Text>
            ))}
          </Flex>
        ),
      }),
    ...(!releaseDetailsUnavailable && {
      'Deployed by': <DeployedByValue agent={agent} />,
    }),
  };

  return (
    <InfoCard title="Configuration">
      <Box>
        <StructuredMetadataList
          metadata={metadata}
          fixedKeyColumnWidth="160px"
        />
      </Box>
    </InfoCard>
  );
}

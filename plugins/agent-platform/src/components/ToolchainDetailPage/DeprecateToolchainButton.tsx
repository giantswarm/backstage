import { useState } from 'react';
import {
  Alert,
  Button,
  DialogBody,
  DialogFooter,
  DialogHeader,
  Flex,
  Select,
  Text,
  TextField,
} from '@backstage/ui';
import { BusyDialog } from '@giantswarm/backstage-plugin-ui-react';
import { useTrackedMutation } from '@giantswarm/backstage-plugin-analytics-react';
import { useMusterPluginApi } from '@giantswarm/backstage-plugin-muster-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import type { AgentManagerClient } from '../../apis/AgentManagerClient';
import type { ToolchainManagerClient } from '../../apis/ToolchainManagerClient';
import { useAgentManagerClient } from '../../hooks/useAgentManager';
import { useToolchainManagerClient } from '../../hooks/useToolchainManager';
import {
  AGENT_MANAGER_TOOLS,
  agentManagerToolName,
} from '../../lib/agentManager';
import {
  musterToolSchemaQueryKey,
  musterToolchainsQueryKey,
} from '../../lib/queryKeys';
import {
  TOOLCHAIN_MANAGER_TOOLS,
  toolchainManagerToolName,
} from '../../lib/toolchainManager';
import type { ToolchainDescription } from '../../lib/toolchainManager';
import { ToolchainGrantPrompt } from '../ToolchainGrantPrompt';

type Props = {
  installation: string;
  toolchain: ToolchainDescription;
};

export function DeprecateToolchainButton(props: Props) {
  const agents = useAgentManagerClient(props.installation);
  const catalog = useToolchainManagerClient(props.installation);
  const muster = useMusterPluginApi();
  const { installation } = props;
  const usageTool = agentManagerToolName(AGENT_MANAGER_TOOLS.getToolchainUsage);
  const deprecationTool = toolchainManagerToolName(
    TOOLCHAIN_MANAGER_TOOLS.deprecateToolchain,
  );
  const usageCapability = useQuery({
    queryKey: musterToolSchemaQueryKey(installation, usageTool),
    queryFn: () => muster!.describeTool(usageTool, installation),
    enabled: Boolean(muster),
    staleTime: 60_000,
    retry: false,
  });
  const deprecationCapability = useQuery({
    queryKey: musterToolSchemaQueryKey(installation, deprecationTool),
    queryFn: () => muster!.describeTool(deprecationTool, installation),
    enabled: Boolean(muster),
    staleTime: 60_000,
    retry: false,
  });
  const [open, setOpen] = useState(false);
  if (
    !agents ||
    !catalog ||
    !usageCapability.data ||
    !deprecationCapability.data
  )
    return null;

  return (
    <>
      <Button variant="secondary" size="small" onPress={() => setOpen(true)}>
        Deprecate
      </Button>
      {open && (
        <DeprecationDialog
          {...props}
          agents={agents}
          catalog={catalog}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function DeprecationDialog({
  installation,
  toolchain,
  agents,
  catalog,
  onClose,
}: Props & {
  agents: AgentManagerClient;
  catalog: ToolchainManagerClient;
  onClose: () => void;
}) {
  const [wholeToolchain, setWholeToolchain] = useState(false);
  const [reason, setReason] = useState('');
  const { name, repository } = toolchain;
  const version = wholeToolchain ? undefined : toolchain.version;
  const queryClient = useQueryClient();
  const usage = useQuery({
    queryKey: ['toolchain-deprecation-usage', installation, name],
    queryFn: () => agents.getToolchainUsage(name),
    staleTime: 0,
    gcTime: 0,
    meta: { persist: false },
    retry: false,
  });
  const deprecation = useTrackedMutation({
    event: (
      result: Awaited<ReturnType<ToolchainManagerClient['deprecateToolchain']>>,
    ) =>
      result.changed
        ? { name: 'AgentPlatform.toolchainDeprecated', attributes: {} }
        : null,
    mutationFn: () =>
      catalog.deprecateToolchain({
        source: repository,
        name,
        version,
        reason: reason.trim() || undefined,
      }),
    onSuccess: result => {
      if (result.deprecated) {
        void queryClient.invalidateQueries({
          queryKey: musterToolchainsQueryKey(installation),
          refetchType: 'none',
        });
      }
    },
  });
  const complete = deprecation.data?.deprecated === true;

  return (
    <BusyDialog
      isOpen
      onOpenChange={open => {
        if (!open) {
          onClose();
          if (complete) {
            void queryClient.invalidateQueries({
              queryKey: musterToolchainsQueryKey(installation),
            });
          }
        }
      }}
      isBusy={deprecation.isPending}
    >
      {close => (
        <>
          <DialogHeader>Deprecate {name}</DialogHeader>
          <DialogBody>
            <Flex direction="column" gap="3">
              {complete ? (
                <Alert
                  status="success"
                  title={
                    version ? `${version} deprecated` : 'Toolchain deprecated'
                  }
                />
              ) : (
                <>
                  <Text>
                    New sessions will stop selecting the deprecated releases
                    from {repository}. Existing sessions keep their image.
                  </Text>
                  <Select
                    label="Scope"
                    options={[
                      { id: 'version', label: toolchain.version },
                      { id: 'all', label: 'All versions from this source' },
                    ]}
                    selectedKey={wholeToolchain ? 'all' : 'version'}
                    onSelectionChange={key => {
                      deprecation.reset();
                      setWholeToolchain(key === 'all');
                    }}
                    isDisabled={deprecation.isPending}
                  />
                  <TextField
                    label="Reason (optional)"
                    value={reason}
                    onChange={setReason}
                    isDisabled={deprecation.isPending}
                  />
                  {usage.isPending && <Text>Checking toolchain usage…</Text>}
                  {usage.isError && (
                    <>
                      <Alert
                        status="warning"
                        title="Usage could not be checked"
                        description={usage.error.message}
                      />
                      <Button
                        variant="secondary"
                        onPress={() => void usage.refetch()}
                      >
                        Retry usage check
                      </Button>
                    </>
                  )}
                  {usage.data && (
                    <>
                      <Text>
                        Usage visible to you across versions and sources:{' '}
                        {usage.data.agents.length} agent defaults and{' '}
                        {usage.data.sessions.length} sessions.
                      </Text>
                      {usage.data.agents.length > 0 && (
                        <ul aria-label="Agent defaults">
                          {usage.data.agents.map(agent => (
                            <li
                              key={JSON.stringify([
                                agent.namespace,
                                agent.name,
                                agent.toolchain,
                              ])}
                            >
                              {agent.namespace}/{agent.name} · {agent.toolchain}
                            </li>
                          ))}
                        </ul>
                      )}
                      {usage.data.sessions.length > 0 && (
                        <ul aria-label="Sessions">
                          {usage.data.sessions.map(session => (
                            <li
                              key={JSON.stringify([
                                session.namespace,
                                session.agent,
                                session.id,
                              ])}
                            >
                              {session.namespace}/{session.agent} · {session.id}
                            </li>
                          ))}
                        </ul>
                      )}
                      {Boolean(usage.data.unreadable?.length) && (
                        <Alert
                          status="warning"
                          title="Some usage could not be checked"
                          description={usage.data.unreadable?.join(' ')}
                        />
                      )}
                    </>
                  )}
                  {deprecation.data?.status && (
                    <ToolchainGrantPrompt
                      installation={installation}
                      answer={deprecation.data}
                      onConnected={() => deprecation.reset()}
                    />
                  )}
                  {deprecation.isError && (
                    <Alert
                      status="warning"
                      title="Deprecation failed"
                      description={deprecation.error.message}
                    />
                  )}
                </>
              )}
            </Flex>
          </DialogBody>
          <DialogFooter>
            <Button
              variant="secondary"
              onPress={close}
              isDisabled={deprecation.isPending}
            >
              {complete ? 'Close' : 'Cancel'}
            </Button>
            {!complete && (
              <Button
                onPress={() => deprecation.mutate()}
                isDisabled={
                  !usage.data ||
                  usage.isFetching ||
                  usage.isError ||
                  deprecation.isPending
                }
              >
                {wholeToolchain
                  ? 'Deprecate all versions'
                  : 'Deprecate version'}
              </Button>
            )}
          </DialogFooter>
        </>
      )}
    </BusyDialog>
  );
}

import { useApi } from '@backstage/core-plugin-api';
import { useTrackedMutation } from '@giantswarm/backstage-plugin-analytics-react';
import { musterApiRef } from '@giantswarm/backstage-plugin-muster-react';
import { connectorToolEvent } from '../../lib/connectorToolEvents';
import {
  type ConnectorWriteResult,
  DELETE_CONNECTOR_TOOL,
  RESTART_CONNECTOR_TOOL,
  SUSPEND_CONNECTOR_TOOL,
} from '../../lib/connectorManager';
import { useMusterMutationRefresh } from '../MusterInstanceProvider';

/**
 * The tools that act on a connector from its page: muster's, or
 * connector-manager's where it writes the installation's connectors.
 */
export type ConnectorActionTool =
  | 'core_mcpserver_delete'
  | 'core_service_start'
  | 'core_service_stop'
  | 'core_service_restart'
  | typeof DELETE_CONNECTOR_TOOL
  | typeof SUSPEND_CONNECTOR_TOOL
  | typeof RESTART_CONNECTOR_TOOL;

export type ConnectorToolCall = {
  tool: ConnectorActionTool;
  args: Record<string, unknown>;
};

/**
 * Runs a connector tool (activate, deactivate, reconnect, delete) through the
 * `/call` proxy route, refetches the reads once it went through, and reports
 * what it did to the connector: the event `useToolRun` reports for the same
 * tool run from its own page. Resolves to connector-manager's answer, parsed;
 * muster's text answer as it came.
 */
export function useConnectorToolCall<T extends ConnectorToolCall>(
  installation: string | undefined,
  onDone?: (call: T) => void,
) {
  const musterApi = useApi(musterApiRef);
  const refresh = useMusterMutationRefresh(installation);
  return useTrackedMutation({
    event: (_result, { tool, args }: T) =>
      connectorToolEvent(tool, args) ?? null,
    mutationFn: async ({ tool, args }: T) => {
      // connector-manager's writes are asked about in the consent dialog
      // where muster's approval needs the person.
      const throughConnectorManager = tool.startsWith('x_');
      const result = throughConnectorManager
        ? await musterApi.callTool(tool, args, installation, {
            urlElicitation: true,
          })
        : await musterApi.callTool(tool, args, installation);
      if (typeof result !== 'string' || !throughConnectorManager) {
        return result as ConnectorWriteResult | string | undefined;
      }
      try {
        return JSON.parse(result) as ConnectorWriteResult;
      } catch {
        return result;
      }
    },
    onSuccess: (_result, call) => {
      // muster writes the CR synchronously, so refetching now shows the spec
      // change (e.g. the Activate/Deactivate swap) instead of waiting for the
      // next 30s poll.
      refresh();
      onDone?.(call);
    },
  });
}

import { makeStyles } from '@material-ui/core';
import { Alert, Text, TextAreaField } from '@backstage/ui';
import {
  ConfirmDialog,
  fieldErrorProps,
  useOnDialogOpen,
} from '@giantswarm/backstage-plugin-ui-react';
import {
  MCPServer,
  connectorAuthName,
  isOrganizationServer,
  mutationErrorMessage,
} from '@giantswarm/backstage-plugin-muster-react';
import { MCP_SERVER_UPDATED } from '../../lib/connectorToolEvents';
import {
  type ConnectorWriteResult,
  DELETE_CONNECTOR_TOOL,
  pullRequestOf,
  RESTART_CONNECTOR_TOOL,
  SUSPEND_CONNECTOR_TOOL,
} from '../../lib/connectorManager';
import type { ConnectorWriter } from '../../hooks/useConnectorWriter';
import { toMcpServerDefinition } from '../../lib/gitops';
import { parseJsonDefinition } from '../../lib/definitionParsers';
import { DefinitionEditorDialog } from '../shared';
import { ConnectorCommitOutcome } from '../shared/ConnectorCommitOutcome';
import {
  type ConnectorManagerEdit,
  useConnectorEditWrite,
} from '../shared/hooks';
import {
  type ConnectorActionTool,
  useConnectorToolCall,
} from './useConnectorToolCall';

const useStyles = makeStyles({
  editField: {
    '& textarea': {
      fontFamily: 'monospace',
      fontSize: 12,
    },
    // A parse error's snippet keeps its line breaks.
    '& .bui-FieldError': {
      whiteSpace: 'pre-wrap',
    },
  },
});

export type LiveAction = {
  label: string;
  tool: ConnectorActionTool;
  args: Record<string, unknown>;
  /** One sentence saying what muster will actually do (shown in the confirm dialog). */
  description?: string;
  destructive?: boolean;
  /**
   * The confirm button's label, naming the action ("Turn off", "Remove") as
   * the platform's other confirms do. Defaults to "Delete" for a destructive
   * action and "Confirm" otherwise.
   */
  confirmLabel?: string;
  /**
   * connector-manager's mode `commit`: the action opens a pull request, and
   * the connector changes once it merges.
   */
  commit?: boolean;
};

/**
 * Confirm dialog for a live mutation against an ad-hoc (manually added) server.
 * On confirm it runs the muster tool through the `/call` proxy route. Only
 * Delete gets the destructive treatment: the lifecycle actions are undone by
 * their counterpart (Deactivate by Activate).
 */
export function ConfirmActionDialog({
  server,
  action,
  open,
  onClose,
  onDone,
}: {
  server: MCPServer;
  action: LiveAction | undefined;
  open: boolean;
  onClose: () => void;
  /** Called once muster has carried the action out. */
  onDone?: (action: LiveAction) => void;
}) {
  const mutation = useConnectorToolCall<LiveAction>(server.cluster, onDone);

  // Reset on open, not on close: the dialog keeps rendering while it fades
  // out, and `action` stays set for that reason too.
  useOnDialogOpen(open, () => mutation.reset());

  const run = () => {
    if (action) {
      mutation.mutate(action);
    }
  };
  const result =
    typeof mutation.data === 'object'
      ? (mutation.data as ConnectorWriteResult)
      : undefined;
  const pullRequest = pullRequestOf(result);

  return (
    <ConfirmDialog
      isOpen={open}
      onOpenChange={next => {
        if (!next) {
          onClose();
        }
      }}
      title={action?.label ?? ''}
      confirmLabel={
        action?.confirmLabel ?? (action?.destructive ? 'Delete' : 'Confirm')
      }
      destructive={action?.destructive}
      isBusy={mutation.isPending}
      error={mutation.error ? mutationErrorMessage(mutation.error) : undefined}
      isDone={mutation.isSuccess}
      onConfirm={run}
    >
      <Text as="p" variant="body-medium">
        {action?.destructive && action.commit && (
          <>
            Opens a pull request that removes the connector{' '}
            <code>{server.getName()}</code>. It is removed once the pull request
            merges.
          </>
        )}
        {action?.destructive && !action.commit && (
          <>
            Permanently removes the connector <code>{server.getName()}</code>{' '}
            from muster. This cannot be undone.
          </>
        )}
        {!action?.destructive && (
          <>
            {action?.description ? `${action.description} ` : ''}
            Runs <code>{action?.tool}</code> against{' '}
            <code>{connectorAuthName(server)}</code> on installation{' '}
            <code>{server.cluster}</code>.
          </>
        )}
      </Text>
      {mutation.isSuccess && action?.commit && (
        <ConnectorCommitOutcome
          pullRequest={pullRequest}
          commit={result?.commit}
          next={result?.next}
        />
      )}
      {mutation.isSuccess && !action?.commit && (
        <Alert
          status="success"
          description="Done. The connection status may take a few seconds to settle."
        />
      )}
    </ConfirmDialog>
  );
}

/**
 * Ad-hoc server edit dialog: a JSON editor seeded from the existing server,
 * validated via `core_mcpserver_validate` and saved with `writeConnectorEdit`:
 * with `connectorManagerEdit`, through connector-manager's `update_connector` at the
 * connector's location and with the version it was opened at; else through
 * muster's split writes (the connection via `core_mcpserver_connect`, the
 * rest via `core_mcpserver_update`; one update on an older muster). New
 * servers are added through the "Register server" flow instead.
 */
export function AdHocServerDialog({
  server,
  open,
  onClose,
  connectorManagerEdit,
}: {
  server: MCPServer;
  open: boolean;
  onClose: () => void;
  connectorManagerEdit?: ConnectorManagerEdit;
}) {
  const classes = useStyles();
  const save = useConnectorEditWrite(server.cluster, connectorManagerEdit);
  return (
    <DefinitionEditorDialog
      open={open}
      onClose={onClose}
      installation={server.cluster}
      title={<>Edit as JSON — {server.getName()}</>}
      description="Edit the connector."
      seed={() => JSON.stringify(toMcpServerDefinition(server), null, 2)}
      parse={parseJsonDefinition}
      renderEditor={({ value, onChange, error, blurProps }) => (
        <TextAreaField
          label="Connector definition (JSON)"
          className={classes.editField}
          rows={12}
          value={value}
          onChange={onChange}
          {...blurProps}
          {...fieldErrorProps(error)}
        />
      )}
      validateTool="core_mcpserver_validate"
      saveTool={save}
      saveTracking={{ event: MCP_SERVER_UPDATED }}
      savedMessage="Saved."
    />
  );
}

/**
 * Why Reconnect is not offered for an OAuth server waiting on a per-user
 * sign-in (see `serverLiveActions`).
 */
export const OAUTH_SIGN_IN_GATE =
  'This connector signs in per user session (OAuth), which reconnecting ' +
  'cannot do. Use “Sign in” in the page header.';

type ServerLiveActions = {
  activate?: LiveAction;
  deactivate?: LiveAction;
  reconnect?: LiveAction;
  reconnectGate?: string;
  /**
   * None for an organization's server where muster writes, which deletes
   * only its own.
   */
  remove?: LiveAction;
};

/**
 * The live lifecycle and CRUD actions for an ad-hoc server, each as the tool
 * call its confirm dialog runs, through the installation's writer: muster's
 * `core_service_*` and `core_mcpserver_delete`, or connector-manager's
 * `suspend_connector`, `restart_connector` and `delete_connector` at the
 * connector's location (mode `commit` for one connectorManagerEdit in git, without
 * Reconnect). None for a Platform server where connector-manager writes, nor
 * while the writer is not known. Activate and Deactivate are two directions of
 * one switch, so exactly one is set; Reconnect exists only for an active
 * server (muster refuses it while suspended) and carries the reason it is
 * refused for an OAuth server waiting on a per-user sign-in.
 */
export function serverLiveActions(
  server: MCPServer,
  writer: ConnectorWriter = { kind: 'muster' },
): ServerLiveActions {
  if (writer.kind === 'connector-manager') {
    return connectorManagerLiveActions(server, writer);
  }
  if (writer.kind !== 'muster') {
    return {};
  }
  // muster's key: the `core_service_*` tools take an organization's server
  // as `<namespace>/<name>`.
  const name = connectorAuthName(server);
  // muster refuses a reconnect (core_service_restart) for an OAuth server in
  // `Auth Required`: authentication is session-scoped, so only the sign-in
  // flow (core_auth_login) can connect it. The gate is deliberately
  // state-scoped, not `auth.type === 'oauth'` alone — reconnecting a failed
  // OAuth server is a valid retry.
  const oauthSignInGated =
    server.getAuth()?.type === 'oauth' && server.getState() === 'Auth Required';
  const remove: LiveAction | undefined = isOrganizationServer(server)
    ? undefined
    : {
        label: `Delete ${name}`,
        tool: 'core_mcpserver_delete',
        args: { name },
        destructive: true,
      };
  if (server.getSuspended()) {
    return {
      activate: {
        label: `Activate ${name}`,
        tool: 'core_service_start',
        args: { name },
        description: 'Muster connects it again and keeps it connected.',
      },
      remove,
    };
  }
  return {
    deactivate: {
      label: `Deactivate ${name}`,
      tool: 'core_service_stop',
      args: { name },
      description:
        'Muster disconnects it and keeps it off until it is activated again.',
    },
    reconnect: {
      label: `Reconnect ${name}`,
      tool: 'core_service_restart',
      args: { name },
      description:
        'Muster opens a fresh session to it and re-runs tool discovery.',
    },
    reconnectGate: oauthSignInGated ? OAUTH_SIGN_IN_GATE : undefined,
    remove,
  };
}

/** {@link serverLiveActions} where connector-manager writes. */
function connectorManagerLiveActions(
  server: MCPServer,
  writer: Extract<ConnectorWriter, { kind: 'connector-manager' }>,
): ServerLiveActions {
  const { location } = writer;
  const commit = Boolean(writer.kustomization);
  const args = commit ? { ...location, mode: 'commit' } : { ...location };
  const remove: LiveAction = {
    label: `Delete ${location.name}`,
    tool: DELETE_CONNECTOR_TOOL,
    args,
    destructive: true,
    commit,
  };
  if (server.getSuspended()) {
    return {
      activate: {
        label: `Activate ${location.name}`,
        tool: SUSPEND_CONNECTOR_TOOL,
        args: { ...args, suspended: false },
        description: commit
          ? 'Opens a pull request that turns it on; Muster connects it again once the pull request merges.'
          : 'Muster connects it again and keeps it connected.',
        commit,
      },
      remove,
    };
  }
  const oauthSignInGated =
    server.getAuth()?.type === 'oauth' && server.getState() === 'Auth Required';
  return {
    deactivate: {
      label: `Deactivate ${location.name}`,
      tool: SUSPEND_CONNECTOR_TOOL,
      args: { ...args, suspended: true },
      description: commit
        ? 'Opens a pull request that turns it off; Muster disconnects it once the pull request merges.'
        : 'Muster disconnects it and keeps it off until it is activated again.',
      commit,
    },
    ...(!commit && {
      reconnect: {
        label: `Reconnect ${location.name}`,
        tool: RESTART_CONNECTOR_TOOL,
        args,
        description:
          'Muster opens a fresh session to it and re-runs tool discovery.',
      },
      reconnectGate: oauthSignInGated ? OAUTH_SIGN_IN_GATE : undefined,
    }),
    remove,
  };
}

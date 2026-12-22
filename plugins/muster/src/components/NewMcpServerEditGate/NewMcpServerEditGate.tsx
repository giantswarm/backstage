import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Link } from '@backstage/core-components';
import { useRouteRef } from '@backstage/frontend-plugin-api';
import {
  EmptyStateCard,
  LoadingIndicator,
  WizardFrame,
} from '@giantswarm/backstage-plugin-ui-react';
import {
  connectorDisplayNameOn,
  isOrganizationServer,
  type MCPServer,
  mcpServerDisplayNames,
  organizationServersNamed,
  musterOwnServer,
  serverRowDisplayName,
} from '@giantswarm/backstage-plugin-muster-react';
import {
  editMcpServerRouteRef,
  editMcpServerSignInRouteRef,
  editMcpServerTestRouteRef,
  editOrganizationMcpServerRouteRef,
  editOrganizationMcpServerSignInRouteRef,
  editOrganizationMcpServerTestRouteRef,
  newMcpServerRouteRef,
  newMcpServerSignInRouteRef,
  newMcpServerTestRouteRef,
} from '../../routes';
import { isGitOpsManaged } from '../../lib/gitops';
import { useConnectorWriter } from '../../hooks/useConnectorWriter';
import {
  connectorEditBlock,
  SESSION_EDIT_REASON,
} from '../ConnectorPage/connectorEdit';
import { useMusterInstance, useMusterSession } from '../MusterInstanceProvider';
import { useNewMcpServerForm } from '../NewMcpServerFormProvider';
import { useConnectorListPaths } from '../shared/hooks';

/** The connector wizard's steps, by the path segment each has. */
export type ConnectorWizardStep = 'connect' | 'sign-in' | 'test';

/**
 * A wizard step's address: the registration's (`new[/<step>]`), or, for a
 * run that edits a registered connector, the edit's under the connector's
 * own address (`<installation>/<server>/edit[/<step>]`), so a reload, a
 * shared link or the browser's history lands in the same edit on the same
 * installation. An organization's connector (`namespace`) has its steps
 * under its own address (`<installation>/-/<namespace>/<server>/edit[/<step>]`).
 * `namespace` is a required key: leaving it out of an organization's edit
 * would lead to muster's own connector of that name. Undefined while the
 * routes are unbound.
 */
export type ConnectorWizardLinks = (
  step: ConnectorWizardStep,
  edited?: {
    name: string | undefined;
    installation: string | undefined;
    namespace: string | undefined;
  },
) => string | undefined;

/**
 * The organization's server `name` in `namespace` on `installation`, the
 * one an organization connector's edit address names.
 */
function organizationServerAt(
  servers: readonly MCPServer[],
  installation: string | undefined,
  namespace: string,
  name: string | undefined,
): MCPServer | undefined {
  return servers.find(
    server =>
      server.cluster === installation &&
      isOrganizationServer(server) &&
      server.getNamespace() === namespace &&
      server.getName() === name,
  );
}

/**
 * What people call the connector a wizard run edits: an organization's by
 * its own server, as names may repeat across organizations; muster's own
 * by its name on the installation.
 */
export function wizardServerDisplayName(
  servers: readonly MCPServer[],
  installation: string | undefined,
  name: string,
  namespace: string | undefined,
): string {
  if (!namespace) {
    return connectorDisplayNameOn(servers, installation, name);
  }
  const server = organizationServerAt(servers, installation, namespace, name);
  return server
    ? serverRowDisplayName(
        { kind: 'server', server },
        mcpServerDisplayNames(
          servers.filter(entry => entry.cluster === installation),
        ),
      )
    : name;
}

/** The organization's server of the run's edit, by its namespace. */
export function wizardOrganizationServer(
  servers: readonly MCPServer[],
  installation: string | undefined,
  namespace: string | undefined,
  name: string | undefined,
): MCPServer | undefined {
  return namespace
    ? organizationServerAt(servers, installation, namespace, name)
    : undefined;
}

/**
 * The Connectors tab's list, where leaving the wizard lands. The wizard is routed under the
 * tab, so the tab's own route always resolves here.
 */
export function useConnectorsListHref(): string {
  const { connectors } = useConnectorListPaths();
  if (!connectors) {
    throw new Error('The connector wizard is not mounted under its tab');
  }
  return connectors;
}

export function useConnectorWizardLinks(): ConnectorWizardLinks {
  const newConnect = useRouteRef(newMcpServerRouteRef);
  const newSignIn = useRouteRef(newMcpServerSignInRouteRef);
  const newTest = useRouteRef(newMcpServerTestRouteRef);
  const editConnect = useRouteRef(editMcpServerRouteRef);
  const editSignIn = useRouteRef(editMcpServerSignInRouteRef);
  const editTest = useRouteRef(editMcpServerTestRouteRef);
  const organizationConnect = useRouteRef(editOrganizationMcpServerRouteRef);
  const organizationSignIn = useRouteRef(
    editOrganizationMcpServerSignInRouteRef,
  );
  const organizationTest = useRouteRef(editOrganizationMcpServerTestRouteRef);
  return useMemo(() => {
    const registration = {
      connect: newConnect,
      'sign-in': newSignIn,
      test: newTest,
    };
    const edit = {
      connect: editConnect,
      'sign-in': editSignIn,
      test: editTest,
    };
    const organization = {
      connect: organizationConnect,
      'sign-in': organizationSignIn,
      test: organizationTest,
    };
    return (step, edited) => {
      if (edited?.name && edited.installation && edited.namespace) {
        return organization[step]?.({
          installation: edited.installation,
          namespace: edited.namespace,
          server: edited.name,
        });
      }
      if (edited?.name && edited.installation) {
        return edit[step]?.({
          installation: edited.installation,
          server: edited.name,
        });
      }
      return registration[step]?.();
    };
  }, [
    newConnect,
    newSignIn,
    newTest,
    editConnect,
    editSignIn,
    editTest,
    organizationConnect,
    organizationSignIn,
    organizationTest,
  ]);
}

/**
 * Keeps the wizard's edit state and the address in agreement, around every
 * wizard step. The address is the source of truth for *which* server is
 * edited (`<installation>/<server>/edit[/<step>]`); the form provider holds
 * the edit itself.
 *
 * - An edit address and the provider not editing that server on its
 *   installation: seed it from that installation's server list (a progress
 *   indicator while that loads, an empty state when there is no such server
 *   or the wizard cannot edit it). The muster providers are pinned to the
 *   address's installation (`MusterSubPage`), so where it runs no muster the
 *   section can show, an empty state says so.
 * - An edit address for a GitOps-managed server: Git owns it, so the wizard
 *   is never offered (an empty state points back to the list, whose
 *   Edit/Remove leads to its source) — not even through a typed or shared
 *   link.
 * - A registration address while the provider is editing: the edit is over
 *   (the browser's back button, a bookmarked "new" link), so it is reset —
 *   which brings back an unfinished registration the edit set aside. Except
 *   after this run has saved the server: a registration's earlier steps are
 *   registration addresses, so the browser's Back from Test lands on them,
 *   and the run continues as an edit of the server it just created (sent to
 *   the same step's edit address) instead of emptying the form into a
 *   registration that would fail with "already exists".
 * - The header's installation switching mid-registration after a save: the
 *   server lives on the installation it was saved on, so the edit ends and
 *   the user is sent back to the server list, rather than an update silently
 *   targeting another installation.
 *
 * Its own states (reading, not found, blocked) render in the shell's wizard
 * frame with the shell's empty-state card, named like the edit frame they
 * stand in for, so the title does not shift when the wizard takes over.
 */
export function NewMcpServerEditGate({
  step,
  children,
}: {
  /** The step this gate stands around. */
  step: ConnectorWizardStep;
  children: ReactNode;
}) {
  const navigate = useNavigate();
  const wizardLinks = useConnectorWizardLinks();
  const connectorsHref = useConnectorsListHref();
  // Set on the edit addresses only; `namespace` on an organization
  // connector's.
  const {
    server: editName,
    installation: editInstallation,
    namespace: editNamespace,
  } = useParams();
  const { authenticated, pending: sessionPending } = useMusterSession();
  const {
    activeInstallation,
    mcpServers,
    isLoading,
    isLoadingInstallations,
    isLoadingServerKeys,
  } = useMusterInstance();
  // The address names an installation the section cannot show (muted, or
  // running no muster): the providers, pinned to it, resolved none.
  const elsewhere =
    Boolean(editName) &&
    !isLoadingInstallations &&
    editInstallation !== activeInstallation;
  const {
    registeredName,
    registeredInstallation,
    registeredNamespace,
    lastSave,
    startEdit,
    reset,
  } = useNewMcpServerForm();

  // An organization connector's address names its server. Else muster's own
  // server of that name (a family member included), which the wizard edits;
  // else the one organization's of that name, which muster does not let it
  // change, once muster's keys tell the two apart.
  const organizations =
    editName && !editNamespace
      ? organizationServersNamed(
          mcpServers.filter(s => s.cluster === editInstallation),
          editName,
        )
      : [];
  const server = editNamespace
    ? wizardOrganizationServer(
        mcpServers,
        editInstallation,
        editNamespace,
        editName,
      )
    : (musterOwnServer(mcpServers, editInstallation, editName) ??
      (!isLoadingServerKeys && organizations.length === 1
        ? organizations[0]
        : undefined));
  const gitOpsManaged = server ? isGitOpsManaged(server) : false;
  // Who writes it: connector-manager under its owner where it runs, else
  // muster.
  const writer = useConnectorWriter(server, editInstallation, {
    enabled: authenticated,
  });
  // What people call the connector; the URL keeps its resource name.
  const shownName = editName
    ? wizardServerDisplayName(
        mcpServers,
        editInstallation,
        editName,
        editNamespace,
      )
    : undefined;
  const inSync =
    !gitOpsManaged &&
    (editName
      ? registeredName === editName &&
        registeredInstallation === editInstallation &&
        registeredNamespace === editNamespace
      : !registeredName);
  let blocker: string | undefined;
  let deciding = false;
  if (server && !gitOpsManaged) {
    // Not before the session is known, nor while the writer is asked or,
    // where connector-manager writes, its read of the connector (the version
    // the edit starts from) is pending.
    deciding =
      sessionPending ||
      (authenticated &&
        (writer.kind === 'pending' ||
          (writer.kind === 'connector-manager' &&
            writer.connectorReadPending)));
    // An organization's connector is written through the session alone.
    blocker =
      !authenticated && editNamespace
        ? SESSION_EDIT_REASON
        : connectorEditBlock({ kind: 'server', server }, true, writer)?.reason;
  }
  // Saved by this run and the param lost (Back from Test after a create).
  const resumeSaved = !editName && Boolean(registeredName && lastSave);

  // One effect, in priority order: an installation switch ends the edit
  // before anything could re-seed it from the newly selected installation.
  const previousInstallation = useRef(activeInstallation);
  useEffect(() => {
    const switched =
      previousInstallation.current !== undefined &&
      previousInstallation.current !== activeInstallation;
    previousInstallation.current = activeInstallation;
    if (switched && registeredName) {
      reset();
      navigate(connectorsHref);
      return;
    }
    if (inSync) {
      return;
    }
    if (resumeSaved && registeredName) {
      const resumed = wizardLinks(step, {
        name: registeredName,
        installation: registeredInstallation,
        namespace: registeredNamespace,
      });
      if (resumed) {
        navigate(resumed, { replace: true });
      }
    } else if (!editName) {
      reset();
    } else if (server && !blocker && !deciding && !gitOpsManaged) {
      startEdit(
        server,
        writer.kind === 'connector-manager'
          ? { ref: writer.ref, etag: writer.etag }
          : undefined,
      );
    }
  }, [
    activeInstallation,
    registeredName,
    registeredInstallation,
    registeredNamespace,
    inSync,
    resumeSaved,
    editName,
    server,
    gitOpsManaged,
    blocker,
    deciding,
    writer,
    reset,
    startEdit,
    connectorsHref,
    navigate,
    wizardLinks,
    step,
  ]);

  if (inSync) {
    return <>{children}</>;
  }

  const backToServers = <Link to={connectorsHref}>Back to connectors</Link>;

  let body: ReactNode;
  if (elsewhere) {
    body = (
      <EmptyStateCard
        title="Environment not available"
        description={`The link edits "${editName}" on ${editInstallation}, but connectors on ${editInstallation} cannot be read here. It may be turned off under Cluster access, or run no muster.`}
        actions={backToServers}
      />
    );
  } else if (
    editName &&
    !server &&
    !isLoading &&
    !isLoadingInstallations &&
    !isLoadingServerKeys
  ) {
    body = (
      <EmptyStateCard
        title="Connector not found"
        description={`There is no connector "${editName}" on ${
          editInstallation ?? 'this environment'
        }.`}
        actions={backToServers}
      />
    );
  } else if (gitOpsManaged) {
    body = (
      <EmptyStateCard
        title="This connector is managed in Git"
        description={`"${shownName}" is applied from a GitOps repository, so changes are made there, not in the portal. Its Edit/Remove on the connector list links to its source.`}
        actions={backToServers}
      />
    );
  } else if (blocker && !deciding) {
    body = (
      <EmptyStateCard
        title="This connector can't be edited here"
        description={blocker}
        actions={backToServers}
      />
    );
  } else {
    // Seeding (or resetting) takes one render; the steps must not render in
    // between, or their guards would redirect on a half-seeded form.
    body = <LoadingIndicator label="Reading the connector…" />;
  }

  return (
    <WizardFrame
      title={editName ? 'Edit connector' : 'Add connector'}
      documentTitle={
        shownName ? [`Edit ${shownName}`, 'Connectors'] : undefined
      }
      context={
        shownName
          ? `Customize / Connectors / ${shownName}`
          : 'Customize / Connectors'
      }
      closeHref={connectorsHref}
    >
      {body}
    </WizardFrame>
  );
}

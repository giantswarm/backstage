import { Alert } from '@backstage/ui';

import {
  AGENT_MANAGER_SERVER,
  AgentManagerError,
  AgentManagerNotConnectedError,
} from '../../lib/agentManager';
import {
  MODEL_MANAGER_SERVER,
  ModelManagerNotConnectedError,
  ModelManagerToolError,
} from '../../lib/modelManagerBackends';
import {
  MusterInputNotAcceptedError,
  PortalSessionEndedError,
} from '@giantswarm/backstage-plugin-muster-react';
import { ConnectAgentManagerAlert } from '../ConnectAgentManagerAlert';
import { PortalSessionEndedAlert } from '../PortalSessionEndedAlert';
import { KeyNotSavedError } from '../../lib/resourceResults';

/**
 * Why a write to an organization's objects through agent-manager or
 * model-manager failed, in words that say what to do: an ended portal session
 * says so, a muster session without the manager offers the sign-in, its refusal
 * of a person who may not make the change names the organization's admins,
 * and any other failure is said as it came.
 */
export function OrganizationWriteError({
  error,
  installation,
  organization,
  signInAction,
  adminAction,
  title,
  onSignedIn,
}: {
  error: Error;
  installation: string;
  /** The organization the object is in, when it is one's. */
  organization?: string;
  /** What waits for the sign-in, e.g. "An organization's models are saved". */
  signInAction: string;
  /** What only an admin does, e.g. "sets its default model". */
  adminAction: string;
  /** The heading of any other failure. */
  title: string;
  /** Clears the error once the person signed in to the manager. */
  onSignedIn: () => void;
}) {
  if (error instanceof PortalSessionEndedError) {
    return <PortalSessionEndedAlert />;
  }
  if (error instanceof KeyNotSavedError) {
    return <Alert status="info" description={error.message} />;
  }
  if (
    error instanceof ModelManagerToolError &&
    error.cause instanceof MusterInputNotAcceptedError
  ) {
    return <Alert status="info" description="Cancelled. Nothing was saved." />;
  }
  // The call declares no URL elicitation, so a missing sign-in comes back
  // as this error, with the sign-in offered here.
  if (
    error instanceof AgentManagerNotConnectedError ||
    error instanceof ModelManagerNotConnectedError
  ) {
    return (
      <ConnectAgentManagerAlert
        installation={installation}
        server={
          error instanceof ModelManagerNotConnectedError
            ? MODEL_MANAGER_SERVER
            : undefined
        }
        message={error.message}
        action={signInAction}
        signInRequired={error.signInRequired}
        onSignedIn={onSignedIn}
      />
    );
  }
  if (
    organization &&
    (error instanceof AgentManagerError ||
      error instanceof ModelManagerToolError) &&
    error.code === 'forbidden'
  ) {
    const manager =
      error instanceof ModelManagerToolError
        ? MODEL_MANAGER_SERVER
        : AGENT_MANAGER_SERVER;
    return (
      <Alert
        status="danger"
        title="Not permitted"
        description={`Only an admin of the organization ${organization} ${adminAction}. Ask one of its admins to make the change, or to make you an admin. ${manager} answered: ${error.message}`}
      />
    );
  }
  return <Alert status="danger" title={title} description={error.message} />;
}

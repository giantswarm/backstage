import { CONNECTOR_MANAGER_SERVER } from '@giantswarm/backstage-plugin-gs-common';
import {
  type MusterApi,
  MusterInputNotAcceptedError,
  MusterInputRequiredError,
} from '@giantswarm/backstage-plugin-muster-react';

import { credentialPagePurpose, isToolNotFound } from './musterTools';
import { KeyNotSavedError, type ResourceResult } from './resourceResults';

const LIST_CONNECTORS = `x_${CONNECTOR_MANAGER_SERVER}_list_connectors`;
const REPLACE_CREDENTIAL = `x_${CONNECTOR_MANAGER_SERVER}_replace_connector_credential`;

type ConnectorOwner = { organization: string; public?: boolean };

export type ConnectorCredentialReference = {
  secret: string;
  key: string;
  status: 'unconfirmed' | 'connected' | 'applied';
  rotatable: boolean;
};

export type CredentialConnector = {
  name: string;
  namespace: string;
  credentialReferences?: ConnectorCredentialReference[];
  permissions?: { updateConnector?: boolean };
};

export async function listCredentialConnectors(
  api: MusterApi,
  installation: string,
  owner: ConnectorOwner,
): Promise<CredentialConnector[]> {
  try {
    const result = await api.callTool(LIST_CONNECTORS, owner, installation);
    const listing = (
      typeof result === 'string' ? JSON.parse(result) : result
    ) as {
      connectors: CredentialConnector[];
    };
    return listing.connectors;
  } catch (error) {
    if (isToolNotFound(error)) {
      return [];
    }
    throw error;
  }
}

export async function replaceConnectorCredential(
  api: MusterApi,
  installation: string,
  args: ConnectorOwner & {
    name: string;
    requestId: string;
    mode?: 'apply' | 'commit';
  },
): Promise<ResourceResult> {
  try {
    const result = await api.callTool(REPLACE_CREDENTIAL, args, installation, {
      urlElicitation: true,
      waitForPage: true,
      pagePurpose: credentialPagePurpose,
    });
    return (
      typeof result === 'string' ? JSON.parse(result) : result
    ) as ResourceResult;
  } catch (error) {
    if (
      error instanceof MusterInputNotAcceptedError ||
      (error instanceof Error &&
        error.message === 'conflict: credential replacement was cancelled')
    ) {
      throw new KeyNotSavedError({ cause: error, cancelled: true });
    }
    if (error instanceof MusterInputRequiredError) {
      throw new KeyNotSavedError({ cause: error });
    }
    throw error;
  }
}

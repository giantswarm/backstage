import type { AgentManagerClient } from '../../apis/AgentManagerClient';
import { AgentManagerCredentialsFixtureApi } from '../../apis/fixtures/AgentManagerCredentialsFixtureApi';
import type { AgentManagerFixtureState } from '../../apis/fixtures/agentManagerFixtureState';
import { preparedCredentialOperation } from '../credentialOperations';
import type { OrganizationModelRequest } from '../organizations';

/**
 * Adds a model to one of an organization's namespaces on the fixture
 * agent-manager, as a person does: `set_organization_model` prepares the
 * credential operation, and the credential form saves its key, which writes
 * the model.
 */
export async function saveFixtureModel(
  client: AgentManagerClient,
  state: AgentManagerFixtureState,
  installation: string,
  request: OrganizationModelRequest,
): Promise<void> {
  const credentials = new AgentManagerCredentialsFixtureApi(state);
  const operation = preparedCredentialOperation(
    await client.setOrganizationModel(request),
  )!;
  const read = await credentials.getOperation(installation, operation);
  const [pair] = read.operation.result!.credentials!;
  await credentials.saveOperation(installation, operation, read.etag, [
    { secret: pair.secret, key: pair.key, value: 'a value' },
  ]);
}

import { AgentManagerError } from './agentManager';
import { credentialRequestErrorMessage } from './credentialRequestErrors';

describe('credentialRequestErrorMessage', () => {
  it('explains why GitOps credential writes are unavailable', () => {
    const error = new AgentManagerError(
      'invalid_request',
      'credential-api: unsupported mode: apply, or commit where the installation allows it',
    );

    expect(credentialRequestErrorMessage(error)).toContain(
      'The platform team can configure the approved SOPS recipients.',
    );
  });

  it('keeps the manager’s reason for another invalid request', () => {
    const error = new AgentManagerError('invalid_request', 'a key is required');

    expect(credentialRequestErrorMessage(error)).toBe(
      'The credential request was rejected before anything was written. agent-manager answered: a key is required',
    );
  });
});

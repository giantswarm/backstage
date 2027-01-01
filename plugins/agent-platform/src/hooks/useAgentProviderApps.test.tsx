import { renderHook } from '@testing-library/react';

import { useAgentProviderApps } from './useAgentProviderApps';

const mockInfo = jest.fn();
const mockAgent = jest.fn();
const mockPolicies = jest.fn();
const mockStatus = jest.fn();
jest.mock('./useAgentManager', () => ({
  useAgentManagerInfo: (...args: unknown[]) => mockInfo(...args),
}));
jest.mock('./useAgentManagerAgent', () => ({
  useAgentManagerAgent: (...args: unknown[]) => mockAgent(...args),
}));
jest.mock('./useAgentManagerEgressPolicies', () => ({
  useAgentManagerEgressPolicies: (...args: unknown[]) => mockPolicies(...args),
}));
jest.mock('@giantswarm/backstage-plugin-muster-react', () => ({
  useMcpServersAwaitingSignIn: (...args: unknown[]) => mockStatus(...args),
}));

const AGENT = { namespace: 'org-acme', name: 'reviewer' };
const muster = (path: string) => ({
  credentialProvider: { name: 'muster.giantswarm.io', path },
});
const policy = (name: string, ...destinations: object[]) => ({
  name,
  namespace: 'org-acme',
  destinations,
});

/** As the platform chart derives them: two forges and the ChatGPT login. */
const POLICIES = [
  policy('gitlab', {
    origin: 'https://gitlab.example.com',
    ...muster('gitlab/git'),
    overrides: [{ pathPrefix: '/api/', ...muster('gitlab/api') }],
  }),
  policy(
    'github',
    { origin: 'https://github.com', ...muster('github/git') },
    { origin: 'https://api.github.com', ...muster('github/api') },
    { origin: 'https://plain.example.com', credentialSecret: 'token' },
  ),
  policy('chatgpt', {
    origin: 'https://chatgpt.com',
    overrides: [
      { pathPrefix: '/backend-api/codex/', ...muster('chatgpt/api') },
    ],
  }),
  policy('other', {
    origin: 'https://other.example.com',
    credentialProvider: { name: 'vault.example.com', path: 'github/api' },
  }),
];

const GRANTS = [
  { name: 'chatgpt', status: 'connected' },
  { name: 'github', status: 'connected' },
  { name: 'gitlab', status: 'auth_required' },
];

function picking(...egressPolicyRefs: string[]) {
  mockAgent.mockReturnValue({ agent: { egressPolicyRefs }, isLoading: false });
}

const read = () =>
  renderHook(() => useAgentProviderApps('gazelle', AGENT)).result.current;

describe('useAgentProviderApps', () => {
  beforeEach(() => {
    mockInfo.mockReturnValue({ isLoading: false });
    mockPolicies.mockReturnValue({
      supported: true,
      egressPolicies: POLICIES,
      isLoading: false,
    });
    mockStatus.mockImplementation((_, { apps }: { apps: string[] }) => ({
      providerApps: GRANTS.filter(grant => apps.includes(grant.name)),
      isLoading: false,
      isAvailable: true,
    }));
  });

  it('names each App of the policies the agent picks once, with the person’s grant', () => {
    picking('github', 'gitlab');

    expect(read()).toEqual({
      apps: [
        { name: 'github', status: 'connected' },
        { name: 'gitlab', status: 'auth_required' },
      ],
      isLoading: false,
    });
  });

  it('reads the credential of a path override', () => {
    picking('chatgpt');

    expect(read().apps.map(app => app.name)).toEqual(['chatgpt']);
  });

  it.each([
    ['a credential of another provider than muster', ['other']],
    ['no policy', []],
  ])('is empty for an agent that picks %s', (_, refs) => {
    picking(...refs);

    expect(read()).toEqual({ apps: [], isLoading: false });
  });

  it.each([
    [
      'the agent is gone',
      () =>
        mockAgent.mockReturnValue({
          isLoading: false,
          failure: { kind: 'refused', message: 'agent not found' },
        }),
      'agent not found',
    ],
    [
      'agent-manager lists no policies',
      () => {
        picking('github');
        mockPolicies.mockReturnValue({
          supported: false,
          egressPolicies: [],
          isLoading: false,
        });
      },
      'agent-manager does not report the agent’s EgressPolicies',
    ],
    [
      'muster’s status is unreadable',
      () => {
        picking('github');
        mockStatus.mockReturnValue({
          providerApps: [],
          isLoading: false,
          isAvailable: false,
        });
      },
      'muster does not report your connected services',
    ],
  ])('says why when %s', (_, arrange, failure) => {
    arrange();

    expect(read()).toEqual({ apps: [], isLoading: false, failure });
  });

  it('reads nothing without an agent', () => {
    mockAgent.mockReturnValue({ agent: undefined, isLoading: false });

    expect(
      renderHook(() => useAgentProviderApps('gazelle', undefined)).result
        .current,
    ).toEqual({ apps: [], isLoading: false });
    expect(mockAgent).toHaveBeenLastCalledWith(undefined, '', '');
  });
});

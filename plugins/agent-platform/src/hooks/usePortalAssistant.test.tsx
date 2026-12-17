import { renderHook } from '@testing-library/react';
import type { AgentRow } from '../components/AgentsDataProvider';
import { usePortalAssistant } from './usePortalAssistant';

let configured: string | undefined;
let configLoading = false;
jest.mock('@giantswarm/backstage-plugin-gs-react', () => ({
  useSignedInConfig: () => ({
    config: {
      getOptionalString: (key: string) =>
        key === 'agentPlatform.metaAgents.portalAssistant'
          ? configured
          : undefined,
    },
    isLoading: configLoading,
  }),
}));

let rows: AgentRow[] = [];
let agentsLoading = false;
jest.mock('../components/AgentsDataProvider', () => ({
  useAgents: () => ({ rows, isLoading: agentsLoading, isLoadingMore: false }),
}));

let defaultIds = new Set<string>();
const askedInstallations: string[][] = [];
jest.mock('./useAgentManager', () => ({
  useDefaultAgentIds: (installations: string[]) => {
    askedInstallations.push(installations);
    return defaultIds;
  },
}));

function agent(
  installation: string,
  namespace: string,
  technicalName: string,
  extra: Partial<AgentRow> = {},
): AgentRow {
  return {
    id: `${installation}/${namespace}/${technicalName}`,
    installation,
    namespace,
    technicalName,
    name: technicalName,
    readiness: 'ready',
    ...extra,
  } as AgentRow;
}

const helper = agent('meadow', 'kagent', 'helper');
const fallback = agent('meadow', 'kagent', 'default-agent');

describe('usePortalAssistant', () => {
  beforeEach(() => {
    configured = undefined;
    configLoading = false;
    agentsLoading = false;
    rows = [helper, fallback];
    defaultIds = new Set([fallback.id]);
    askedInstallations.length = 0;
  });

  it('uses the agent configured as portalAssistant', () => {
    configured = 'kagent/helper';
    const { result } = renderHook(() => usePortalAssistant());
    expect(result.current).toEqual({
      agent: helper,
      availability: 'available',
    });
  });

  it("falls back to the installation's default agent where the role is unset", () => {
    const { result } = renderHook(() => usePortalAssistant());
    expect(result.current.agent).toBe(fallback);
    expect(askedInstallations.at(-1)).toEqual(['meadow']);
  });

  it('falls back where the configured agent cannot start a session', () => {
    configured = 'kagent/helper';
    rows = [
      agent('meadow', 'kagent', 'helper', { sessionBlocker: 'no' }),
      fallback,
    ];
    const { result } = renderHook(() => usePortalAssistant());
    expect(result.current.agent).toBe(fallback);
  });

  it('falls back where the configured name is bare, as every role does', () => {
    configured = 'helper';
    const { result } = renderHook(() => usePortalAssistant());
    expect(result.current.agent).toBe(fallback);
  });

  it('is unknown while still loading and nothing was found', () => {
    defaultIds = new Set();
    agentsLoading = true;
    const { result } = renderHook(() => usePortalAssistant());
    expect(result.current).toEqual({
      agent: undefined,
      availability: 'unknown',
    });
  });

  it('is unavailable once loaded without either', () => {
    defaultIds = new Set();
    const { result } = renderHook(() => usePortalAssistant());
    expect(result.current).toEqual({
      agent: undefined,
      availability: 'unavailable',
    });
  });
});

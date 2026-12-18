import { act, renderHook } from '@testing-library/react';
import type { AgentRow } from '../components/AgentsDataProvider';
import {
  PORTAL_ASSISTANT_WAIT_MS,
  usePortalAssistant,
} from './usePortalAssistant';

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
  useInstallationScope: () => ({ home: 'meadow' }),
}));

let rows: AgentRow[] = [];
let agentsLoading = false;
let pending: string[] = [];
jest.mock('../components/AgentsDataProvider', () => ({
  useAgents: () => ({
    rows,
    isLoading: agentsLoading,
    isLoadingMore: pending.length > 0,
    pendingInstallations: pending,
  }),
}));

let defaultIds = new Set<string>();
let defaultsLoading = false;
const askedInstallations: string[][] = [];
jest.mock('./useAgentManager', () => ({
  useDefaultAgents: (installations: string[]) => {
    askedInstallations.push(installations);
    return { ids: defaultIds, isLoading: defaultsLoading };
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
    pending = [];
    rows = [helper, fallback];
    defaultIds = new Set([fallback.id]);
    defaultsLoading = false;
    askedInstallations.length = 0;
  });

  it('waits while an installation has yet to name its default, rather than saying unavailable', () => {
    defaultIds = new Set();
    defaultsLoading = true;
    const { result, rerender } = renderHook(() => usePortalAssistant());
    expect(result.current.availability).toBe('unknown');

    defaultIds = new Set([fallback.id]);
    defaultsLoading = false;
    rerender();
    expect(result.current).toEqual({
      agent: fallback,
      availability: 'available',
    });
  });

  it('takes a configured agent without waiting for the defaults', () => {
    configured = 'kagent/helper';
    defaultsLoading = true;
    const { result } = renderHook(() => usePortalAssistant());
    expect(result.current.agent).toBe(helper);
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

  it('waits for the configured agent while more agents are still coming, rather than offer the default', () => {
    configured = 'kagent/helper';
    rows = [fallback];
    pending = ['fennel'];
    const { result } = renderHook(() => usePortalAssistant());
    expect(result.current).toEqual({
      agent: undefined,
      availability: 'unknown',
    });
  });

  it('waits for an installation that lists ahead of the default found, since it may name its own', () => {
    // The home installation names no default; beta has answered with one,
    // and alpha, which lists ahead of beta, is still loading.
    const betaDefault = agent('beta', 'kagent', 'beta-default');
    rows = [betaDefault];
    defaultIds = new Set([betaDefault.id]);
    pending = ['alpha'];
    const { result, rerender } = renderHook(() => usePortalAssistant());
    expect(result.current).toEqual({
      agent: undefined,
      availability: 'unknown',
    });

    const alphaDefault = agent('alpha', 'kagent', 'alpha-default');
    rows = [alphaDefault, betaDefault];
    defaultIds = new Set([alphaDefault.id, betaDefault.id]);
    pending = [];
    rerender();
    expect(result.current).toEqual({
      agent: alphaDefault,
      availability: 'available',
    });
  });

  it('offers a default without waiting for installations that list behind it', () => {
    const betaDefault = agent('beta', 'kagent', 'beta-default');
    rows = [betaDefault];
    defaultIds = new Set([betaDefault.id]);
    pending = ['gamma'];
    const { result } = renderHook(() => usePortalAssistant());
    expect(result.current.agent).toBe(betaDefault);
  });

  it("offers the home installation's default while other installations are still loading", () => {
    pending = ['alpha', 'fennel'];
    const { result } = renderHook(() => usePortalAssistant());
    expect(result.current).toEqual({
      agent: fallback,
      availability: 'available',
    });
  });

  it('decides a two-part portalAssistant only once every installation has answered', () => {
    // kagent/helper matches one row while another installation is still
    // loading; once it answers with the same agent, the name is ambiguous.
    configured = 'kagent/helper';
    rows = [helper, fallback];
    pending = ['fennel'];
    const { result, rerender } = renderHook(() => usePortalAssistant());
    expect(result.current).toEqual({
      agent: undefined,
      availability: 'unknown',
    });

    rows = [helper, fallback, agent('fennel', 'kagent', 'helper')];
    pending = [];
    rerender();
    // Ambiguous, so it resolves to nothing, as every role does, and the
    // default serves.
    expect(result.current).toEqual({
      agent: fallback,
      availability: 'available',
    });
  });

  it('offers an installation-qualified portalAssistant as soon as its installation has answered', () => {
    configured = 'meadow/kagent/helper';
    pending = ['fennel'];
    const { result } = renderHook(() => usePortalAssistant());
    expect(result.current).toEqual({
      agent: helper,
      availability: 'available',
    });
  });

  it('waits for the installation an installation-qualified portalAssistant names', () => {
    configured = 'fennel/kagent/helper';
    pending = ['fennel'];
    const { result } = renderHook(() => usePortalAssistant());
    expect(result.current.availability).toBe('unknown');
  });

  it(`decides without an installation that has not answered after ${PORTAL_ASSISTANT_WAIT_MS}ms`, () => {
    jest.useFakeTimers();
    try {
      // alpha never answers (unreachable, its access probe stuck).
      configured = 'kagent/helper';
      pending = ['alpha'];
      const { result } = renderHook(() => usePortalAssistant());
      expect(result.current.availability).toBe('unknown');

      act(() => {
        jest.advanceTimersByTime(PORTAL_ASSISTANT_WAIT_MS);
      });
      expect(result.current).toEqual({
        agent: helper,
        availability: 'available',
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it('gives an installation that goes pending again later a wait of its own', () => {
    jest.useFakeTimers();
    try {
      // The home's default and a later one elsewhere; home is out at first.
      const betaDefault = agent('beta', 'kagent', 'beta-default');
      rows = [fallback, betaDefault];
      defaultIds = new Set([fallback.id, betaDefault.id]);
      const { result, rerender } = renderHook(() => usePortalAssistant());
      expect(result.current.agent).toBe(fallback);

      // Well past the first 10 s, the home's session expires: its rows go,
      // and it is pending again while it reconnects.
      act(() => {
        jest.advanceTimersByTime(3 * PORTAL_ASSISTANT_WAIT_MS);
      });
      rows = [betaDefault];
      defaultIds = new Set([betaDefault.id]);
      pending = ['meadow'];
      rerender();
      // beta's default is not offered while home, which lists ahead, may
      // still name its own.
      expect(result.current.availability).toBe('unknown');
      act(() => {
        jest.advanceTimersByTime(PORTAL_ASSISTANT_WAIT_MS - 1);
      });
      expect(result.current.availability).toBe('unknown');

      // Home never comes back: after its own wait, beta's default serves.
      act(() => {
        jest.advanceTimersByTime(1);
      });
      expect(result.current.agent).toBe(betaDefault);
    } finally {
      jest.useRealTimers();
    }
  });

  it("waits for the configured agent's session check, rather than offer the default", () => {
    configured = 'kagent/helper';
    rows = [
      agent('meadow', 'kagent', 'helper', { isSessionPending: true }),
      fallback,
    ];
    const { result } = renderHook(() => usePortalAssistant());
    expect(result.current.availability).toBe('unknown');
  });

  it('waits while the config loads', () => {
    configLoading = true;
    const { result } = renderHook(() => usePortalAssistant());
    expect(result.current.availability).toBe('unknown');
  });

  it("waits for the home installation's default while it is being checked, rather than offer another's", () => {
    const homeDefault = agent('meadow', 'kagent', 'home-default', {
      isSessionPending: true,
    });
    const otherDefault = agent('fennel', 'kagent', 'other-default');
    rows = [homeDefault, otherDefault];
    defaultIds = new Set([homeDefault.id, otherDefault.id]);
    const { result } = renderHook(() => usePortalAssistant());
    expect(result.current.availability).toBe('unknown');
  });

  it('counts installations whose agents are still being checked, as the home page does', () => {
    rows = [
      agent('meadow', 'kagent', 'checking', { isSessionPending: true }),
      agent('fennel', 'kagent', 'ready-one'),
    ];
    renderHook(() => usePortalAssistant());
    expect(askedInstallations.at(-1)).toEqual(['meadow', 'fennel']);
  });
});

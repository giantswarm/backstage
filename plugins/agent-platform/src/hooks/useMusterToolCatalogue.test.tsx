import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- These pages share muster's session catalogue and connector UI.
import { MusterUnauthorizedError } from '@giantswarm/backstage-plugin-muster';

import { PORTAL_SESSION_ENDED_MESSAGE } from '@giantswarm/backstage-plugin-muster';
import { useMusterToolCatalogue } from './useMusterToolCatalogue';
import { useToolsetPresets } from './useToolsetPresets';
import { useToolsetResolution } from './useToolsetResolution';

/**
 * The portal's backend refusing the session token before muster-backend
 * runs: Backstage's `AuthenticationError`, which muster's client keeps as
 * `errorName`.
 */
const portalRefusal = () =>
  new MusterUnauthorizedError(
    'Failed user token verification',
    undefined,
    undefined,
    'gazelle',
    'AuthenticationError',
  );

const mockMusterApi = {
  listTools: jest.fn(),
  filterTools: jest.fn(),
};
jest.mock('@giantswarm/backstage-plugin-muster', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-muster'),
  useMusterPluginApi: () => mockMusterApi,
}));

function wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

// The tool catalogue reads go to muster directly, not through a client of
// this plugin: each says the portal session ended in plain words.
describe('the tool catalogue reads when the portal refuses the session token', () => {
  beforeEach(() => {
    mockMusterApi.listTools.mockReset();
    mockMusterApi.filterTools.mockReset();
    mockMusterApi.listTools.mockRejectedValue(portalRefusal());
    mockMusterApi.filterTools.mockRejectedValue(portalRefusal());
  });

  it('says so on the catalogue', async () => {
    const { result } = renderHook(() => useMusterToolCatalogue('gazelle'), {
      wrapper,
    });

    await waitFor(() => expect(result.current.sessionEnded).toBe(true));
    expect(result.current.error).toBe(PORTAL_SESSION_ENDED_MESSAGE);
  });

  it('says so on a toolset resolution', async () => {
    const { result } = renderHook(
      () => useToolsetResolution('gazelle', ['preset:read-only']),
      { wrapper },
    );

    await waitFor(() => expect(result.current.sessionEnded).toBe(true));
    expect(result.current.status).toBe('error');
    expect(result.current.error).toBe(PORTAL_SESSION_ENDED_MESSAGE);
  });

  it('says so on the presets', async () => {
    const { result } = renderHook(() => useToolsetPresets('gazelle'), {
      wrapper,
    });

    await waitFor(() =>
      expect(result.current.error).toBe(PORTAL_SESSION_ENDED_MESSAGE),
    );
  });
});

describe('pending session catalogues', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockMusterApi.listTools.mockReset();
    mockMusterApi.filterTools.mockReset();
  });
  afterEach(() => jest.useRealTimers());

  it('lists again until the pending servers disappear, then stops', async () => {
    mockMusterApi.listTools
      .mockResolvedValueOnce({ tools: [], connecting: ['wiki'] })
      .mockResolvedValue({ tools: [{ name: 'x_wiki_read' }] });
    const { result } = renderHook(() => useMusterToolCatalogue('example'), {
      wrapper,
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1);
    });
    expect(result.current.connecting).toEqual(['wiki']);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(3_000);
    });
    expect(result.current.connecting).toBeUndefined();
    expect(result.current.tools).toEqual([{ name: 'x_wiki_read' }]);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(60_000);
    });
    expect(mockMusterApi.listTools).toHaveBeenCalledTimes(2);
  });

  it('holds unmatched-selector warnings until the session catalogue settles', async () => {
    const resolved = {
      tools: [],
      toolset: ['server:wiki'],
      toolset_unmatched: ['server:wiki'],
    };
    mockMusterApi.filterTools
      .mockResolvedValueOnce({ ...resolved, connecting: ['wiki'] })
      .mockResolvedValue(resolved);
    const { result } = renderHook(
      () => useToolsetResolution('example', ['server:wiki']),
      { wrapper },
    );
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1);
    });
    expect(result.current.unmatched).toEqual([]);
    expect(result.current.connecting).toEqual(['wiki']);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(3_000);
    });
    expect(result.current.unmatched).toEqual(['server:wiki']);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(60_000);
    });
    expect(mockMusterApi.filterTools).toHaveBeenCalledTimes(2);
  });

  it('reports a failed refresh instead of promising more connecting-state polls', async () => {
    mockMusterApi.listTools
      .mockResolvedValueOnce({ tools: [], connecting: ['wiki'] })
      .mockRejectedValue(portalRefusal());
    const { result } = renderHook(() => useMusterToolCatalogue('example'), {
      wrapper,
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1);
    });
    expect(result.current.connecting).toEqual(['wiki']);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(3_000);
    });
    expect(result.current.sessionEnded).toBe(true);
    expect(result.current.connecting).toBeUndefined();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(60_000);
    });
    expect(mockMusterApi.listTools).toHaveBeenCalledTimes(2);
  });
});

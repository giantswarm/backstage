import { act, renderHook } from '@testing-library/react';
import { PropsWithChildren } from 'react';
import { TestApiProvider } from '@backstage/frontend-test-utils';
import { ConfigReader } from '@backstage/config';
import { configApiRef } from '@backstage/core-plugin-api';
import { kubernetesApiRef } from '@backstage/plugin-kubernetes-react';
import {
  clusterAccessStatusApiRef,
  gsAuthProvidersApiRef,
} from '@giantswarm/backstage-plugin-gs-react';
import { useBrowserProbe } from './useBrowserProbe';

const FIVE_MINUTES = 5 * 60 * 1000;

let visibility: DocumentVisibilityState = 'visible';

function setVisibility(state: DocumentVisibilityState) {
  visibility = state;
  document.dispatchEvent(new Event('visibilitychange'));
}

function setup() {
  const getAccessToken = jest.fn(async () => 'main-token');
  const proxy = jest.fn(async () => ({ ok: true, status: 200 }));
  const authProviders = {
    getMainAuthApi: () => ({
      getAccessToken,
      sessionState$: () => ({ subscribe: () => ({ unsubscribe: () => {} }) }),
    }),
  } as any;
  const statusApi = {
    recordHealthy: jest.fn(),
    recordDegraded: jest.fn(),
  } as any;
  const wrapper = ({ children }: PropsWithChildren) => (
    <TestApiProvider
      apis={[
        [configApiRef, new ConfigReader({})],
        [kubernetesApiRef, { proxy } as any],
        [gsAuthProvidersApiRef, authProviders],
        [clusterAccessStatusApiRef, statusApi],
      ]}
    >
      {children}
    </TestApiProvider>
  );
  renderHook(() => useBrowserProbe(['alpha']), { wrapper });
  return { getAccessToken, proxy };
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('useBrowserProbe in a hidden tab', () => {
  beforeAll(() => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibility,
    });
  });
  beforeEach(() => {
    jest.useFakeTimers();
    visibility = 'visible';
  });
  afterEach(() => jest.useRealTimers());

  it('skips the ticks while hidden and probes once when shown again', async () => {
    const { getAccessToken, proxy } = setup();
    await flush();
    expect(getAccessToken).toHaveBeenCalledTimes(1);
    expect(proxy).toHaveBeenCalledTimes(1);

    setVisibility('hidden');
    await act(async () => {
      jest.advanceTimersByTime(3 * FIVE_MINUTES);
    });
    await flush();
    expect(getAccessToken).toHaveBeenCalledTimes(1);
    expect(proxy).toHaveBeenCalledTimes(1);

    setVisibility('visible');
    await flush();
    expect(getAccessToken).toHaveBeenCalledTimes(2);
    expect(proxy).toHaveBeenCalledTimes(2);
  });

  it('waits for a tab opened in the background to be shown', async () => {
    visibility = 'hidden';
    const { getAccessToken } = setup();
    await flush();
    expect(getAccessToken).not.toHaveBeenCalled();

    setVisibility('visible');
    await flush();
    expect(getAccessToken).toHaveBeenCalledTimes(1);
  });

  it('does not probe again on showing a tab that missed no tick', async () => {
    const { getAccessToken } = setup();
    await flush();

    setVisibility('hidden');
    setVisibility('visible');
    await flush();
    expect(getAccessToken).toHaveBeenCalledTimes(1);
  });
});

import { fireEvent, screen, waitFor } from '@testing-library/react';
import { errorApiRef } from '@backstage/core-plugin-api';
import {
  renderInTestApp,
  TestApiProvider,
} from '@backstage/frontend-test-utils';
import {
  ClusterAccessStatusApi,
  ClusterAccessStatusEntry,
  clusterAccessStatusApiRef,
} from '@giantswarm/backstage-plugin-gs-react';
import { MutedInstallationsStore } from '../../apis/mutedInstallations';
import { mutedInstallationsApiRef } from '@giantswarm/backstage-plugin-gs-react';
import { gsAuthProvidersApiRef } from '@giantswarm/backstage-plugin-gs-react';
import {
  ClusterAccessStatusSidebarItem,
  summarize,
} from './ClusterAccessStatusSidebarItem';

function entry(
  installation: string,
  state: ClusterAccessStatusEntry['state'],
  reason?: string,
): ClusterAccessStatusEntry {
  return { installation, state, reason, lastChecked: 0 };
}

function fakeStatusApi(
  snapshot: ClusterAccessStatusEntry[],
): ClusterAccessStatusApi {
  return {
    getSnapshot: () => snapshot,
    status$: () => ({ subscribe: () => ({ unsubscribe() {} }) }),
    recordConnecting() {},
    recordHealthy() {},
    recordDegraded() {},
    recordSessionExpired() {},
    remove() {},
  } as unknown as ClusterAccessStatusApi;
}

const noMainAuthProvider = () => {
  throw new Error('No main auth provider configured');
};

async function renderSidebar({
  entries = [],
  muted = [],
  getMainAuthApi = () => ({ signIn: jest.fn().mockResolvedValue(undefined) }),
}: {
  entries?: ClusterAccessStatusEntry[];
  muted?: string[];
  getMainAuthApi?: () => unknown;
}) {
  const mutedStore = MutedInstallationsStore.create();
  const errorApi = { post: jest.fn(), error$: jest.fn() };
  muted.forEach(name => mutedStore.setMuted(name, true));

  await renderInTestApp(
    <TestApiProvider
      apis={[
        [clusterAccessStatusApiRef, fakeStatusApi(entries)],
        [mutedInstallationsApiRef, mutedStore],
        [gsAuthProvidersApiRef, { getMainAuthApi } as any],
        [errorApiRef, errorApi as any],
      ]}
    >
      <ClusterAccessStatusSidebarItem />
    </TestApiProvider>,
  );

  fireEvent.click(screen.getByRole('button', { name: /cluster access/i }));
  return { mutedStore, errorApi };
}

describe('summarize', () => {
  it('collapses to a single muted part when everything is healthy', () => {
    const parts = summarize([
      entry('a', 'healthy'),
      entry('b', 'healthy'),
      entry('c', 'healthy'),
    ]);

    expect(parts).toEqual([
      { key: 'healthy', label: 'All 3 healthy', muted: true },
    ]);
  });

  it('lists non-empty states worst-first with healthy muted', () => {
    const parts = summarize([
      entry('a', 'healthy'),
      entry('b', 'degraded', 'Access forbidden'),
      entry('c', 'healthy'),
      entry('d', 'session-expired'),
    ]);

    expect(parts).toEqual([
      { key: 'session-expired', label: '1 session expired', muted: false },
      { key: 'degraded', label: '1 degraded', muted: false },
      { key: 'healthy', label: '2 healthy', muted: true },
    ]);
  });

  it('omits states with a zero count', () => {
    const parts = summarize([entry('a', 'connecting'), entry('b', 'degraded')]);

    expect(parts.map(p => p.key)).toEqual(['degraded', 'connecting']);
  });
});

describe('ClusterAccessStatusSidebarItem', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('lists accessed installations with an on toggle', async () => {
    await renderSidebar({ entries: [entry('alpha', 'healthy')] });

    expect(screen.getByText('alpha')).toBeInTheDocument();
    const toggle = screen.getByRole('switch', {
      name: 'Enable installation alpha',
    });
    expect(toggle).toBeChecked();
  });

  it('lists a muted installation (not probed) as an off row', async () => {
    // gremlin is muted, so it has no status entry but must still be listed.
    await renderSidebar({
      entries: [entry('alpha', 'healthy')],
      muted: ['gremlin'],
    });

    expect(screen.getByText('gremlin')).toBeInTheDocument();
    expect(screen.getByText('Off')).toBeInTheDocument();
    expect(
      screen.getByRole('switch', { name: 'Enable installation gremlin' }),
    ).not.toBeChecked();
  });

  it('mutes an installation when its toggle is switched off', async () => {
    const { mutedStore } = await renderSidebar({
      entries: [entry('alpha', 'healthy')],
    });

    fireEvent.click(
      screen.getByRole('switch', { name: 'Enable installation alpha' }),
    );

    await waitFor(() => expect(mutedStore.isMuted('alpha')).toBe(true));
  });

  it('does not claim "All 0 healthy" when everything is muted', async () => {
    // No live entries, only muted installations: the summary must reflect the
    // muted count, not a green "All 0 healthy".
    await renderSidebar({ entries: [], muted: ['alpha', 'beta'] });

    expect(screen.getByText(/2 off/)).toBeInTheDocument();
    expect(screen.queryByText(/All 0 healthy/)).not.toBeInTheDocument();
  });

  it('renders without a main auth provider', async () => {
    // A guest portal (`gs.authProvider` unset) has no main auth API; resolving
    // it at render took the whole sidebar down.
    await renderSidebar({
      entries: [entry('alpha', 'healthy')],
      getMainAuthApi: noMainAuthProvider,
    });

    expect(screen.getByText('alpha')).toBeInTheDocument();
  });

  it('signs in again through the main auth API', async () => {
    const signIn = jest.fn().mockResolvedValue(undefined);
    await renderSidebar({
      entries: [entry('alpha', 'session-expired')],
      getMainAuthApi: () => ({ signIn }),
    });

    fireEvent.click(screen.getByRole('button', { name: 'Sign in again' }));

    await waitFor(() => expect(signIn).toHaveBeenCalled());
  });

  it('reports a failed sign-in instead of throwing', async () => {
    const { errorApi } = await renderSidebar({
      entries: [entry('alpha', 'session-expired')],
      getMainAuthApi: noMainAuthProvider,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Sign in again' }));

    await waitFor(() => expect(errorApi.post).toHaveBeenCalled());
  });
});

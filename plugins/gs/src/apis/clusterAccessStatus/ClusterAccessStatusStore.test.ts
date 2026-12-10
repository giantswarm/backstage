import { ClusterAccessStatusStore } from './ClusterAccessStatusStore';
import { ClusterAccessStatusEntry } from '@giantswarm/backstage-plugin-gs-react';
import { SESSION_EXPIRED_MESSAGE } from '@giantswarm/backstage-plugin-kubernetes-react';

/** Let zen-observable flush its (next-tick) deliveries. */
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

describe('ClusterAccessStatusStore', () => {
  it('records the latest state per installation, sorted by name', () => {
    const store = ClusterAccessStatusStore.create();

    store.recordHealthy('golem');
    store.recordDegraded('alpha', 'API unreachable (timeout)');
    store.recordSessionExpired('golem', SESSION_EXPIRED_MESSAGE);

    expect(store.getSnapshot()).toEqual([
      expect.objectContaining({ installation: 'alpha', state: 'degraded' }),
      expect.objectContaining({
        installation: 'golem',
        state: 'session-expired',
        reason: SESSION_EXPIRED_MESSAGE,
      }),
    ]);
  });

  it('seeds installations as connecting and lets later states replace it', () => {
    const store = ClusterAccessStatusStore.create();

    store.recordConnecting('golem');
    store.recordConnecting('alpha');
    expect(store.getSnapshot()).toEqual([
      expect.objectContaining({ installation: 'alpha', state: 'connecting' }),
      expect.objectContaining({ installation: 'golem', state: 'connecting' }),
    ]);

    store.recordHealthy('golem');
    expect(store.getSnapshot()).toEqual([
      expect.objectContaining({ installation: 'alpha', state: 'connecting' }),
      expect.objectContaining({ installation: 'golem', state: 'healthy' }),
    ]);
  });

  it('removes an installation and notifies, but ignores an unknown one', async () => {
    const store = ClusterAccessStatusStore.create();
    store.recordHealthy('golem');
    store.recordHealthy('alpha');

    const snapshots: ClusterAccessStatusEntry[][] = [];
    const subscription = store.status$().subscribe(s => snapshots.push(s));
    await flush();
    const baseline = snapshots.length;

    store.remove('golem');
    expect(store.getSnapshot()).toEqual([
      expect.objectContaining({ installation: 'alpha', state: 'healthy' }),
    ]);
    expect(snapshots.length).toBe(baseline + 1);

    // Not tracked -- no change, no churn.
    store.remove('unknown');
    expect(snapshots.length).toBe(baseline + 1);

    subscription.unsubscribe();
  });

  it('replays the latest snapshot to new subscribers', async () => {
    const store = ClusterAccessStatusStore.create();
    store.recordHealthy('golem');

    const snapshots: ClusterAccessStatusEntry[][] = [];
    const subscription = store.status$().subscribe(s => snapshots.push(s));
    await flush();

    expect(snapshots.at(-1)).toEqual([
      expect.objectContaining({ installation: 'golem', state: 'healthy' }),
    ]);
    subscription.unsubscribe();
  });

  it('notifies subscribers only when the state actually changes', async () => {
    const store = ClusterAccessStatusStore.create();
    const snapshots: ClusterAccessStatusEntry[][] = [];
    const subscription = store.status$().subscribe(s => snapshots.push(s));
    await flush();
    const baseline = snapshots.length;

    store.recordDegraded('golem', 'boom');
    await flush();
    expect(snapshots.length).toBe(baseline + 1);

    // Same state + reason -- no churn.
    store.recordDegraded('golem', 'boom');
    await flush();
    expect(snapshots.length).toBe(baseline + 1);

    // Reason change -- emits again.
    store.recordDegraded('golem', 'different');
    await flush();
    expect(snapshots.length).toBe(baseline + 2);

    subscription.unsubscribe();

    // No emissions after unsubscribe.
    store.recordHealthy('golem');
    await flush();
    expect(snapshots.length).toBe(baseline + 2);
  });
});

import type { Observable } from '@backstage/types';
import ObservableImpl from 'zen-observable';
import type {
  ClusterAccessState,
  ClusterAccessStatusApi,
  ClusterAccessStatusEntry,
} from '../apis/clusterAccessStatus';
import type { MutedInstallationsApi } from '../apis/mutedInstallations';

// Test doubles of the two stores gs registers behind
// `clusterAccessStatusApiRef` and `mutedInstallationsApiRef`: in memory,
// replaying the snapshot on subscribe and emitting each change, through
// zen-observable as the stores do.

class Emitter<T> {
  private readonly subscribers = new Set<(snapshot: T) => void>();

  constructor(private readonly snapshot: () => T) {}

  observable(): Observable<T> {
    return new ObservableImpl<T>(subscriber => {
      const notify = (value: T) => subscriber.next(value);
      subscriber.next(this.snapshot());
      this.subscribers.add(notify);
      return () => {
        this.subscribers.delete(notify);
      };
    });
  }

  emit(): void {
    const value = this.snapshot();
    this.subscribers.forEach(notify => notify(value));
  }
}

export function fakeClusterAccessStatusApi(): ClusterAccessStatusApi {
  const entries = new Map<string, ClusterAccessStatusEntry>();
  const getSnapshot = () =>
    [...entries.values()].sort((a, b) =>
      a.installation.localeCompare(b.installation),
    );
  const emitter = new Emitter(getSnapshot);
  const record = (
    installation: string,
    state: ClusterAccessState,
    reason?: string,
  ) => {
    const previous = entries.get(installation);
    if (previous && previous.state === state && previous.reason === reason) {
      return;
    }
    entries.set(installation, {
      installation,
      state,
      reason,
      lastChecked: Date.now(),
    });
    emitter.emit();
  };
  return {
    recordConnecting: installation => record(installation, 'connecting'),
    recordHealthy: installation => record(installation, 'healthy'),
    recordDegraded: (installation, reason) =>
      record(installation, 'degraded', reason),
    recordSessionExpired: (installation, reason) =>
      record(installation, 'session-expired', reason),
    remove: installation => {
      if (entries.delete(installation)) {
        emitter.emit();
      }
    },
    getSnapshot,
    status$: () => emitter.observable(),
  };
}

export function fakeMutedInstallationsApi(): MutedInstallationsApi {
  const muted = new Set<string>();
  const getSnapshot = () => [...muted].sort((a, b) => a.localeCompare(b));
  const emitter = new Emitter(getSnapshot);
  const setMutedMany = (installations: string[], value: boolean) => {
    const changed = installations.filter(
      installation => value !== muted.has(installation),
    );
    if (changed.length === 0) {
      return;
    }
    for (const installation of changed) {
      if (value) {
        muted.add(installation);
      } else {
        muted.delete(installation);
      }
    }
    emitter.emit();
  };
  return {
    isMuted: installation => muted.has(installation),
    setMuted: (installation, value) => setMutedMany([installation], value),
    toggle: installation =>
      setMutedMany([installation], !muted.has(installation)),
    setMutedMany,
    getSnapshot,
    muted$: () => emitter.observable(),
  };
}

// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- The installation inventory is gs's.
import type {
  InstallationInventory,
  InstallationInventoryEntry,
  InstallationProbeState,
} from '@giantswarm/backstage-plugin-gs';
import { act, useSyncExternalStore } from 'react';

/** What the inventory's `GET /apis` probes have answered. */
export type InventoryAnswer = {
  /** Answered, with the `muster.giantswarm.io` API group. */
  muster?: string[];
  /** Answered, without it. */
  without?: string[];
  /** Asked, not answered yet. */
  pending?: string[];
  /** The installations config has not loaded: no entries yet. */
  loading?: boolean;
};

/**
 * gs `useInstallationInventory`'s answer. With no installation named and not
 * `loading`, there is no inventory: a portal without `gs.installations`.
 */
export function inventoryOf({
  muster = [],
  without = [],
  pending = [],
  loading = false,
}: InventoryAnswer = {}): InstallationInventory {
  const entry = (
    installation: string,
    probe: InstallationProbeState,
  ): InstallationInventoryEntry => ({
    installation,
    home: false,
    accessState: 'healthy',
    muted: false,
    probe,
    components: {
      kagent: false,
      muster: muster.includes(installation),
      kserve: false,
      capi: false,
    },
  });
  return {
    entries: [
      ...[...muster, ...without].map(name => entry(name, 'answered')),
      ...pending.map(name => entry(name, 'pending')),
    ],
    home: undefined,
    isLoading: loading,
    isProbing: pending.length > 0,
    installationsWith: component => (component === 'muster' ? muster : []),
    refresh: () => {},
  };
}

let current = inventoryOf();
const listeners = new Set<() => void>();

/**
 * Stands in for gs `useInstallationInventory`, answering what the test last
 * gave {@link answerInventory}; no inventory until then. A test file puts it
 * in place:
 *
 * ```ts
 * jest.mock('@giantswarm/backstage-plugin-gs', () => ({
 *   ...jest.requireActual('@giantswarm/backstage-plugin-gs'),
 *   useInstallationInventory: jest.requireActual(
 *     '<path>/lib/__fixtures__/installationInventory',
 *   ).useFakeInstallationInventory,
 * }));
 * ```
 */
export function useFakeInstallationInventory(): InstallationInventory {
  return useSyncExternalStore(
    listener => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => current,
  );
}

/** What the inventory answers from now on, to every reader. */
export function answerInventory(answer: InventoryAnswer = {}): void {
  act(() => {
    current = inventoryOf(answer);
    listeners.forEach(listener => listener());
  });
}

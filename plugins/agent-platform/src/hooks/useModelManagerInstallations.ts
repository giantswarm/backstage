import { useInstallationInventory } from '@giantswarm/backstage-plugin-gs-react';
import { MODEL_MANAGER_SERVER } from '../lib/modelManagerBackends';
import {
  useMusterServerAvailability,
  type MusterServerPresence,
} from '@giantswarm/backstage-plugin-muster-react';

export type ModelManagerInstallations = {
  /**
   * Installations (in input order) that are reachable and whose muster lists
   * model-manager — where its tools can be called as the signed-in person.
   */
  installations: string[];
  /**
   * Installations whose muster lists model-manager but has no per-user
   * sign-in in this portal: its tools are refused there, so they are left
   * out of `installations`, and the page says why (`sharedIdentityReason`).
   */
  sharedIdentity: string[];
  /** Some installation's server list has not answered yet (the set may still grow). */
  isLoading: boolean;
  /**
   * What the installation's muster said about model-manager: `available`,
   * `missing` (muster answered without it), `sharedIdentity` (listed, but
   * muster has no per-user sign-in), `unknown` (not answered, failed, or no
   * muster plugin).
   */
  presenceOf: (installation: string) => MusterServerPresence;
  /** The muster plugin is not installed: model-manager is reachable nowhere. */
  isUnavailable: boolean;
};

const NONE: string[] = [];

/**
 * Narrows installations to those that have a model-manager: the ones whose
 * muster registers it as an MCPServer (`core_mcpserver_list`, read through the
 * person's own muster session — the hop every model-manager call takes). The
 * gate for the model-manager serving source and the backend controls, so an
 * installation without one shows what it shows without model-manager and is
 * never asked, and no portal configuration says where model-manager is.
 *
 * model-manager is reached only through muster, so only the installations
 * whose inventory has the `muster.giantswarm.io` API group are asked; one
 * without muster has no model-manager. While the inventory has no entries
 * yet, nothing is asked. A portal without an inventory (no
 * `gs.installations`) asks every given installation.
 */
export function useModelManagerInstallations(
  reachableInstallations: string[],
): ModelManagerInstallations {
  const inventory = useInstallationInventory();
  const inventoryLoading =
    inventory.isLoading && inventory.entries.length === 0;
  let candidates = reachableInstallations;
  if (inventoryLoading) {
    candidates = NONE;
  } else if (inventory.entries.length > 0) {
    const withMuster = new Set(inventory.installationsWith('muster'));
    candidates = reachableInstallations.filter(installation =>
      withMuster.has(installation),
    );
  }
  const availability = useMusterServerAvailability(
    MODEL_MANAGER_SERVER,
    candidates,
  );
  // An installation the inventory answered without muster has no
  // model-manager; any other one left out is not known yet.
  const withoutMuster = (installation: string): MusterServerPresence =>
    inventory.entries.some(
      entry =>
        entry.installation === installation &&
        entry.probe === 'answered' &&
        !entry.components.muster,
    )
      ? 'missing'
      : 'unknown';
  return {
    installations: availability.available,
    sharedIdentity: availability.sharedIdentity,
    isLoading: availability.isLoading || inventoryLoading,
    presenceOf: installation =>
      candidates.includes(installation)
        ? availability.presenceOf(installation)
        : withoutMuster(installation),
    isUnavailable: availability.isUnavailable,
  };
}

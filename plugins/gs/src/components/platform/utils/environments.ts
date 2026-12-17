import type { VersionCell } from '../../catalog/InstallationsPage/useManagementClusterVersionColumns';
import { formatVersion } from '../../utils/helpers';
import type { AgentPlatformStatus } from '../hooks/usePlatformEnvironments';

/**
 * What a Kubernetes version read says, in a few words: the version, a failed
 * read's short reason, or `undefined` while it is read or where there is
 * nothing to show. `title` is the longer text for the hover, where there is
 * more to say.
 */
export type ReadText = { text: string; title?: string; failed?: boolean };

export function kubernetesVersionText(cell: VersionCell): ReadText | undefined {
  switch (cell.state) {
    case 'known':
      return { text: formatVersion(cell.version) };
    case 'failed':
      return {
        text: cell.reason,
        title: cell.detail,
        failed: true,
      };
    case 'absent':
    case 'loading':
    default:
      return undefined;
  }
}

/** The Agent Platform's status as the details page's value says it. */
export function agentPlatformText(
  status: AgentPlatformStatus,
): ReadText | undefined {
  switch (status.state) {
    case 'available':
      return { text: 'Available' };
    case 'notAvailable':
      return { text: 'Not available' };
    case 'notFromPortal':
      return { text: 'Not available from this portal' };
    case 'unknown':
      return {
        text: `Couldn't check: ${status.reason}`,
        title: status.detail,
        failed: true,
      };
    case 'loading':
    default:
      return undefined;
  }
}

/** The Agent Platform's status in a sentence of a list's line. */
export function agentPlatformLine(status: AgentPlatformStatus): ReadText {
  switch (status.state) {
    case 'available':
      return { text: 'Agent Platform available' };
    case 'notAvailable':
      return { text: 'Agent Platform not available' };
    case 'notFromPortal':
      return { text: 'Agent Platform not available from this portal' };
    case 'unknown':
      return {
        text: `Agent Platform: couldn't check (${status.reason})`,
        title: status.detail,
        failed: true,
      };
    case 'loading':
    default:
      return { text: 'Checking the Agent Platform…' };
  }
}

/** The Kubernetes version in a list's line. */
export function kubernetesLine(cell: VersionCell): ReadText | undefined {
  switch (cell.state) {
    case 'known':
      return { text: `Kubernetes ${formatVersion(cell.version)}` };
    case 'failed':
      return {
        text: `Kubernetes version: ${cell.reason}`,
        title: cell.detail,
        failed: true,
      };
    case 'loading':
      return { text: 'Reading the Kubernetes version…' };
    case 'absent':
    default:
      return undefined;
  }
}

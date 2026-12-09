import type { WriteMode } from '../../lib/clusterManager';

/** The write button's label in a mode, while it runs or not. */
export function writeLabel(mode: WriteMode | undefined, busy: boolean): string {
  if (mode === 'commit') {
    return busy ? 'Committing…' : 'Commit';
  }
  return busy ? 'Deploying…' : 'Deploy';
}

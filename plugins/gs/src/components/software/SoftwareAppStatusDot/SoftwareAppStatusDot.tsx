import {
  StatusDot,
  type StatusDotTone,
} from '@giantswarm/backstage-plugin-ui-react';
import { appStatusLabel } from '../SoftwareAppsPanel/softwareAppColumns';

const STATUS_TONES: Record<string, StatusDotTone> = {
  successful: 'success',
  pending: 'warning',
  failed: 'danger',
  suspended: 'neutral',
};

/**
 * An app's state as the Apps list says it (`successful`, `pending`, `failed`,
 * `suspended`): a dot and its label.
 */
export function SoftwareAppStatusDot({ status }: { status: string }) {
  return (
    <StatusDot
      tone={STATUS_TONES[status] ?? 'danger'}
      label={appStatusLabel(status)}
    />
  );
}

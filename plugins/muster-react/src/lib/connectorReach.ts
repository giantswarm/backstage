import { PORTAL_ONLY_LABEL } from './portalOnlyStatus';

/** Whether a person can reach a connector's tools now, in a few buckets. */
export type ConnectorReach =
  | 'connected'
  | 'connecting'
  | 'portal-only'
  | 'partial'
  | 'sign-in'
  | 'not-connected'
  | 'deactivated';

export const CONNECTOR_REACH_LABELS: Record<ConnectorReach, string> = {
  connected: 'Connected',
  connecting: 'Connecting',
  // Named as the row's state, so the filter and the row agree.
  'portal-only': PORTAL_ONLY_LABEL,
  partial: 'Partly connected',
  'sign-in': 'Sign-in needed',
  'not-connected': 'Not connected',
  deactivated: 'Deactivated',
};

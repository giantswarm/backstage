import { VisuallyHidden } from '@backstage/ui';
import BlockIcon from '@material-ui/icons/Block';
import LockIcon from '@material-ui/icons/LockOutlined';
import {
  APPROVAL_SETTING_HINTS,
  APPROVAL_SETTING_LABELS,
  BUILT_IN_HINT,
  type ApprovalSetting,
} from '../../../lib/toolApproval';
import {
  MarkerBadge,
  type MarkerBadgeProps,
} from '@giantswarm/backstage-plugin-ui-react';

const TONES: Record<ApprovalSetting, MarkerBadgeProps['tone']> = {
  Allow: 'neutral',
  Ask: 'info',
  Block: 'danger',
};

export type ApprovalBadgeProps = {
  setting: ApprovalSetting;
  /** muster's own built-in setting (always asks): a lock, not a choice. */
  builtIn?: boolean;
  /** What the setting means here, where it differs from muster's words. */
  hint?: string;
};

/**
 * A tool's approval setting, read-only: *Allow* plain, *Ask* in the info
 * tone, *Disable* (`Block`) in the danger tone with its icon, so a disabled
 * tool never reads like one that asks. The hint is the badge's title and accessible
 * description, in the words every approval surface uses.
 */
export function ApprovalBadge({
  setting,
  builtIn,
  hint: ownHint,
}: ApprovalBadgeProps) {
  let icon;
  if (builtIn) {
    icon = <LockIcon aria-hidden />;
  } else if (setting === 'Block') {
    icon = <BlockIcon aria-hidden />;
  }
  const hint = builtIn
    ? BUILT_IN_HINT
    : (ownHint ?? APPROVAL_SETTING_HINTS[setting]);
  return (
    <span title={hint}>
      <MarkerBadge tone={TONES[setting]} icon={icon}>
        {APPROVAL_SETTING_LABELS[setting]}
        <VisuallyHidden>{`: ${hint}`}</VisuallyHidden>
      </MarkerBadge>
    </span>
  );
}

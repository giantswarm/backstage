import { SegmentedRadioGroup } from '@giantswarm/backstage-plugin-ui-react';
import {
  APPROVAL_SETTING_LABELS,
  type ApprovalSetting,
} from '../../../lib/toolApproval';

export type ApprovalRadioGroupProps<T extends ApprovalSetting> = {
  /** Names the group for assistive tech: "Approval for merge_pull_request". */
  'aria-label': string;
  /** The choices, in order: every setting, or a rule's Allow and Ask. */
  options: readonly T[];
  /** The chosen setting; none chosen while undefined. */
  value: T | undefined;
  onChange: (value: T) => void;
  /**
   * Options shown but not choosable, each said why next to the group (an
   * agent's *Allow* over a connector's *Ask* for someone who is not its
   * connector admin, say).
   */
  disabledOptions?: readonly T[];
  /**
   * The id of the text that says why an option is disabled, the group's
   * accessible description: a disabled option cannot take the focus, so the
   * group says it.
   */
  describedBy?: string;
  /**
   * The id of the element that says what each setting means (the editor's
   * legend), the option's accessible description (`aria-describedby`).
   */
  hintIds: Readonly<Record<ApprovalSetting, string>>;
};

/**
 * One choice of `Allow · Ask · Disable` (muster's `Block`) as a
 * {@link SegmentedRadioGroup}. Each option is described by its setting's
 * line in the legend beside it (`aria-describedby`, which screen readers
 * announce, unlike `aria-description`). Only for a person who may change the
 * setting: everyone else gets an `ApprovalBadge`, never a disabled group.
 */
export function ApprovalRadioGroup<T extends ApprovalSetting>({
  'aria-label': ariaLabel,
  options,
  value,
  onChange,
  hintIds,
  disabledOptions,
  describedBy,
}: ApprovalRadioGroupProps<T>) {
  return (
    <SegmentedRadioGroup<T>
      aria-label={ariaLabel}
      aria-describedby={describedBy}
      value={value}
      onChange={onChange}
      options={options.map(option => ({
        value: option,
        label: APPROVAL_SETTING_LABELS[option],
        isDisabled: disabledOptions?.includes(option),
        'aria-describedby': hintIds[option],
      }))}
    />
  );
}

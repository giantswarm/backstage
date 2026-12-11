import {
  EffectBadge,
  HintTooltip,
} from '@giantswarm/backstage-plugin-ui-react';
import type { ToolEffect } from '@giantswarm/backstage-plugin-ui-react';

/**
 * What a workflow's effect promises: muster marks its `workflow_<name>` tool
 * read-only only when every tool its steps can reach is.
 */
export const WORKFLOW_EFFECT_HINTS: Record<ToolEffect, string> = {
  reads: 'Every step only reads.',
  changes: 'At least one step can change things.',
};

export type WorkflowEffectBadgeProps = {
  effect: ToolEffect;
};

/**
 * A workflow's derived effect: the tool's badge ("Reads" / "Changes
 * things"), with what that means for its steps in a `HintTooltip`: on hover,
 * keyboard focus or a tap, read by a screen reader as the badge's
 * description, and kept off the row it sits in. The tooltip is its only
 * explanation: the badge's own, which speaks of a tool, is left out.
 */
export function WorkflowEffectBadge({ effect }: WorkflowEffectBadgeProps) {
  return (
    <HintTooltip hint={WORKFLOW_EFFECT_HINTS[effect]}>
      <EffectBadge effect={effect} hint={false} />
    </HintTooltip>
  );
}

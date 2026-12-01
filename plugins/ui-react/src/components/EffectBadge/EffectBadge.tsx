import { VisuallyHidden } from '@backstage/ui';
import { Eye, Zap } from 'lucide-react';
import { MarkerBadge, type MarkerBadgeProps } from '../MarkerBadge';
import {
  TOOL_EFFECT_HINTS,
  TOOL_EFFECT_LABELS,
  WORKFLOW_EFFECT_BADGE_HINTS,
  type ToolEffect,
} from './effects';

export type EffectBadgeProps = {
  effect: ToolEffect;
  /** `compact` where it rides the edge of a box: a step on the flow canvas. */
  size?: MarkerBadgeProps['size'];
  /**
   * What the badge marks, for its title and screen-reader text: a tool
   * (the default) or a workflow. The visible words are the same.
   */
  subject?: 'tool' | 'workflow';
};

/**
 * Whether a tool (or workflow) reads or changes things, as a small badge:
 * neutral for reads, warning-coloured for changes. The one renderer of an
 * effect — tool lists, workflow lists, the workflow flow and the approval card
 * all draw it, in the same words. Take the effect from muster's `toolEffect`
 * (a workflow's from `workflowEffect`: muster marks a workflow read-only only
 * when every tool its steps can reach is, so its "Reads" holds for all of
 * them).
 */
export function EffectBadge({
  effect,
  size,
  subject = 'tool',
}: EffectBadgeProps) {
  const hint = (
    subject === 'workflow' ? WORKFLOW_EFFECT_BADGE_HINTS : TOOL_EFFECT_HINTS
  )[effect];
  // An icon is a property mark (an eye, a bolt), never a pencil: that is the
  // edit-state marker's. None on the compact flow-canvas badge.
  const Icon = effect === 'changes' ? Zap : Eye;
  const icon = size === 'compact' ? undefined : <Icon aria-hidden />;
  return (
    <span title={hint}>
      <MarkerBadge
        tone={effect === 'changes' ? 'warning' : 'neutral'}
        size={size}
        icon={icon}
      >
        {TOOL_EFFECT_LABELS[effect]}
        <VisuallyHidden>{`: ${hint}`}</VisuallyHidden>
      </MarkerBadge>
    </span>
  );
}

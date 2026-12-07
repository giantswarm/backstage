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
  /**
   * Whether the badge explains itself, in a title and screen-reader text.
   * Off where something around it does: a filter option, or a tooltip of
   * its own.
   */
  hint?: boolean;
};

/**
 * Whether a tool (or workflow) reads or changes things, as a small badge: an
 * eye and neutral for reads, a bolt and warning-coloured for changes. The one
 * renderer of an effect — tool lists, workflow lists, the workflow flow, the
 * "What it does" filter and the approval card all draw it, in the same words.
 * Take the effect from muster's `toolEffect` (a workflow's from
 * `workflowEffect`: muster marks a workflow read-only only when every tool its
 * steps can reach is, so its "Reads" holds for all of them).
 */
export function EffectBadge({
  effect,
  size,
  subject = 'tool',
  hint = true,
}: EffectBadgeProps) {
  // An icon is a property mark (an eye, a bolt), never a pencil: that is the
  // edit-state marker's.
  const Icon = effect === 'changes' ? Zap : Eye;
  const badge = (
    <MarkerBadge
      tone={effect === 'changes' ? 'warning' : 'neutral'}
      size={size}
      icon={<Icon aria-hidden />}
    >
      {TOOL_EFFECT_LABELS[effect]}
      {hint && (
        <VisuallyHidden>{`: ${hintOf(effect, subject)}`}</VisuallyHidden>
      )}
    </MarkerBadge>
  );
  return hint ? <span title={hintOf(effect, subject)}>{badge}</span> : badge;
}

function hintOf(effect: ToolEffect, subject: 'tool' | 'workflow'): string {
  return (
    subject === 'workflow' ? WORKFLOW_EFFECT_BADGE_HINTS : TOOL_EFFECT_HINTS
  )[effect];
}

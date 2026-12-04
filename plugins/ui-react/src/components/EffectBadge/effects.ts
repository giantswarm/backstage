/**
 * What running a tool does, in the two kinds a person approves differently:
 * it only reads, or it changes things.
 */
export type ToolEffect = 'reads' | 'changes';

/** What each effect means, as the badge's title and accessible description. */
export const TOOL_EFFECT_HINTS: Record<ToolEffect, string> = {
  reads: 'This tool only reads. It does not change anything.',
  changes:
    'This tool can change things, or its server does not say it only reads.',
};

/**
 * What each effect means for a workflow: muster marks one read-only only when
 * every tool its steps can reach is.
 */
export const WORKFLOW_EFFECT_BADGE_HINTS: Record<ToolEffect, string> = {
  reads: 'This workflow only reads: every step does.',
  changes: 'This workflow can change things: at least one step can.',
};

/**
 * A tool's effect in words: the one vocabulary of the effect badge, the
 * "What it does" filter and the approval card, for a workflow's derived
 * effect too.
 */
export const TOOL_EFFECT_LABELS: Record<ToolEffect, string> = {
  reads: 'Reads',
  changes: 'Changes things',
};

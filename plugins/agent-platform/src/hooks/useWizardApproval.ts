import { useMemo } from 'react';
import type { AgentToolsArgument } from '@giantswarm/backstage-plugin-muster-react';

import {
  agentToolsArgumentOf,
  composeToolList,
  coveredSelectorsOf,
  extraSettingSelectors,
  NO_APPROVAL,
  type AgentApprovalDraft,
} from '../lib/agentApproval';
import type {
  AgentApprovalGrant,
  AgentApprovalSetting,
  AgentToolEntry,
} from '../lib/agentManager';
import {
  platformToolsSelection,
  type WizardPlatformTools,
} from '../lib/platformTools';
import { declaredToolset, toolsetShape } from '../lib/toolset';
import {
  useAgentApprovalReport,
  type AgentApprovalReport,
} from './useAgentApprovalReport';
import {
  useAgentApprovalSupport,
  type AgentApprovalSupport,
} from './useAgentApprovalSupport';
import type { ToolsetResolution } from './useToolsetResolution';

export type WizardApproval = {
  support: AgentApprovalSupport;
  /** agent-manager takes approval settings: the wizard offers and saves them. */
  supported: boolean;
  draft: AgentApprovalDraft;
  /** The tool list a save writes, with its settings. */
  tools: AgentToolEntry[];
  default?: AgentApprovalSetting;
  /** muster's report of that list for the agent. */
  report: AgentApprovalReport;
  /**
   * Settings on single tools wait for the resolution that says whether the
   * selection still covers them: a save waits too, as one without them
   * could loosen and one with them could widen.
   */
  coveragePending: boolean;
};

/**
 * The wizard's approval settings as a save writes them and as muster
 * reports them, for the Tools step and the review: the selection's
 * selectors with their settings, the settings on single tools it covers,
 * the default, and the agent's grants (an edit), reported for the agent.
 */
export function useWizardApproval(
  installation: string | undefined,
  selection: string[],
  draft: AgentApprovalDraft | undefined,
  resolution: ToolsetResolution,
  grants?: readonly AgentApprovalGrant[],
  platform?: WizardPlatformTools,
): WizardApproval {
  const support = useAgentApprovalSupport(installation);
  const supported = support === 'supported';
  const declaredSelection = useMemo(
    () => declaredToolset(selection),
    [selection],
  );
  // From agent chart 4.0 the chart composes the platform's tools: what a save
  // writes keeps an opt-out, and what muster reports is what the chart renders.
  const platformSelection = useMemo(
    () =>
      platformToolsSelection(declaredSelection, draft ?? NO_APPROVAL, platform),
    [declaredSelection, draft, platform],
  );
  const settings = platformSelection.draft;
  const declared = platformSelection.saved;
  const reported = platformSelection.reported;
  const covered = useMemo(
    () =>
      resolution.status === 'resolved'
        ? coveredSelectorsOf(resolution.tools)
        : undefined,
    [resolution.status, resolution.tools],
  );
  const tools = useMemo(
    () => composeToolList(declared, settings, covered),
    [declared, settings, covered],
  );
  const reportedTools = useMemo(
    () => composeToolList(reported, settings, covered),
    [reported, settings, covered],
  );
  const agentTools: AgentToolsArgument | undefined = useMemo(
    () =>
      supported && toolsetShape(declared) !== 'none'
        ? agentToolsArgumentOf(reportedTools, settings.default, grants)
        : undefined,
    [supported, declared, reportedTools, settings.default, grants],
  );
  const report = useAgentApprovalReport(installation, agentTools);
  return {
    support,
    supported,
    draft: settings,
    tools,
    default: settings.default,
    report,
    coveragePending:
      supported &&
      extraSettingSelectors(declared, settings).length > 0 &&
      !covered,
  };
}

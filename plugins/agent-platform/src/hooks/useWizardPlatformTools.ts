import { useMemo } from 'react';

import type { AgentManagerAgent } from '../lib/agentManager';
import {
  chartComposesPlatformTools,
  PLATFORM_TOOLS_PRESET,
  type WizardPlatformTools,
} from '../lib/platformTools';
import { useAgentManagerInfo } from './useAgentManager';

/**
 * Whether the agent the wizard saves gets the platform's tools composed in
 * (agent chart 4.0): an edit by its release's chart version, seeded when it
 * showed the preset; a new agent by the chart version agent-manager creates
 * agents from.
 */
export function useWizardPlatformTools(
  installation: string | undefined,
  agent: AgentManagerAgent | undefined,
): WizardPlatformTools {
  const { info } = useAgentManagerInfo(agent ? undefined : installation);
  const version = agent
    ? agent.helmRelease?.chartVersion
    : info?.chart.schemaVersion;
  const seeded = agent?.toolset?.includes(PLATFORM_TOOLS_PRESET) ?? false;
  return useMemo(
    () => ({ composes: chartComposesPlatformTools(version), seeded }),
    [version, seeded],
  );
}

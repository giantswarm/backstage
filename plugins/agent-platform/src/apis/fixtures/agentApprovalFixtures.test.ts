import {
  MUSTER_NAMESPACE,
  type ToolSummary,
} from '@giantswarm/backstage-plugin-muster-react';

import { grantsOfApproval } from './agentApprovalFixtures';

/**
 * muster's report of the agent's list: one tool that its connector, in
 * muster's own namespace, asks for. It says nothing of the guest's rights on
 * the connector, as muster's report does once it drops `connectorAdmin`.
 */
const mockReport: ToolSummary[] = [
  {
    name: 'x_github_merge',
    server: 'github',
    kind: 'tool',
    approval: {
      setting: 'ask',
      source: 'tool',
      entry: 'tool:x_github_merge',
      admin: { setting: 'ask', source: 'tool' },
    },
    connectors: [
      {
        server: 'github',
        namespace: MUSTER_NAMESPACE,
        uid: 'uid-github',
        tool: 'merge',
      },
    ],
  },
];

jest.mock('@giantswarm/backstage-plugin-muster/fixtures', () => ({
  musterAgentToolReportOf: () => mockReport,
}));

describe('grantsOfApproval', () => {
  // The refusal on an organization's connector, whose admin the guest is
  // not, is the agent-manager fixture's test (mcpServers/agentManager.test.ts).
  it("grants an Allow over the Ask of a connector in muster's own namespace, whose admin the guest is", () => {
    const entry = 'tool:x_github_merge';
    expect(
      grantsOfApproval(
        'meadow',
        [{ [entry]: 'Allow' }],
        undefined,
        new Set([entry]),
        2,
      ),
    ).toEqual([
      expect.objectContaining({
        entry,
        server: 'github',
        connectorUid: 'uid-github',
        tools: ['merge'],
        generation: 2,
      }),
    ]);
  });
});

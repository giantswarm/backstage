import { fixtureDataSet } from '@giantswarm/backstage-plugin-gs-common/fixtures';

import { grantsOfApproval } from './agentApprovalFixtures';

const INSTALLATION = 'meadow';

describe('grantsOfApproval', () => {
  // The refusal on an organization's connector, whose admin the guest is
  // not, is the agent-manager fixture's test (mcpServers/agentManager.test.ts).
  it("grants an Allow over the Ask of muster's own connectors, whose admin the guest is", () => {
    const entries = fixtureDataSet()
      .connectors.filter(
        connector =>
          connector.installation === INSTALLATION && !connector.namespace,
      )
      .map(connector => `server:${connector.name}`);
    const grants = grantsOfApproval(
      INSTALLATION,
      entries.map(entry => ({ [entry]: 'Allow' as const })),
      undefined,
      new Set(entries),
      2,
    );
    expect(grants).not.toHaveLength(0);
  });
});

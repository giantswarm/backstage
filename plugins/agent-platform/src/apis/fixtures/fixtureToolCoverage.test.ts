// eslint-disable-next-line no-restricted-imports
import path from 'path';

// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- fixture MCP servers are muster's.
import {
  fixtureToolCoverage,
  fixtureToolNames,
} from '@giantswarm/backstage-plugin-muster/testUtils';

// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- the fixture cluster-manager answers its tools.
import {
  CLUSTER_MANAGER_TOOLS,
  clusterManagerToolName,
} from '@giantswarm/backstage-plugin-cluster-manager';
import { agentPlatformFixtureMcpServers } from './mcpServers';

/**
 * The drift guard of fixture mode (docs/fixtures.md): every tool the
 * agent-platform pages call through muster has a fixture handler, or is
 * listed below with the reason, so a new tool shows in the pull request that
 * calls it.
 */

/**
 * The tools the pages call that fixture mode does not answer. A call fails
 * with `FixtureToolMissingError` and the page shows the error.
 */
const NOT_SERVED = new Set([
  // Deleting a workload cluster from the Clusters page. The fixture
  // cluster-manager's `get_info` leaves it out of its tools, so the page does
  // not offer it.
  clusterManagerToolName(CLUSTER_MANAGER_TOOLS.deleteCluster),
]);

/** The calls whose tool name is only known at runtime: none. */
const UNRESOLVED = new Set<string>();

describe('fixture mode’s tool handlers', () => {
  const report = fixtureToolCoverage({
    // The fixture cluster-manager answers the cluster-manager plugin's calls
    // too: its GPU node pools build on that plugin.
    srcDir: [
      path.resolve(__dirname, '../..'),
      path.resolve(__dirname, '../../../../cluster-manager/src'),
    ],
    handled: fixtureToolNames(agentPlatformFixtureMcpServers),
    notServed: NOT_SERVED,
    unresolved: UNRESOLVED,
  });

  it('answer every tool the pages call, or list it as not served', () => {
    expect(report.missing).toEqual([]);
  });

  it('list nothing as not served that is answered or no longer called', () => {
    expect(report.staleNotServed).toEqual([]);
  });

  it('know every tool name the pages call, or list the call', () => {
    expect(report.unresolved).toEqual([]);
  });

  it('list no call whose tool name is now known', () => {
    expect(report.staleUnresolved).toEqual([]);
  });
});

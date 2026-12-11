import { connectToMuster, expect, open, test } from './fixtures';
import { connectorRow, SHOWN } from './connectors';
import { lab } from './lab';

/**
 * The muster section as a person who may not list muster's CRs
 * cluster-wide. The lab's developer holds only the chart's namespaced
 * `agent-platform:user` grants: the MCPServers of muster's namespace, no
 * Workflows. The section reads muster's namespace instead and shows the
 * servers, and no workflows, with no "Errors when trying to fetch resources"
 * on Customize.
 */
const scope = `?installation=${lab.installation}`;
const fetchError = /Errors when trying to fetch resources/;

test('a person with only namespaced agent-platform:user grants sees the connectors, no 403', async ({
  signInAs,
}) => {
  const dev = await signInAs(lab.users.dev);
  await open(
    dev,
    `/customize/connectors${scope}&tags=agent-platform&platform=show`,
    lab.users.dev,
  );
  await connectToMuster(dev, dev.getByRole('grid'));
  await expect(
    connectorRow(dev, SHOWN.muster),
    'the servers of muster’s namespace are listed',
  ).toBeVisible({ timeout: 60_000 });
  await expect(dev.getByText(fetchError)).toHaveCount(0);

  await open(dev, `/customize/workflows${scope}`, lab.users.dev);
  await expect(
    dev.getByRole('tab', { name: 'Workflows (0)' }),
    'no workflows the person may read, and no error',
  ).toBeVisible({ timeout: 60_000 });
  await expect(dev.getByText(fetchError)).toHaveCount(0);
});

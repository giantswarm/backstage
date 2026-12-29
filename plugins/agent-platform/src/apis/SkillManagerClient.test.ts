import type { MusterApi } from '@giantswarm/backstage-plugin-muster-react';

import { SkillManagerClient } from './SkillManagerClient';

describe('SkillManagerClient', () => {
  const callTool = jest.fn().mockResolvedValue({ repositories: [] });
  const client = new SkillManagerClient(
    { callTool } as unknown as MusterApi,
    'graveler',
  );

  beforeEach(() => callTool.mockClear());

  it('opens no page to list skills', async () => {
    await client.listSkills();
    expect(callTool.mock.calls).toEqual([
      ['x_skill-manager_list_skills', {}, 'graveler'],
    ]);
  });

  it("may open the Git host's page to connect it", async () => {
    await client.connectAndListSkills();
    expect(callTool).toHaveBeenCalledWith(
      'x_skill-manager_list_skills',
      { connect: true },
      'graveler',
      { urlElicitation: true },
    );
  });
});

import { MusterInputNotAcceptedError } from '@giantswarm/backstage-plugin-muster-react';

import { DirectApprovals, fixtureMusterOrigin } from './directApprovals';

const REQUEST = {
  origin: fixtureMusterOrigin('meadow'),
  installation: 'meadow',
  server: 'cluster-manager',
  tool: 'deploy_app',
  exposed: 'x_cluster-manager_deploy_app',
  args: { cluster: 'wc1', registryPassword: 'secret' },
  writeOnly: ['registryPassword'],
};

describe('DirectApprovals', () => {
  it('refuses a call that cannot show the approval page', async () => {
    await expect(
      new DirectApprovals().ask({ ...REQUEST, options: undefined }),
    ).rejects.toThrow(/approval_required/);
  });

  it('runs the call once the person approved it on the page, write-only values hidden', async () => {
    const approvals = new DirectApprovals();
    const approvalPage = jest.fn(async ({ url }: { url: string }) => {
      const view = approvals.view(url)!;
      expect(view.status).toBe('pending');
      expect(
        view.arguments.find(a => a.key === 'registryPassword')?.value,
      ).not.toContain('secret');
      expect(approvals.decide(url, 'approve')).toEqual({ status: 'approved' });
      expect(approvals.decide(url, 'decline')).toEqual({ decided: 'approved' });
      return 'accept' as const;
    });
    await expect(
      approvals.ask({ ...REQUEST, options: { approvalPage } }),
    ).resolves.toBeUndefined();
    expect(approvalPage.mock.calls[0][0].url).toMatch(
      /^https:\/\/muster\.meadow\.example\.com\/approvals\/fixtureapproval0001$/,
    );
  });

  it('ends the call as the portal client does when the person declined, or left the page', async () => {
    const approvals = new DirectApprovals();
    const declined: unknown = await approvals
      .ask({
        ...REQUEST,
        options: {
          approvalPage: async ({ url }) => {
            approvals.decide(url, 'decline');
            return 'decline';
          },
        },
      })
      .catch(e => e);
    expect(declined).toBeInstanceOf(MusterInputNotAcceptedError);
    expect(declined).toMatchObject({
      action: 'decline',
      cause: {
        message:
          'declined: the person declined x_cluster-manager_deploy_app. It did not run.',
      },
    });
    const left: unknown = await approvals
      .ask({ ...REQUEST, options: { approvalPage: async () => 'cancel' } })
      .catch(e => e);
    expect(left).toBeInstanceOf(MusterInputNotAcceptedError);
    expect(left).toMatchObject({ action: 'cancel' });
  });
});

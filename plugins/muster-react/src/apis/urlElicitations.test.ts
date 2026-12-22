import { isMusterApprovalPage, UrlElicitationAnswers } from './urlElicitations';

const APPROVAL = 'https://muster.inst.example.com/approvals/abc123';
const SIGN_IN = 'https://muster.inst.example.com/oauth/connect?server=x';

function answers(approvalPage?: jest.Mock) {
  const open = jest.fn(async () => 'accept' as const);
  return {
    open,
    answers: new UrlElicitationAnswers({ open } as never, { approvalPage }),
  };
}

describe('isMusterApprovalPage', () => {
  it('names muster’s approval pages only', () => {
    expect(isMusterApprovalPage(APPROVAL)).toBe(true);
    expect(isMusterApprovalPage(SIGN_IN)).toBe(false);
    expect(isMusterApprovalPage('ftp://x.example.com/approvals/abc')).toBe(
      false,
    );
    expect(isMusterApprovalPage('https://x.example.com/approvals/a/b')).toBe(
      false,
    );
  });
});

describe('UrlElicitationAnswers with an approval page', () => {
  it('gives the approval to the page, and other pages to the consent dialog', async () => {
    const approvalPage = jest.fn(async () => 'accept' as const);
    const { open, answers: a } = answers(approvalPage);
    const answer = await a.answer(
      'x_cluster-manager_deploy_app',
      [
        { key: 'approval', url: APPROVAL, message: 'Approve' },
        { key: 'sign-in', url: SIGN_IN, message: 'Sign in' },
      ] as never,
      undefined,
    );
    expect(approvalPage).toHaveBeenCalledWith({
      url: APPROVAL,
      message: 'Approve',
    });
    expect(open).toHaveBeenCalledTimes(1);
    expect(open.mock.calls[0]).toEqual([
      expect.objectContaining({ url: SIGN_IN }),
    ]);
    expect(answer.inputResponses).toEqual({
      approval: { action: 'accept' },
      'sign-in': { action: 'accept' },
    });
  });

  it('puts the approval to the consent dialog when the page cannot show it', async () => {
    const approvalPage = jest.fn(async () => undefined);
    const { open, answers: a } = answers(approvalPage);
    await a.answer(
      'x_cluster-manager_deploy_app',
      [{ key: 'approval', url: APPROVAL }] as never,
      undefined,
    );
    expect(open).toHaveBeenCalledWith(
      expect.objectContaining({ url: APPROVAL }),
    );
  });
});

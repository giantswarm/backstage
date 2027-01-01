import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConnectMargeAlert } from './ConnectMargeAlert';

const mockConnect = jest.fn();
jest.mock('../../hooks/useMarge', () => ({
  useConnectMargeGitHub: () => ({
    isPending: false,
    error: null,
    connect: mockConnect,
  }),
  useMargeServerName: () => 'mcp-marge',
}));
jest.mock('@giantswarm/backstage-plugin-muster-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-muster-react'),
  ServerSignIn: () => <div data-testid="server-sign-in" />,
  useConnectorLabel: (_installation: string, name: string) =>
    name === 'mcp-marge' ? 'Marge' : name,
}));

describe('ConnectMargeAlert', () => {
  it("says muster's sign-in request in its own words, with the connector's display name", () => {
    render(
      <ConnectMargeAlert
        installation="gazelle"
        error={{
          message:
            "auth_required: server 'mcp-marge' requires authentication; sign in to it to use its tools.",
          signInRequired: true,
          githubAuthorizationRequired: false,
        }}
      />,
    );

    expect(screen.getByText('Sign in to GitHub for Marge')).toBeInTheDocument();
    expect(
      screen.getByText(/You have not given it that grant on gazelle yet\./),
    ).toBeInTheDocument();
    expect(screen.queryByText(/requires authentication/)).toBeNull();
    expect(screen.getByTestId('server-sign-in')).toBeInTheDocument();
  });

  // A tool not found may be a marge that is not registered or is down: a
  // sign-in may not fix it, so the answer stays in sight.
  it('keeps any other answer in sight', () => {
    render(
      <ConnectMargeAlert
        installation="gazelle"
        error={{
          message: 'tool not found: x_marge_list_queue',
          signInRequired: false,
          githubAuthorizationRequired: false,
        }}
      />,
    );

    expect(
      screen.getByText('tool not found: x_marge_list_queue'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Your session on gazelle cannot use it yet\./),
    ).toBeInTheDocument();
  });

  it("asks for marge's GitHub App on a click, not for the sign-in", async () => {
    render(
      <ConnectMargeAlert
        installation="gazelle"
        error={{
          message: "Authorize marge's GitHub App",
          signInRequired: false,
          githubAuthorizationRequired: true,
        }}
      />,
    );

    expect(screen.queryByTestId('server-sign-in')).toBeNull();
    expect(mockConnect).not.toHaveBeenCalled();
    await userEvent.click(
      screen.getByRole('button', { name: 'Connect GitHub' }),
    );
    expect(mockConnect).toHaveBeenCalledTimes(1);
  });
});

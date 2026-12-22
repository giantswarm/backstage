import { TestApiProvider, renderInTestApp } from '@backstage/test-utils';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  ExternalUrlConsentManager,
  externalUrlConsentApiRef,
} from '../../apis/externalUrlConsent';
import { ExternalUrlConsentDialogHost } from './ExternalUrlConsentDialog';

const CREDENTIAL_PAGES = [
  { installation: 'graveler', origin: 'https://credentials.example.com' },
];

async function renderHost() {
  const openUrl = jest.fn();
  const manager = new ExternalUrlConsentManager(openUrl);
  await renderInTestApp(
    <TestApiProvider apis={[[externalUrlConsentApiRef, manager]]}>
      <ExternalUrlConsentDialogHost credentialPages={CREDENTIAL_PAGES} />
    </TestApiProvider>,
  );
  return { manager, openUrl };
}

describe('ExternalUrlConsentDialogHost', () => {
  it('shows the full address with the domain highlighted, as text', async () => {
    const { manager, openUrl } = await renderHost();

    const answered = manager.open({
      url: 'https://login.github.com.evil.example/oauth?state=abc',
      requester: 'GitHub',
      message: 'Sign in to GitHub to continue.',
    });

    const address = await screen.findByTestId('external-url');
    expect(address).toHaveTextContent(
      'https://login.github.com.evil.example/oauth?state=abc',
    );
    expect(address.querySelector('mark')).toHaveTextContent('evil.example');
    expect(screen.getByTestId('external-url-host')).toHaveTextContent(
      'login.github.com.evil.example',
    );
    expect(screen.getByRole('dialog')).toHaveTextContent(
      'Sign in to GitHub to continue.',
    );
    expect(screen.getByRole('dialog').querySelector('a')).toBeNull();

    await userEvent.click(
      screen.getByRole('button', { name: 'Open page in new tab' }),
    );

    await expect(answered).resolves.toBe('accept');
    expect(openUrl).toHaveBeenCalledWith(
      'https://login.github.com.evil.example/oauth?state=abc',
      'tab',
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('names the full host on a wildcard-DNS domain, not just its registrable domain', async () => {
    const { manager } = await renderHost();

    manager.open({
      url: 'https://muster.127.0.0.1.nip.io:8443/approvals/ABC',
      requester: 'default-agent',
    });

    expect(await screen.findByTestId('external-url-host')).toHaveTextContent(
      /^muster\.127\.0\.0\.1\.nip\.io$/,
    );
  });

  it('warns about a punycode domain', async () => {
    const { manager } = await renderHost();

    manager.open({ url: 'https://аpple.com/', requester: 'miro' });

    expect(await screen.findByTestId('external-url')).toHaveTextContent(
      'https://xn--pple-43d.com/',
    );
    expect(screen.getByText(/punycode form/)).toBeInTheDocument();
  });

  it("answers decline for Don't open page, and opens nothing", async () => {
    const { manager, openUrl } = await renderHost();

    const answered = manager.open({
      url: 'https://example.com',
      requester: 'miro',
    });
    await userEvent.click(
      await screen.findByRole('button', { name: "Don't open page" }),
    );

    await expect(answered).resolves.toBe('decline');
    expect(openUrl).not.toHaveBeenCalled();
  });

  it('answers cancel for Escape', async () => {
    const { manager, openUrl } = await renderHost();

    const answered = manager.open({
      url: 'https://example.com',
      requester: 'miro',
    });
    await screen.findByRole('dialog');
    await userEvent.keyboard('{Escape}');

    await expect(answered).resolves.toBe('cancel');
    expect(openUrl).not.toHaveBeenCalled();
  });

  it('offers no way to open an address that is no web page', async () => {
    const { manager } = await renderHost();

    // eslint-disable-next-line no-script-url
    manager.open({ url: 'javascript:alert(1)', requester: 'miro' });

    expect(await screen.findByText(/not a web page/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Open/ })).toBeNull();
  });

  it('opens a page in a window of its own when asked to', async () => {
    const { manager, openUrl } = await renderHost();
    const answered = manager.open({
      url: 'https://credentials.example.com/credentials/op-1',
      requester: 'agent-manager',
      target: 'popup',
    });

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(
      'This opens in a new window. You may be asked to sign in.',
    );
    expect(dialog).toHaveTextContent('Credential page of graveler');
    await userEvent.click(
      screen.getByRole('button', { name: 'Open credential page' }),
    );

    await expect(answered).resolves.toBe('accept');
    expect(openUrl).toHaveBeenCalledWith(
      'https://credentials.example.com/credentials/op-1',
      'popup',
    );
  });

  it.each([
    [
      'another host',
      'https://credentials.example.com.evil.example/credentials/op-1',
    ],
    ['another port', 'https://credentials.example.com:8443/credentials/op-1'],
    ['plain http', 'http://credentials.example.com/credentials/op-1'],
  ])(
    'names no credential page outside the credential origins (%s)',
    async (_case, url) => {
      const { manager } = await renderHost();
      manager.open({ url, requester: 'agent-manager', target: 'popup' });

      const dialog = await screen.findByRole('dialog');
      expect(dialog).not.toHaveTextContent('Credential page of');
      expect(
        screen.queryByRole('button', { name: 'Open credential page' }),
      ).toBeNull();
    },
  );

  it.each([
    ['Continue', 'accept', false],
    ['Open page again', 'accept', true],
    ['Cancel', 'cancel', false],
  ] as const)(
    'on a page not done yet, %s answers %s',
    async (button, answer, opens) => {
      const { manager, openUrl } = await renderHost();
      const answered = manager.open({
        url: 'https://credentials.example.com/credentials/op-1',
        requester: 'agent-manager',
        target: 'popup',
        waiting: true,
      });

      const dialog = await screen.findByRole('dialog');
      expect(dialog).toHaveTextContent('Finish on the page for agent-manager');
      expect(dialog).toHaveTextContent(
        'agent-manager has not received what it asked for on this page yet. Finish there, then continue.',
      );
      await userEvent.click(screen.getByRole('button', { name: button }));

      await expect(answered).resolves.toBe(answer);
      expect(openUrl).toHaveBeenCalledTimes(opens ? 1 : 0);
    },
  );
});

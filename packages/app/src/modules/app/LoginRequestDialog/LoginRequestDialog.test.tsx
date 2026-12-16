import { oauthRequestApiRef } from '@backstage/core-plugin-api';
import { renderInTestApp } from '@backstage/frontend-test-utils';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PopupBlockedError } from '@giantswarm/backstage-plugin-gs';
import { LoginRequestDialog } from './LoginRequestDialog';

type Request = {
  provider: { title: string; icon: null; message?: string };
  trigger: jest.Mock;
  reject: jest.Mock;
};

function oauthRequestApiWith(requests: Request[]) {
  let listener: ((next: Request[]) => void) | undefined;
  return {
    api: {
      createAuthRequester: jest.fn(),
      authRequest$: () => ({
        subscribe: (next: (value: Request[]) => void) => {
          listener = next;
          next(requests);
          return { unsubscribe: () => {}, closed: false };
        },
      }),
    },
    publish: (next: Request[]) => listener?.(next),
  };
}

function request(trigger: jest.Mock): Request {
  return {
    provider: { title: 'Dex', icon: null },
    trigger,
    reject: jest.fn(),
  };
}

async function renderDialog(requests: Request[]) {
  const oauth = oauthRequestApiWith(requests);
  await renderInTestApp(<LoginRequestDialog />, {
    config: { app: { title: 'Acme Portal' } },
    apis: [[oauthRequestApiRef, oauth.api as any]],
  });
  return oauth;
}

function blockedError(continueInThisTab: jest.Mock) {
  return new PopupBlockedError(continueInThisTab);
}

describe('LoginRequestDialog', () => {
  it('lists the pending sign-in with upstream’s words', async () => {
    await renderDialog([request(jest.fn())]);

    const dialog = await screen.findByRole('dialog', {
      name: 'Login Required',
    });
    expect(within(dialog).getByText('Dex')).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        'Sign-in to allow Acme Portal access to Dex APIs and identities.',
      ),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: 'Log in' }),
    ).toBeInTheDocument();
  });

  it('stays closed without pending sign-ins', async () => {
    await renderDialog([]);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('logs in through the request', async () => {
    const trigger = jest.fn().mockResolvedValue(undefined);
    await renderDialog([request(trigger)]);

    await userEvent.click(
      await screen.findByRole('button', { name: 'Log in' }),
    );

    expect(trigger).toHaveBeenCalledTimes(1);
  });

  it('shows why a login failed, and lets the person try again', async () => {
    const trigger = jest
      .fn()
      .mockRejectedValue(new Error('Login failed, popup was closed'));
    await renderDialog([request(trigger)]);

    await userEvent.click(
      await screen.findByRole('button', { name: 'Log in' }),
    );

    expect(
      await screen.findByText('Login failed, popup was closed'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Log in' })).toBeEnabled();
  });

  it('rejects every request with Reject All', async () => {
    const first = request(jest.fn());
    await renderDialog([first]);

    await userEvent.click(
      await screen.findByRole('button', { name: 'Reject All' }),
    );

    expect(first.reject).toHaveBeenCalled();
  });

  describe('when the browser blocks the popup', () => {
    it('offers to try again or to continue in this tab, warning about unsaved changes', async () => {
      const continueInThisTab = jest.fn(() => new Promise<never>(() => {}));
      const trigger = jest
        .fn()
        .mockRejectedValue(blockedError(continueInThisTab));
      await renderDialog([request(trigger)]);

      await userEvent.click(
        await screen.findByRole('button', { name: 'Log in' }),
      );

      expect(
        await screen.findByText('Your browser blocked the sign-in window.'),
      ).toBeInTheDocument();
      expect(
        screen.getByText(
          'Allow pop-ups for this site in your browser, then try again. Or continue in this tab: the page reloads, and unsaved changes on it are lost.',
        ),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Log in' }),
      ).not.toBeInTheDocument();
      // Nothing left the page on its own.
      expect(continueInThisTab).not.toHaveBeenCalled();
    });

    it('tries the popup again', async () => {
      const trigger = jest
        .fn()
        .mockRejectedValueOnce(blockedError(jest.fn()))
        .mockResolvedValueOnce(undefined);
      await renderDialog([request(trigger)]);

      await userEvent.click(
        await screen.findByRole('button', { name: 'Log in' }),
      );
      await userEvent.click(
        await screen.findByRole('button', { name: 'Try again' }),
      );

      expect(trigger).toHaveBeenCalledTimes(2);
    });

    it('continues in this tab on request, and keeps every button disabled while it leaves', async () => {
      const continueInThisTab = jest.fn(() => new Promise<never>(() => {}));
      const trigger = jest
        .fn()
        .mockRejectedValue(blockedError(continueInThisTab));
      await renderDialog([request(trigger)]);

      await userEvent.click(
        await screen.findByRole('button', { name: 'Log in' }),
      );
      await userEvent.click(
        await screen.findByRole('button', { name: 'Continue in this tab' }),
      );

      expect(continueInThisTab).toHaveBeenCalledTimes(1);
      await waitFor(() =>
        expect(
          screen.getByRole('button', { name: 'Reject All' }),
        ).toBeDisabled(),
      );
    });

    it('works again when the person comes back from the sign-in with Back', async () => {
      const continueInThisTab = jest.fn(() =>
        Promise.reject(
          Object.assign(new Error('Sign-in was cancelled.'), {
            name: 'PopupClosedError',
          }),
        ),
      );
      const trigger = jest
        .fn()
        .mockRejectedValue(blockedError(continueInThisTab));
      await renderDialog([request(trigger)]);

      await userEvent.click(
        await screen.findByRole('button', { name: 'Log in' }),
      );
      await userEvent.click(
        await screen.findByRole('button', { name: 'Continue in this tab' }),
      );

      expect(
        await screen.findByText('Sign-in was cancelled.'),
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Log in' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Reject All' })).toBeEnabled();
    });
  });
});

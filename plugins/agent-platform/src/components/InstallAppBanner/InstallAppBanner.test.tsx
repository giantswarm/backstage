import { storageApiRef } from '@backstage/core-plugin-api';
import { mockApis, renderInTestApp } from '@backstage/frontend-test-utils';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { InstallMethod } from '@giantswarm/backstage-plugin-ui-react';
import {
  mockDesktopLayout,
  mockPhoneLayout,
  type MockedLayout,
} from '@giantswarm/backstage-plugin-ui-react/testUtils';
import { InstallAppBanner } from './InstallAppBanner';

let method: InstallMethod = 'none';
const install = jest.fn<Promise<boolean>, []>();
jest.mock('@giantswarm/backstage-plugin-ui-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-ui-react'),
  useInstallApp: () => ({ method, install }),
}));

function render(storage = mockApis.storage()) {
  return renderInTestApp(<InstallAppBanner />, {
    apis: [[storageApiRef, storage]],
  });
}

const banner = () => screen.queryByRole('region', { name: 'Install the app' });

describe('InstallAppBanner', () => {
  let layout: MockedLayout | undefined;

  beforeEach(() => {
    method = 'none';
    install.mockReset();
  });
  afterEach(() => layout?.restore());

  it('offers the browser prompt on a phone', async () => {
    layout = mockPhoneLayout();
    method = 'prompt';
    install.mockResolvedValue(false);

    await render();

    expect(banner()).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Install' }));
    expect(install).toHaveBeenCalled();
  });

  it('says how to add it from the Share sheet on iOS', async () => {
    layout = mockPhoneLayout();
    method = 'share-sheet';

    await render();

    expect(screen.getByText(/Tap Share in the browser/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Install' })).toBeNull();
  });

  it('renders nothing where the portal cannot be installed, or is', async () => {
    layout = mockPhoneLayout();

    await render();

    expect(banner()).not.toBeInTheDocument();
  });

  it('renders nothing on a desktop', async () => {
    layout = mockDesktopLayout();
    method = 'prompt';

    await render();

    expect(banner()).not.toBeInTheDocument();
  });

  it('stays gone once dismissed', async () => {
    layout = mockPhoneLayout();
    method = 'share-sheet';
    const storage = mockApis.storage();

    const { unmount } = await render(storage);
    await userEvent.click(
      screen.getByRole('button', {
        name: "Dismiss, and don't show this again",
      }),
    );
    await waitFor(() => expect(banner()).not.toBeInTheDocument());
    unmount();

    await render(storage);
    expect(banner()).not.toBeInTheDocument();
  });

  it('goes for good once the app is installed', async () => {
    layout = mockPhoneLayout();
    method = 'prompt';
    install.mockResolvedValue(true);

    await render();
    await userEvent.click(screen.getByRole('button', { name: 'Install' }));

    await waitFor(() => expect(banner()).not.toBeInTheDocument());
  });
});

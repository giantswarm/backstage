import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { AddSourceResult } from '../../lib/toolchainManager';
import {
  AddToolchainSourceDialog,
  repositoryName,
} from './AddToolchainSourceDialog';

const mockAdd = {
  mutate: jest.fn(),
  reset: jest.fn(),
  isPending: false,
  error: null as Error | null,
  data: undefined as AddSourceResult | undefined,
};
// The installation the dialog writes to, as its hook was last called with.
let mockAddInstallation: string | undefined;
jest.mock('../../hooks/useToolchainWrites', () => ({
  useAddToolchainSource: (installation: string) => {
    mockAddInstallation = installation;
    return mockAdd;
  },
}));
jest.mock('../ToolchainGrantPrompt', () => ({
  ToolchainGrantPrompt: () => <p>Grant the App</p>,
}));

function renderDialog(installations = ['gazelle']) {
  return render(
    <AddToolchainSourceDialog
      installations={installations}
      isOpen
      onOpenChange={jest.fn()}
    />,
  );
}

beforeEach(() => {
  mockAdd.mutate.mockReset();
  mockAdd.data = undefined;
  mockAdd.error = null;
});

describe('AddToolchainSourceDialog', () => {
  it('adds to the one installation without asking which', () => {
    renderDialog();

    expect(
      screen.queryByRole('button', { name: /Environment/ }),
    ).not.toBeInTheDocument();
    expect(mockAddInstallation).toBe('gazelle');
  });

  it('asks which environment where there are several, the first picked', async () => {
    renderDialog(['gazelle', 'otter']);

    expect(mockAddInstallation).toBe('gazelle');
    await userEvent.click(screen.getByRole('button', { name: /Environment/ }));
    await userEvent.click(await screen.findByRole('option', { name: 'otter' }));
    expect(mockAddInstallation).toBe('otter');
  });

  it('adds the repository with its registry and Slack channel, trimmed', async () => {
    renderDialog();

    await userEvent.type(
      screen.getByRole('textbox', { name: /Repository/ }),
      ' https://github.com/acme/toolchains/ ',
    );
    await userEvent.type(
      screen.getByRole('textbox', { name: /Registry/ }),
      'registry.example.com/acme',
    );
    await userEvent.type(
      screen.getByRole('textbox', { name: /Slack channel/ }),
      '#team-toolchains',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Add source' }));

    expect(mockAdd.mutate).toHaveBeenCalledWith({
      repository: 'acme/toolchains',
      registry: 'registry.example.com/acme',
      slackChannel: '#team-toolchains',
    });
  });

  it('shows every error on submit and adds nothing', async () => {
    renderDialog();

    await userEvent.click(screen.getByRole('button', { name: 'Add source' }));

    expect(mockAdd.mutate).not.toHaveBeenCalled();
    expect(
      screen.getByText(
        'Enter the repository as owner/name, e.g. my-org/toolchains',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Enter the Slack channel, e.g. #team-toolchains'),
    ).toBeInTheDocument();
  });

  it('says the source waits for an owner once added', () => {
    mockAdd.data = {
      source: {
        name: 'acme',
        repository: 'acme/toolchains',
        url: 'https://github.com/acme/toolchains',
        registry: 'registry.example.com/acme',
        origin: 'added',
        phase: 'Pending',
        offered: false,
      },
      message: 'added',
    };
    renderDialog();

    expect(screen.getByText('acme/toolchains added')).toBeInTheDocument();
    expect(
      screen.getByText(/once an owner of the installation approves it/),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument();
  });

  it("hands the manager's refusal to the grant prompt", () => {
    mockAdd.data = {
      status: 'install_required',
      installURL: 'https://github.com/apps/toolchain-manager/installations/new',
      message: 'The App is not installed on acme/toolchains.',
    };
    renderDialog();

    expect(screen.getByText('Grant the App')).toBeInTheDocument();
  });

  it('opens empty again after it was closed', async () => {
    const onOpenChange = jest.fn();
    const { rerender } = render(
      <AddToolchainSourceDialog
        installations={['gazelle']}
        isOpen
        onOpenChange={onOpenChange}
      />,
    );
    await userEvent.type(
      screen.getByRole('textbox', { name: /Repository/ }),
      'acme/toolchains',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(mockAdd.reset).toHaveBeenCalled();

    rerender(
      <AddToolchainSourceDialog
        installations={['gazelle']}
        isOpen
        onOpenChange={onOpenChange}
      />,
    );
    expect(screen.getByRole('textbox', { name: /Repository/ })).toHaveValue('');
  });
});

describe('repositoryName', () => {
  it.each([
    ['acme/toolchains', 'acme/toolchains'],
    [' https://github.com/acme/toolchains/ ', 'acme/toolchains'],
    ['acme/toolchains/', 'acme/toolchains'],
  ])('reads %p as %p', (entered, name) => {
    expect(repositoryName(entered)).toBe(name);
  });
});

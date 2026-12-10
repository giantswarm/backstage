import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- the installations and the Clusters page's target are gs's.
import type { ClusterPageTarget } from '@giantswarm/backstage-plugin-gs';

import {
  ClusterDeletionProvider,
  ClusterMoreActionsMenu,
  CreateClusterAction,
  DeleteClusterAction,
} from './ClusterActions';

const mockTarget = jest.fn<ClusterPageTarget | undefined, []>();
const mockAvailability = jest.fn();
const mockInfoLost = { current: false };
const mockToast = { post: jest.fn() };

jest.mock('@backstage/frontend-plugin-api', () => ({
  ...jest.requireActual('@backstage/frontend-plugin-api'),
  useApi: () => mockToast,
}));

jest.mock('@giantswarm/backstage-plugin-gs', () => ({
  useClusterPageTarget: () => mockTarget(),
}));
jest.mock('@giantswarm/backstage-plugin-gs-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-gs-react'),
  useInstallations: () => ({
    installations: [{ name: 'inst-1' }, { name: 'inst-2' }],
  }),
}));

jest.mock('../../hooks/useClusterManager', () => ({
  useClusterManagerAvailability: (installations: string[]) =>
    mockAvailability(installations),
  useClusterManagerInfo: (installation: string | undefined) => ({
    info:
      installation && !mockInfoLost.current
        ? {
            version: '0.25.0',
            modes: { apply: true, commit: false },
            tools: ['delete_cluster'],
          }
        : undefined,
  }),
  useInstallationsOffering: (installations: string[]) => installations,
  useInstallationsOfferingState: (installations: string[]) => ({
    installations,
    isLoading: false,
  }),
}));

jest.mock('../DeleteClusterDialog', () => ({
  DeleteClusterDialog: ({
    isOpen,
    name,
    onDeleted,
  }: {
    isOpen: boolean;
    name: string;
    onDeleted?: (outcome: string) => void;
  }) =>
    isOpen ? (
      <div role="dialog">
        Delete cluster {name}?
        <button onClick={() => onDeleted?.('complete')}>Removed</button>
        <button onClick={() => onDeleted?.('under-way')}>Closed</button>
      </div>
    ) : null,
}));
jest.mock('../CreateClusterDialog', () => ({
  CreateClusterDialog: () => null,
}));

const CREATED: ClusterPageTarget = {
  installationName: 'inst-1',
  name: 'demo1',
  namespace: 'org-acme',
  organization: 'acme',
  isManagementCluster: false,
  isDeleting: false,
  helmRelease: { name: 'demo1', namespace: 'org-acme' },
};

describe('DeleteClusterAction', () => {
  beforeEach(() => {
    mockInfoLost.current = false;
    mockAvailability.mockImplementation(() => ({
      presenceOf: () => 'available',
    }));
  });

  it('offers Delete on a cluster create_cluster made', () => {
    mockTarget.mockReturnValue(CREATED);

    render(<DeleteClusterAction />);

    expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument();
  });

  it.each<[string, ClusterPageTarget]>([
    ['an App-based cluster', { ...CREATED, helmRelease: undefined }],
    [
      'a cluster another HelmRelease rendered',
      { ...CREATED, helmRelease: { name: 'fleet', namespace: 'org-acme' } },
    ],
    [
      'a cluster whose HelmRelease is in another namespace',
      { ...CREATED, helmRelease: { name: 'demo1', namespace: 'org-other' } },
    ],
    [
      'a cluster outside its organization’s namespace',
      {
        ...CREATED,
        organization: 'other',
      },
    ],
    ['the management cluster', { ...CREATED, isManagementCluster: true }],
    ['a cluster already being deleted', { ...CREATED, isDeleting: true }],
    [
      'the installation’s own cluster without the management label',
      {
        ...CREATED,
        name: 'inst-1',
        helmRelease: { name: 'inst-1', namespace: 'org-acme' },
      },
    ],
  ])('offers no Delete on %s, nor asks its cluster-manager', (_, target) => {
    mockTarget.mockReturnValue(target);

    render(<DeleteClusterAction />);

    expect(
      screen.queryByRole('button', { name: 'Delete' }),
    ).not.toBeInTheDocument();
    expect(mockAvailability).toHaveBeenLastCalledWith([]);
  });

  it("keeps the open dialog when cluster-manager's info is no longer read", () => {
    mockTarget.mockReturnValue(CREATED);
    const { rerender } = render(<DeleteClusterAction />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

    mockInfoLost.current = true;
    act(() => rerender(<DeleteClusterAction />));

    expect(screen.getByRole('dialog')).toHaveTextContent(
      'Delete cluster demo1?',
    );
  });

  it('shows Delete disabled, with the reason, where muster has no per-user sign-in', () => {
    mockTarget.mockReturnValue(CREATED);
    mockAvailability.mockImplementation(() => ({
      presenceOf: () => 'sharedIdentity',
    }));

    render(<DeleteClusterAction />);

    expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled();
    expect(
      screen.getByText(
        /Clusters are deleted through cluster-manager as you, and muster on inst-1 has no per-user sign-in in this portal/,
      ),
    ).toBeInTheDocument();
  });

  it.each<[string, ClusterPageTarget | undefined]>([
    ['being deleted', { ...CREATED, isDeleting: true }],
    ['gone', undefined],
  ])(
    'keeps the open dialog once the cluster is %s, without offering Delete again',
    (_, later) => {
      mockTarget.mockReturnValue(CREATED);
      const { rerender } = render(<DeleteClusterAction />);
      fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

      mockTarget.mockReturnValue(later);
      act(() => rerender(<DeleteClusterAction />));

      expect(screen.getByRole('dialog')).toHaveTextContent(
        'Delete cluster demo1?',
      );
      expect(
        screen.queryByRole('button', { name: 'Delete' }),
      ).not.toBeInTheDocument();
    },
  );
});

describe('CreateClusterAction', () => {
  it('offers Create cluster where cluster-manager is reached as the person', () => {
    mockAvailability.mockImplementation(() => ({
      available: ['inst-1'],
      sharedIdentity: ['inst-2'],
      isLoading: false,
    }));

    render(<CreateClusterAction />);

    expect(
      screen.getByRole('button', { name: 'Create cluster' }),
    ).toBeEnabled();
  });

  it('shows Create cluster disabled, with the reason, where every muster has no per-user sign-in', () => {
    mockAvailability.mockImplementation(() => ({
      available: [],
      sharedIdentity: ['inst-1', 'inst-2'],
      isLoading: false,
    }));

    render(<CreateClusterAction />);

    expect(
      screen.getByRole('button', { name: 'Create cluster' }),
    ).toBeDisabled();
    expect(
      screen.getByText(
        /Clusters are created through cluster-manager as you, and muster on inst-1, inst-2 has no per-user sign-in in this portal/,
      ),
    ).toBeInTheDocument();
  });

  it.each([
    ['while cluster-manager is still being looked for', [], true],
    ['where no muster lists cluster-manager', [], false],
  ])('offers nothing %s', (_, sharedIdentity, isLoading) => {
    mockAvailability.mockImplementation(() => ({
      available: [],
      sharedIdentity,
      isLoading,
    }));

    render(<CreateClusterAction />);

    expect(
      screen.queryByRole('button', { name: 'Create cluster' }),
    ).not.toBeInTheDocument();
  });
});

const OWN = [{ id: 'manifest', label: 'View manifest', onAction: jest.fn() }];

function Page({
  onRemoved = jest.fn(),
  withMenu = true,
}: {
  onRemoved?: () => void;
  withMenu?: boolean;
}) {
  return (
    <ClusterDeletionProvider onRemoved={onRemoved}>
      {withMenu ? <ClusterMoreActionsMenu items={OWN} /> : <p>No cluster</p>}
    </ClusterDeletionProvider>
  );
}

function renderMenu(onRemoved = jest.fn()) {
  return render(<Page onRemoved={onRemoved} />);
}

describe('ClusterMoreActionsMenu', () => {
  beforeEach(() => {
    mockInfoLost.current = false;
    mockToast.post.mockReset();
    mockAvailability.mockImplementation(() => ({
      presenceOf: () => 'available',
    }));
  });

  it("adds Delete cluster… to the page's own ⋮ menu, last and set apart, on a cluster create_cluster made", async () => {
    const user = userEvent.setup();
    mockTarget.mockReturnValue(CREATED);
    renderMenu();

    expect(
      screen.getAllByRole('button', { name: 'More actions' }),
    ).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'More actions' }));
    const items = await screen.findAllByRole('menuitem');
    expect(items.map(item => item.textContent)).toEqual([
      'View manifest',
      'Delete cluster…',
    ]);
    expect(screen.getByRole('separator')).toBeInTheDocument();
    await user.click(items[1]);

    expect(screen.getByRole('dialog')).toHaveTextContent(
      'Delete cluster demo1?',
    );
  });

  it("keeps only the page's own items on a cluster create_cluster did not make", async () => {
    const user = userEvent.setup();
    mockTarget.mockReturnValue({ ...CREATED, helmRelease: undefined });
    renderMenu();

    await user.click(screen.getByRole('button', { name: 'More actions' }));
    const items = await screen.findAllByRole('menuitem');
    expect(items.map(item => item.textContent)).toEqual(['View manifest']);
    expect(screen.queryByRole('separator')).toBeNull();
  });

  it('shows Delete cluster… disabled, with the reason, where muster has no per-user sign-in', async () => {
    const user = userEvent.setup();
    mockTarget.mockReturnValue(CREATED);
    mockAvailability.mockImplementation(() => ({
      presenceOf: () => 'sharedIdentity',
    }));
    renderMenu();

    await user.click(screen.getByRole('button', { name: 'More actions' }));
    const item = await screen.findByRole('menuitem', {
      name: /Delete cluster…/,
    });
    expect(item).toHaveAttribute('aria-disabled', 'true');
    expect(item).toHaveTextContent(
      /Clusters are deleted through cluster-manager as you, and muster on inst-1 has no per-user sign-in/,
    );
  });

  it.each([
    ['Removed', 'demo1 is deleted'],
    ['Closed', 'demo1 is being deleted'],
  ])(
    'says how the removal stands and leaves once the dialog lets go of it (%s)',
    async (button, title) => {
      const user = userEvent.setup();
      const onRemoved = jest.fn();
      mockTarget.mockReturnValue(CREATED);
      renderMenu(onRemoved);
      await user.click(screen.getByRole('button', { name: 'More actions' }));
      await user.click(
        await screen.findByRole('menuitem', { name: 'Delete cluster…' }),
      );

      await user.click(screen.getByRole('button', { name: button }));

      expect(mockToast.post).toHaveBeenCalledWith(
        expect.objectContaining({ title }),
      );
      expect(onRemoved).toHaveBeenCalledTimes(1);
    },
  );

  it('keeps the open dialog once the page takes its menu away, as when it no longer reads the gone cluster', async () => {
    const user = userEvent.setup();
    mockTarget.mockReturnValue(CREATED);
    const { rerender } = renderMenu();
    await user.click(screen.getByRole('button', { name: 'More actions' }));
    await user.click(
      await screen.findByRole('menuitem', { name: 'Delete cluster…' }),
    );

    mockTarget.mockReturnValue(undefined);
    act(() => rerender(<Page withMenu={false} />));

    expect(screen.getByText('No cluster')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toHaveTextContent(
      'Delete cluster demo1?',
    );
  });
});

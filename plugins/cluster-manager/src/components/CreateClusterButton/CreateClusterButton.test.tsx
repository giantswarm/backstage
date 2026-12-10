import { renderInTestApp } from '@backstage/frontend-test-utils';
import { screen } from '@testing-library/react';

import type { CreateClusterOffer } from '../../hooks/useCreateClusterOffer';
import { CreateClusterButton } from './CreateClusterButton';

let mockOffer: CreateClusterOffer;
jest.mock('../../hooks/useCreateClusterOffer', () => ({
  useCreateClusterOffer: () => mockOffer,
}));

describe('CreateClusterButton', () => {
  it('links to the create page where an environment offers create_cluster', async () => {
    mockOffer = { installations: ['inst-1'], isLoading: false };
    await renderInTestApp(
      <CreateClusterButton href="/platform/clusters/new" />,
    );
    expect(
      screen.getByRole('link', { name: 'Create cluster' }),
    ).toHaveAttribute('href', '/platform/clusters/new');
  });

  it('is disabled, saying why, where muster has no per-user sign-in', async () => {
    mockOffer = {
      installations: [],
      isLoading: false,
      disabledReason: 'Clusters are created through cluster-manager as you.',
    };
    await renderInTestApp(
      <CreateClusterButton href="/platform/clusters/new" />,
    );
    const button = screen.getByRole('button', { name: 'Create cluster' });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription(
      expect.stringContaining('Clusters are created through cluster-manager'),
    );
  });

  it('is not there anywhere else', async () => {
    mockOffer = { installations: [], isLoading: false };
    await renderInTestApp(
      <CreateClusterButton href="/platform/clusters/new" />,
    );
    expect(screen.queryByText('Create cluster')).toBeNull();
  });
});

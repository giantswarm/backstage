import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderInTestApp } from '@backstage/frontend-test-utils';
import { useLocation } from 'react-router-dom';
import { customizeExternalRouteRef, modelsRouteRef } from '../../routes';
import { ModelHostingEntry } from './ModelHostingEntry';

let mockServing: {
  isLoading: boolean;
  installations: string[];
  unreachableInstallations: string[];
};
let mockClusterManager: { available: string[]; isLoading: boolean };
jest.mock('@giantswarm/backstage-plugin-cluster-manager', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-cluster-manager'),
  useClusterManagerAvailability: () => mockClusterManager,
}));
// The entry shows the hint's text, never the hint with its own reads: mounted
// anew each time the reads settle, those would start the reads over, and in
// an environment whose reads fail the page loops (`?fixtures=error`).
jest.mock('../ModelHostingHint', () => ({
  ...jest.requireActual('../ModelHostingHint'),
  ModelHostingHint: () => {
    throw new Error('ModelHostingEntry must not mount ModelHostingHint');
  },
}));
jest.mock('../ServingProvider', () => ({
  hasServingLayer: (serving: { installations: string[] }) =>
    serving.installations.length > 0,
  useServing: () => mockServing,
}));

const DESCRIPTION =
  'Run models on your own cluster nodes, so data stays in your clusters and cost is based on capacity, not tokens.';
const HINT_LINK = 'How to turn it on (opens in a new tab)';

function PathProbe() {
  return <div data-testid="path">{useLocation().pathname}</div>;
}

function renderEntry() {
  return renderInTestApp(
    <>
      <PathProbe />
      <ModelHostingEntry />
    </>,
    {
      initialRouteEntries: ['/customize/models'],
      mountedRoutes: {
        '/customize/models': modelsRouteRef,
        '/customize': customizeExternalRouteRef,
      },
    },
  );
}

describe('ModelHostingEntry', () => {
  beforeEach(() => {
    mockServing = {
      isLoading: false,
      installations: [],
      unreachableInstallations: [],
    };
    mockClusterManager = { available: [], isLoading: false };
  });

  it('opens Model hosting from one link over the row, where a serving layer runs', async () => {
    mockServing.installations = ['golem'];
    await renderEntry();

    expect(screen.getByRole('link', { name: 'Model hosting' })).toHaveAttribute(
      'href',
      '/customize/models/hosting',
    );
    expect(
      screen.getByRole('heading', { level: 2, name: 'Model hosting' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: HINT_LINK })).toBeNull();

    // bui forwards a click anywhere on the row to its link.
    await userEvent.click(screen.getByText(DESCRIPTION));
    expect(screen.getByTestId('path')).toHaveTextContent(
      /^\/customize\/models\/hosting$/,
    );
  });

  it('offers it where cluster-manager runs without a serving layer', async () => {
    mockClusterManager.available = ['golem'];
    await renderEntry();
    expect(
      screen.getByRole('link', { name: 'Model hosting' }),
    ).toBeInTheDocument();
  });

  it('says what turns it on, in the same place, where it is not offered', async () => {
    await renderEntry();
    expect(screen.queryByRole('link', { name: 'Model hosting' })).toBeNull();
    expect(screen.getByRole('link', { name: HINT_LINK })).toBeInTheDocument();
  });

  it('holds the row’s place while that is still read, saying nothing', async () => {
    mockServing.isLoading = true;
    await renderEntry();
    expect(screen.queryByRole('link', { name: 'Model hosting' })).toBeNull();
    expect(screen.queryByRole('link', { name: HINT_LINK })).toBeNull();
    expect(screen.getByTestId('model-hosting-placeholder')).toHaveAttribute(
      'aria-hidden',
    );
  });
});

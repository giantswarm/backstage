import { render, renderHook, screen } from '@testing-library/react';
import type { InstallationInventoryEntry } from '@giantswarm/backstage-plugin-gs-react';
import {
  InstallationScopeNote,
  useUnknownScopePin,
} from './InstallationScopeNote';

let mockScope = 'all';
let mockEntries: InstallationInventoryEntry[] = [];
jest.mock('@giantswarm/backstage-plugin-gs-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-gs-react'),
  ALL_INSTALLATIONS: 'all',
  PLATFORM_COMPONENT_LABELS: {
    kagent: 'kagent',
    muster: 'muster',
    kserve: 'KServe',
    capi: 'Cluster API',
  },
  installationsWithoutComponent: jest.requireActual(
    '@giantswarm/backstage-plugin-gs-react',
  ).installationsWithoutComponent,
  useInstallationScope: () => ({ scope: mockScope, isLoading: false }),
  useInstallationInventory: () => ({ entries: mockEntries }),
}));

function entry(
  installation: string,
  overrides: Partial<InstallationInventoryEntry> = {},
): InstallationInventoryEntry {
  return {
    installation,
    home: false,
    accessState: 'healthy',
    muted: false,
    probe: 'answered',
    components: { kagent: true, muster: false, kserve: false, capi: true },
    ...overrides,
  };
}

describe('InstallationScopeNote', () => {
  beforeEach(() => {
    mockScope = 'all';
    mockEntries = [
      entry('golem'),
      entry('wombat', {
        components: { kagent: false, muster: true, kserve: false, capi: true },
      }),
      entry('slug', { probe: 'pending', accessState: 'connecting' }),
    ];
  });

  it('says nothing under all installations', () => {
    const { container } = render(<InstallationScopeNote component="kagent" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('says nothing for a pinned installation that runs the component, or is still being probed', () => {
    mockScope = 'golem';
    expect(
      render(<InstallationScopeNote component="kagent" />).container,
    ).toBeEmptyDOMElement();

    mockScope = 'slug';
    expect(
      render(<InstallationScopeNote component="kagent" />).container,
    ).toBeEmptyDOMElement();
  });

  it('names the missing component on the pinned installation', () => {
    mockScope = 'wombat';
    render(<InstallationScopeNote component="kagent" />);
    expect(
      screen.getByText('kagent is not installed on wombat.'),
    ).toBeInTheDocument();
  });

  it('says when the portal does not know the pinned installation', () => {
    mockScope = 'nowhere';
    render(<InstallationScopeNote component="kagent" />);
    expect(
      screen.getByText(/knows no environment named “nowhere”/),
    ).toBeInTheDocument();
  });

  it('without a component, names only an installation the portal does not know', () => {
    mockScope = 'wombat';
    expect(render(<InstallationScopeNote />).container).toBeEmptyDOMElement();

    mockScope = 'nowhere';
    render(<InstallationScopeNote />);
    expect(
      screen.getByText(/knows no environment named “nowhere”/),
    ).toBeInTheDocument();
  });

  it('names an unknown pinned installation, and nothing else', () => {
    mockScope = 'nowhere';
    expect(renderHook(() => useUnknownScopePin()).result.current).toBe(
      'nowhere',
    );
    mockScope = 'wombat';
    expect(renderHook(() => useUnknownScopePin()).result.current).toBe(
      undefined,
    );
    mockScope = 'all';
    expect(renderHook(() => useUnknownScopePin()).result.current).toBe(
      undefined,
    );
  });
});

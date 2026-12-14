import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderInTestApp } from '@backstage/frontend-test-utils';

import { PortalSessionEndedError } from '@giantswarm/backstage-plugin-muster-react';
import type {
  Toolchain,
  ToolchainList,
  ToolchainSource,
} from '../../lib/toolchainManager';
import { toolchainsRouteRef } from '../../routes';
import {
  CustomizeToolchainsPanel,
  shortVersionsLabel,
} from './CustomizeToolchainsPanel';

function toolchain(name: string, versions: string[]): Toolchain {
  return {
    name,
    source: 'agent-toolchains',
    repository: 'giantswarm/agent-toolchains',
    version: versions[0],
    image: `gsoci.azurecr.io/giantswarm/agent-toolchains/${name}:${versions[0].slice(1)}`,
    publishedAt: '2026-10-22T16:29:02Z',
    versions,
  };
}

const SOURCE: ToolchainSource = {
  name: 'agent-toolchains',
  repository: 'giantswarm/agent-toolchains',
  url: 'https://github.com/giantswarm/agent-toolchains',
  registry: 'gsoci.azurecr.io/giantswarm/agent-toolchains',
  origin: 'configured',
  phase: 'Approved',
  offered: true,
};

let mockScope: {
  installations: string[];
  sharedIdentity: string[];
  hasToolchains?: boolean | 'unchecked';
  unchecked?: { installation: string; failure: string }[];
  recheck?: () => Promise<void>;
};
type MockRead<T> = { isPending: boolean; error: Error | null; data?: T };
let mockList: MockRead<ToolchainList>;
// Each installation's own list and sources, where a test gives them;
// `mockList` and SOURCE elsewhere.
let mockLists: Record<string, MockRead<ToolchainList>>;
let mockSources: Record<string, ToolchainSource[]>;
// The installations whose sources are still being read.
let mockSourcesPending: string[];
const read = <T,>(value: MockRead<T>) => ({
  ...value,
  dataUpdatedAt: value.data ? 1 : 0,
  refetch: jest.fn(),
});
const TOOLS: Record<string, string[]> = {
  go: ['go', 'gofmt', 'golangci-lint'],
  node: ['node', 'npm'],
  rust: ['cargo', 'rustc'],
};

jest.mock('../../hooks/useToolchainManager', () => ({
  useScopedToolchainInstallations: () => mockScope,
  useToolchainLists: (installations: string[]) =>
    installations.map(installation =>
      read(mockLists[installation] ?? mockList),
    ),
  useToolchainDescription: (
    _installation: string,
    name: string,
    { source }: { source?: string } = {},
  ) => ({
    isPending: false,
    error: null,
    data: {
      toolchain: {
        name,
        tools: (source === 'acme' ? ['acme-go'] : TOOLS[name]).map(tool => ({
          name: tool,
          version: '--version',
        })),
      },
    },
  }),
  useToolchainSourceLists: (installations: string[]) =>
    installations.map(installation =>
      read(
        mockSourcesPending.includes(installation)
          ? { isPending: true, error: null }
          : {
              isPending: false,
              error: null,
              data: { sources: mockSources[installation] ?? [SOURCE] },
            },
      ),
    ),
}));
// Whether a read in the query cache was refused for the portal session.
let mockSessionEnded = false;
jest.mock('../../hooks/usePortalSessionEnded', () => ({
  usePortalSessionEnded: () => mockSessionEnded,
}));
jest.mock('../AddToolchainSourceDialog', () => ({
  AddToolchainSourceButton: () => <button>Add source</button>,
}));
jest.mock('../ToolchainGrantPrompt', () => ({
  ToolchainGrantPrompt: (props: { answer?: { message?: string } }) => (
    <p>{`Grant: ${props.answer?.message}`}</p>
  ),
}));

/** The toolchains' table: the first, the sources' under it. */
const toolchainsTable = () => screen.getAllByRole('grid')[0];

function renderPanel(search = '') {
  return renderInTestApp(<CustomizeToolchainsPanel search={search} />, {
    mountedRoutes: { '/customize/toolchains': toolchainsRouteRef },
  });
}

beforeEach(() => {
  mockSessionEnded = false;
  mockLists = {};
  mockSources = {};
  mockSourcesPending = [];
  mockScope = {
    installations: ['gazelle'],
    sharedIdentity: [],
    hasToolchains: true,
  };
  mockList = {
    isPending: false,
    error: null,
    data: {
      toolchains: [
        toolchain('go', ['v0.2.0', 'v0.1.0']),
        toolchain('node', ['v0.2.0']),
      ],
    },
  };
});

describe('CustomizeToolchainsPanel', () => {
  it('lists the toolchains with their versions and tools, each opening its page', async () => {
    await renderPanel();

    const go = screen.getByRole('row', { name: /^go/ });
    // The newest version and a count; the toolchain's page lists them all.
    expect(within(go).getByText('0.2.0 · 1 older')).toBeInTheDocument();
    expect(
      within(go).getByText('go, gofmt, golangci-lint'),
    ).toBeInTheDocument();
    expect(within(go).getByRole('link', { name: 'go' })).toHaveAttribute(
      'href',
      '/customize/toolchains/gazelle/go',
    );
    const node = screen.getByRole('row', { name: /^node/ });
    expect(within(node).getByText('node, npm')).toBeInTheDocument();
  });

  it('lists one row per toolchain per installation, with its Environment, where there are several', async () => {
    mockScope = {
      installations: ['gazelle', 'otter'],
      sharedIdentity: [],
      hasToolchains: true,
    };
    mockLists = {
      otter: {
        isPending: false,
        error: null,
        data: { toolchains: [toolchain('go', ['v0.3.0'])] },
      },
    };
    await renderPanel();

    const table = toolchainsTable();
    expect(
      within(table).getByRole('columnheader', { name: /Environment/ }),
    ).toBeInTheDocument();
    // No headings per installation: one table.
    expect(
      screen.queryByRole('heading', { name: 'gazelle' }),
    ).not.toBeInTheDocument();
    const goRows = within(table)
      .getAllByRole('row')
      .filter(row => within(row).queryByRole('link', { name: 'go' }));
    expect(goRows).toHaveLength(2);
    // By name, then environment.
    expect(within(goRows[0]).getByText('gazelle')).toBeInTheDocument();
    expect(within(goRows[0]).getByRole('link', { name: 'go' })).toHaveAttribute(
      'href',
      '/customize/toolchains/gazelle/go',
    );
    expect(within(goRows[1]).getByText('otter')).toBeInTheDocument();
    expect(within(goRows[1]).getByText('0.3.0')).toBeInTheDocument();
    expect(within(goRows[1]).getByRole('link', { name: 'go' })).toHaveAttribute(
      'href',
      '/customize/toolchains/otter/go',
    );
  });

  it('has no Environment column with one installation', async () => {
    await renderPanel();

    expect(
      within(toolchainsTable()).queryByRole('columnheader', {
        name: /Environment/,
      }),
    ).not.toBeInTheDocument();
  });

  it('finds a toolchain by its environment', async () => {
    mockScope = {
      installations: ['gazelle', 'otter'],
      sharedIdentity: [],
      hasToolchains: true,
    };
    mockLists = {
      otter: {
        isPending: false,
        error: null,
        data: { toolchains: [toolchain('rust', ['v1.0.0'])] },
      },
    };
    await renderPanel('otter');

    expect(screen.getByRole('row', { name: /^rust/ })).toBeInTheDocument();
    expect(screen.queryByRole('row', { name: /^go/ })).not.toBeInTheDocument();
  });

  it('does not match the environment where the list does not show it', async () => {
    await renderPanel('gazelle');

    expect(screen.queryByRole('row', { name: /^go/ })).not.toBeInTheDocument();
    expect(
      screen.getByText('No toolchains match “gazelle”.'),
    ).toBeInTheDocument();
  });

  it('says an installation is still being read beside the rows of the others, and no "no match" meanwhile', async () => {
    mockScope = {
      installations: ['gazelle', 'otter'],
      sharedIdentity: [],
      hasToolchains: true,
    };
    mockLists = { otter: { isPending: true, error: null } };
    const { unmount } = await renderPanel();

    expect(screen.getByRole('row', { name: /^go/ })).toBeInTheDocument();
    expect(
      await screen.findByText('Reading the toolchains on otter…'),
    ).toBeInTheDocument();

    unmount();
    await renderPanel('nothing-matches');
    expect(
      await screen.findByText('Reading the toolchains on otter…'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/No toolchains match/)).not.toBeInTheDocument();
  });

  it('says neither "none published" nor "no match" while every installation is still being read', async () => {
    mockList = { isPending: true, error: null };
    await renderPanel('nothing-matches');

    expect(
      await screen.findByText('Reading the toolchains…'),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('No toolchains published yet'),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/No toolchains match/)).not.toBeInTheDocument();
  });

  it('says an installation’s sources are still being read beside the sources of the others', async () => {
    mockScope = {
      installations: ['gazelle', 'otter'],
      sharedIdentity: [],
      hasToolchains: true,
    };
    mockSourcesPending = ['otter'];
    await renderPanel();

    const sources = screen.getByRole('region', { name: 'Sources' });
    expect(
      within(sources).getByRole('link', { name: /agent-toolchains/ }),
    ).toBeInTheDocument();
    expect(
      await within(sources).findByText(
        'Reading the toolchain sources on otter…',
      ),
    ).toBeInTheDocument();
  });

  it('reads the sources on as long as the toolchains, which say where a source is broken', async () => {
    mockScope = {
      installations: ['gazelle', 'otter'],
      sharedIdentity: [],
      hasToolchains: true,
    };
    mockLists = { otter: { isPending: true, error: null } };
    await renderPanel();

    expect(
      await within(screen.getByRole('region', { name: 'Sources' })).findByText(
        'Reading the toolchain sources on otter…',
      ),
    ).toBeInTheDocument();
  });

  it('lists a source on several installations once, with where its state differs', async () => {
    mockScope = {
      installations: ['gazelle', 'otter', 'heron'],
      sharedIdentity: [],
      hasToolchains: true,
    };
    mockLists = {
      heron: {
        isPending: false,
        error: null,
        data: {
          toolchains: [],
          unreachable: [
            {
              source: SOURCE.name,
              repository: SOURCE.repository,
              reason: 'the App is not installed there',
            },
          ],
        },
      },
    };
    await renderPanel();

    const sources = within(
      screen.getByRole('region', { name: 'Sources' }),
    ).getByRole('grid');
    const rows = within(sources)
      .getAllByRole('row')
      .filter(row =>
        within(row).queryByRole('link', { name: /agent-toolchains/ }),
      );
    expect(rows).toHaveLength(1);
    const [source] = rows;
    expect(
      within(source).getByText('gazelle, heron, otter'),
    ).toBeInTheDocument();
    expect(
      within(source).getByText('Toolchains can’t be read'),
    ).toBeInTheDocument();
    expect(within(source).getByText('on heron')).toBeInTheDocument();
    expect(
      within(source).getByText('the App is not installed there'),
    ).toBeInTheDocument();
    expect(within(source).getByText('Offered')).toBeInTheDocument();
    expect(
      within(source).getByText('on gazelle and otter'),
    ).toBeInTheDocument();
    // The toolchains above say it once, naming the installation.
    expect(
      screen.getByText(
        'The toolchains of giantswarm/agent-toolchains could not be read on heron',
      ),
    ).toBeInTheDocument();
  });

  it('lists the sources with their state and the Add source action', async () => {
    await renderPanel();

    const source = screen.getByRole('row', {
      name: /^giantswarm\/agent-toolchains/,
    });
    expect(within(source).getByText('Offered')).toBeInTheDocument();
    // The repository is on GitHub: it opens in a new tab, and says so.
    const repository = within(source).getByRole('link', {
      name: 'giantswarm/agent-toolchains (opens in a new tab)',
    });
    expect(repository).toHaveAttribute(
      'href',
      'https://github.com/giantswarm/agent-toolchains',
    );
    expect(repository).toHaveAttribute('target', '_blank');
    expect(repository).toHaveAttribute('rel', 'noopener noreferrer');
    expect(within(source).getByText(SOURCE.registry)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Add source' }),
    ).toBeInTheDocument();
  });

  it('narrows the list by the search', async () => {
    await renderPanel('nod');

    expect(screen.queryByRole('row', { name: /^go/ })).not.toBeInTheDocument();
    expect(screen.getByRole('row', { name: /^node/ })).toBeInTheDocument();
  });

  it("asks for the App's grant instead of the list while it is missing", async () => {
    mockList = {
      isPending: false,
      error: null,
      data: {
        toolchains: [],
        status: 'grant_required',
        apps: ['toolchain-manager'],
        message: 'grant the App in muster',
      },
    };
    await renderPanel();

    expect(
      screen.getByText('Grant: grant the App in muster'),
    ).toBeInTheDocument();
  });

  it('says a source it could not read, beside the rest', async () => {
    mockList.data!.unreachable = [
      {
        source: 'acme',
        repository: 'acme/toolchains',
        reason: 'the App is not installed there',
      },
    ];
    await renderPanel();

    expect(
      screen.getByText('The toolchains of acme/toolchains could not be read'),
    ).toBeInTheDocument();
    expect(screen.getByRole('row', { name: /^go/ })).toBeInTheDocument();
  });

  it('says toolchains are off where no installation runs the toolchain-manager', async () => {
    mockScope = { installations: [], sharedIdentity: [], hasToolchains: false };
    await renderPanel();

    expect(
      screen.getByText('Toolchains are not available here'),
    ).toBeInTheDocument();
  });

  it('says the portal session ended, with Sign in again, when only the portal session kept the installations from saying', async () => {
    mockScope = {
      installations: [],
      sharedIdentity: [],
      hasToolchains: 'unchecked',
      unchecked: [{ installation: 'gazelle', failure: 'signedOut' }],
      recheck: jest.fn(() => Promise.resolve()),
    };
    await renderPanel();

    expect(screen.getByText('Your portal session ended')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Sign in again' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Retry' }),
    ).not.toBeInTheDocument();
  });

  it('says the portal session ended once, with Sign in again, in place of the reads the portal refused', async () => {
    mockScope = {
      installations: ['gazelle', 'graveler'],
      sharedIdentity: [],
      hasToolchains: true,
    };
    mockList = {
      isPending: false,
      error: new PortalSessionEndedError(),
    };
    mockSessionEnded = true;
    await renderPanel();

    expect(screen.getAllByText('Your portal session ended')).toHaveLength(1);
    expect(
      screen.getAllByRole('button', { name: 'Sign in again' }),
    ).toHaveLength(1);
    expect(screen.queryByText(/could not be read/)).not.toBeInTheDocument();
  });

  it('says the portal session ended, not a dash in each row, when the portal refuses the tools reads', async () => {
    // The list was read before; the rows' tools reads are what failed.
    mockSessionEnded = true;
    await renderPanel();

    expect(screen.getByText('Your portal session ended')).toBeInTheDocument();
    expect(screen.queryByRole('row', { name: /^go/ })).not.toBeInTheDocument();
  });

  it('says the portal session ended, with Sign in again, over installations that could not say for other reasons too', async () => {
    mockScope = {
      installations: [],
      sharedIdentity: [],
      hasToolchains: 'unchecked',
      unchecked: [
        { installation: 'gazelle', failure: 'signedOut' },
        { installation: 'graveler', failure: 'notAnswering' },
      ],
      recheck: jest.fn(() => Promise.resolve()),
    };
    mockSessionEnded = true;
    await renderPanel();

    expect(screen.getAllByText('Your portal session ended')).toHaveLength(1);
    expect(
      screen.getByRole('button', { name: 'Sign in again' }),
    ).toBeInTheDocument();
  });

  it('says why no installation could say whether it runs the toolchain-manager, and asks again', async () => {
    const recheck = jest.fn(() => Promise.resolve());
    mockScope = {
      installations: [],
      sharedIdentity: [],
      hasToolchains: 'unchecked',
      unchecked: [
        { installation: 'gazelle', failure: 'tokenRejected' },
        { installation: 'otter', failure: 'signedOut' },
        { installation: 'heron', failure: 'notAnswering' },
        { installation: 'ibis', failure: 'notAnswering' },
      ],
      recheck,
    };
    await renderPanel();

    expect(
      screen.getByText('Toolchains could not be checked'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Muster on gazelle refused your sign-in. Your portal session has ended, so Muster on otter could not be asked. Sign in again. Muster on heron and ibis did not answer.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('Reading the toolchains…'),
    ).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(recheck).toHaveBeenCalledTimes(1);
  });

  it('says why toolchains are withheld where muster has no per-user sign-in', async () => {
    mockScope = {
      installations: [],
      sharedIdentity: ['gazelle'],
      hasToolchains: false,
    };
    await renderPanel();

    expect(
      screen.getByText('Toolchains cannot be used on gazelle from this portal'),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('Toolchains are not available here'),
    ).not.toBeInTheDocument();
  });

  it('opens and describes the row’s own source where two sources publish one name', async () => {
    mockList.data!.toolchains.push({
      ...toolchain('go', ['v1.0.0']),
      source: 'acme',
      repository: 'acme/toolchains',
    });
    await renderPanel();

    // By name, then repository: acme's first.
    const [theirs, ours] = screen
      .getAllByRole('row')
      .filter(row => within(row).queryByRole('link', { name: 'go' }));
    expect(within(ours).getByRole('link', { name: 'go' })).toHaveAttribute(
      'href',
      '/customize/toolchains/gazelle/go?source=agent-toolchains',
    );
    expect(within(theirs).getByRole('link', { name: 'go' })).toHaveAttribute(
      'href',
      '/customize/toolchains/gazelle/go?source=acme',
    );
    expect(within(theirs).getByText('acme-go')).toBeInTheDocument();
  });
});

describe('shortVersionsLabel', () => {
  const goWith = (version: string, versions?: string[]) =>
    ({ name: 'go', version, versions }) as unknown as Parameters<
      typeof shortVersionsLabel
    >[0];

  it('names the newest version and counts the older ones', () => {
    expect(shortVersionsLabel(goWith('v0.6.1', ['v0.6.1', 'v0.5.0']))).toBe(
      '0.6.1 · 1 older',
    );
  });

  it('names one version alone', () => {
    expect(shortVersionsLabel(goWith('v0.6.1', ['v0.6.1']))).toBe('0.6.1');
  });

  it('falls back to the toolchain’s newest version without a list', () => {
    expect(shortVersionsLabel(goWith('v0.6.1', []))).toBe('0.6.1');
    expect(shortVersionsLabel(goWith('v0.6.1'))).toBe('0.6.1');
  });
});

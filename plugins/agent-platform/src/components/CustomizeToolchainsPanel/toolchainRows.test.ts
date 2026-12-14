import type { Toolchain, ToolchainSource } from '../../lib/toolchainManager';
import {
  CONFIGURED_SOURCE,
  searchToolchainRows,
  sortToolchainRows,
  sourceRows,
  toolchainRows,
} from './toolchainRows';

function source(overrides: Partial<ToolchainSource> = {}): ToolchainSource {
  return {
    name: 'team-toolchains',
    repository: 'example/team-toolchains',
    url: 'https://github.com/example/team-toolchains',
    registry: 'registry.example.com/team',
    origin: 'configured',
    phase: 'Approved',
    offered: true,
    ...overrides,
  };
}

function toolchain(name: string, repository = 'example/a'): Toolchain {
  return {
    name,
    source: repository.split('/')[1],
    repository,
    version: 'v1.0.0',
    image: `registry.example.com/${name}:1.0.0`,
    versions: ['v1.0.0'],
  };
}

describe('toolchainRows', () => {
  it('makes one row per toolchain per installation, each with its own id', () => {
    const rows = toolchainRows([
      { installation: 'meadow', toolchains: [toolchain('go')] },
      { installation: 'fennel', toolchains: [toolchain('go')] },
    ]);

    expect(rows.map(row => [row.installation, row.name])).toEqual([
      ['meadow', 'go'],
      ['fennel', 'go'],
    ]);
    expect(new Set(rows.map(row => row.id)).size).toBe(2);
  });

  it('sorts by name, then repository and environment; by environment on request', () => {
    const rows = toolchainRows([
      {
        installation: 'meadow',
        toolchains: [toolchain('node'), toolchain('go')],
      },
      { installation: 'fennel', toolchains: [toolchain('go')] },
    ]);
    const order = (sorted: typeof rows) =>
      sorted.map(row => `${row.name}@${row.installation}`);

    expect(order(sortToolchainRows(rows, undefined))).toEqual([
      'go@fennel',
      'go@meadow',
      'node@meadow',
    ]);
    expect(
      order(
        sortToolchainRows(rows, {
          column: 'installation',
          direction: 'descending',
        }),
      ),
    ).toEqual(['go@meadow', 'node@meadow', 'go@fennel']);
  });

  it('finds rows by their environment', () => {
    const rows = toolchainRows([
      { installation: 'meadow', toolchains: [toolchain('go')] },
      { installation: 'fennel', toolchains: [toolchain('node')] },
    ]);

    expect(
      searchToolchainRows(rows, 'fennel', true).map(row => row.name),
    ).toEqual(['node']);
  });

  it('matches the environment only where the list shows it', () => {
    const rows = toolchainRows([
      { installation: 'meadow', toolchains: [toolchain('go')] },
    ]);

    expect(searchToolchainRows(rows, 'meadow', false)).toEqual([]);
    expect(searchToolchainRows(rows, 'go', false).map(row => row.name)).toEqual(
      ['go'],
    );
  });
});

describe('sourceRows', () => {
  it('lists a source on two installations once, with both', () => {
    const rows = sourceRows([
      { installation: 'meadow', sources: [source()] },
      // GitHub names ignore case.
      {
        installation: 'fennel',
        sources: [source({ repository: 'Example/Team-Toolchains' })],
      },
    ]);

    expect(rows).toHaveLength(1);
    expect(rows[0].repository).toBe('example/team-toolchains');
    expect(rows[0].installations).toEqual(['fennel', 'meadow']);
    expect(rows[0].states).toEqual([
      expect.objectContaining({
        state: 'offered',
        label: 'Offered',
        installations: ['fennel', 'meadow'],
      }),
    ]);
    expect(rows[0].addedBy).toEqual([CONFIGURED_SOURCE]);
  });

  it('keeps each state with where it holds, the broken one first', () => {
    const rows = sourceRows([
      { installation: 'meadow', sources: [source()] },
      {
        installation: 'fennel',
        sources: [source()],
        unreachable: [
          {
            source: 'team-toolchains',
            repository: 'example/team-toolchains',
            reason: 'the App is not installed there',
          },
        ],
      },
      {
        installation: 'tarragon',
        sources: [
          source({
            offered: false,
            phase: 'Pending',
            addedBy: 'someone@example.com',
            slackChannel: '#team',
          }),
        ],
      },
    ]);

    expect(rows).toHaveLength(1);
    expect(
      rows[0].states.map(group => [group.state, group.installations]),
    ).toEqual([
      ['unreadable', ['fennel']],
      ['pending', ['tarragon']],
      ['offered', ['meadow']],
    ]);
    expect(rows[0].states[0].reasons).toEqual([
      'the App is not installed there',
    ]);
    expect(rows[0].addedBy).toEqual([CONFIGURED_SOURCE, 'someone@example.com']);
    expect(rows[0].slackChannels).toEqual(['#team']);
  });

  it('keeps different repositories apart, sorted', () => {
    const rows = sourceRows([
      {
        installation: 'meadow',
        sources: [
          source({ repository: 'example/zeta' }),
          source({ repository: 'example/alpha' }),
        ],
      },
    ]);

    expect(rows.map(row => row.repository)).toEqual([
      'example/alpha',
      'example/zeta',
    ]);
  });
});

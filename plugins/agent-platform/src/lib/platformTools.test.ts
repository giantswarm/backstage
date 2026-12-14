import {
  chartComposesPlatformTools,
  platformToolsSelection,
  platformToolsStatus,
} from './platformTools';
import type { AgentToolEntry } from './agentManager';
import type { DeclaredToolset } from './toolset';

const declared = (selectors: string[]): DeclaredToolset => ({
  state: 'declared',
  selectors,
  carrier: 'agent',
});
const platform = [
  { name: 'agent-manager', toolNamePrefix: 'x_agent-manager' },
  { name: 'workspace-manager', toolNamePrefix: 'x_workspace-manager' },
];

describe('platformToolsStatus', () => {
  const others = [{ name: 'github', toolNamePrefix: 'x_github' }];
  const status = (
    selectors: string[],
    entries?: AgentToolEntry[],
    defaultApproval?: string,
    servers: {
      name: string;
      toolNamePrefix: string;
      family?: string;
    }[] = platform,
  ) =>
    platformToolsStatus(
      declared(selectors),
      entries,
      servers,
      defaultApproval,
      others,
    );

  it('is on where the preset is selected without a Block', () => {
    expect(status(['preset:agent-platform'])).toBe('on');
    expect(
      status(['preset:agent-platform'], [{ 'preset:agent-platform': 'Ask' }]),
    ).toBe('on');
    expect(
      status(
        ['preset:agent-platform'],
        [{ 'preset:agent-platform': 'Ask' }],
        'Block',
      ),
    ).toBe('on');
  });

  it('is on beside a Block that names no platform server or tool', () => {
    expect(
      status(
        ['preset:agent-platform', 'server:github', 'tool:x_github_merge'],
        [
          'preset:agent-platform',
          { 'server:github': 'Block' },
          { 'tool:x_github_merge': 'Block' },
        ],
      ),
    ).toBe('on');
    expect(
      status(
        ['preset:full', 'server:github'],
        ['preset:full', { 'server:github': 'Block' }],
      ),
    ).toBe('on');
  });

  it('says full only for every tool with no Block anywhere', () => {
    expect(status(['preset:full'])).toBe('full');
    expect(
      platformToolsStatus(
        { state: 'implicit-full', carrier: 'agent' } as DeclaredToolset,
        undefined,
        platform,
      ),
    ).toBe('full');
    expect(
      status(
        ['preset:full', 'preset:agent-platform'],
        ['preset:full', { 'preset:agent-platform': 'Ask' }],
        'Block',
      ),
    ).toBe('on');
  });

  it('is off where the preset is Blocked and nothing could reopen a platform tool', () => {
    expect(
      status(['preset:agent-platform'], [{ 'preset:agent-platform': 'Block' }]),
    ).toBe('off');
    expect(
      status(['preset:agent-platform'], ['preset:agent-platform'], 'Block'),
    ).toBe('off');
    expect(status(['preset:full'], [{ 'preset:full': 'Block' }])).toBe('off');
    expect(
      status(
        ['preset:agent-platform', 'server:agent-manager'],
        [{ 'preset:agent-platform': 'Block' }, 'server:agent-manager'],
      ),
    ).toBe('off');
    // Equal rank: the covering preset's own Block wins over another's Ask.
    expect(
      status(
        ['preset:agent-platform', 'preset:read-only'],
        [{ 'preset:agent-platform': 'Block' }, { 'preset:read-only': 'Ask' }],
      ),
    ).toBe('off');
  });

  it('is off where nothing could select a platform tool', () => {
    expect(status([])).toBe('off');
    expect(status(['server:github'])).toBe('off');
    expect(status(['preset:read-only'], undefined, 'Block')).toBe('off');
    expect(
      platformToolsStatus(
        { state: 'implicit-full', carrier: 'agent' } as DeclaredToolset,
        undefined,
        platform,
        'Block',
      ),
    ).toBe('off');
  });

  it('says no gateway tools without a gateway, unknown while unread', () => {
    expect(
      platformToolsStatus(
        { state: 'no-gateway' } as DeclaredToolset,
        undefined,
        platform,
      ),
    ).toBe('no-gateway');
    expect(
      platformToolsStatus(
        { state: 'unresolved' } as DeclaredToolset,
        undefined,
        platform,
      ),
    ).toBe('unknown');
  });

  it('says nothing where a setting may reach a platform tool against the preset', () => {
    const cases: [string[], AgentToolEntry[], string?][] = [
      // A Block under an open preset.
      [
        ['preset:agent-platform', 'tool:x_agent-manager_get_agent'],
        [
          'preset:agent-platform',
          { 'tool:x_agent-manager_get_agent': 'Block' },
        ],
      ],
      [
        ['preset:agent-platform', 'server:agent-manager'],
        ['preset:agent-platform', { 'server:agent-manager': 'Block' }],
      ],
      [
        ['preset:agent-platform', 'preset:read-only'],
        ['preset:agent-platform', { 'preset:read-only': 'Block' }],
      ],
      // A tool the catalogue may no longer have.
      [
        ['preset:agent-platform', 'tool:x_agent-manager_removed_tool'],
        [
          'preset:agent-platform',
          { 'tool:x_agent-manager_removed_tool': 'Block' },
        ],
      ],
      // A more specific setting over the preset's Block.
      [
        ['preset:agent-platform', 'server:agent-manager'],
        [
          { 'preset:agent-platform': 'Block' },
          { 'server:agent-manager': 'Ask' },
        ],
      ],
      [
        [
          'preset:agent-platform',
          'server:agent-manager',
          'server:workspace-manager',
        ],
        [
          { 'preset:agent-platform': 'Block' },
          { 'server:agent-manager': 'Ask' },
          { 'server:workspace-manager': 'Ask' },
        ],
      ],
      // Another preset's setting over the default's Block.
      [
        ['preset:agent-platform', 'preset:read-only'],
        ['preset:agent-platform', { 'preset:read-only': 'Ask' }],
        'Block',
      ],
    ];
    for (const [selectors, entries, defaultApproval] of cases) {
      expect(status(selectors, entries, defaultApproval)).toBe('unknown');
    }
  });

  it('says nothing where another preset or a platform selector may select one', () => {
    expect(status(['preset:read-only'])).toBe('unknown');
    expect(status(['server:agent-manager'])).toBe('unknown');
    expect(status(['tool:x_agent-manager_get_agent'])).toBe('unknown');
    expect(
      status(
        ['server:agent-manager', 'tool:x_agent-manager_get_agent'],
        [{ 'server:agent-manager': 'Ask' }],
        'Block',
      ),
    ).toBe('unknown');
  });

  it('counts a tool of no known other server as reaching the platform', () => {
    // A family member's own toolPrefix (x_am) is not in the catalogue's view.
    const family = [
      {
        name: 'agent-manager',
        toolNamePrefix: 'x_managers',
        family: 'managers',
      },
      { name: 'workspace-manager', toolNamePrefix: 'x_workspace-manager' },
    ];
    const cases: [string[], AgentToolEntry[], string?][] = [
      [
        ['preset:agent-platform', 'tool:x_am_get_agent'],
        ['preset:agent-platform', { 'tool:x_am_get_agent': 'Block' }],
      ],
      [
        ['preset:agent-platform', 'tool:x_am_get_agent'],
        [
          { 'preset:agent-platform': 'Block' },
          { 'tool:x_am_get_agent': 'Ask' },
        ],
      ],
      [
        ['server:agent-manager', 'tool:x_am_get_agent'],
        ['server:agent-manager', { 'tool:x_am_get_agent': 'Ask' }],
        'Block',
      ],
      [['tool:x_am_get_agent'], ['tool:x_am_get_agent']],
    ];
    for (const [selectors, entries, defaultApproval] of cases) {
      expect(status(selectors, entries, defaultApproval, family)).toBe(
        'unknown',
      );
    }
  });

  it("counts a family's name and a member's tool alias as reaching the platform", () => {
    const family = [
      {
        name: 'agent-manager',
        toolNamePrefix: 'x_managers',
        family: 'managers',
      },
      { name: 'workspace-manager', toolNamePrefix: 'x_workspace-manager' },
    ];
    expect(
      status(
        ['preset:agent-platform', 'tool:x_agent-manager_get_agent'],
        [
          'preset:agent-platform',
          { 'tool:x_agent-manager_get_agent': 'Block' },
        ],
        undefined,
        family,
      ),
    ).toBe('unknown');
    expect(
      status(
        ['preset:agent-platform', 'tool:x_agent-manager_get_agent'],
        [
          { 'preset:agent-platform': 'Block' },
          { 'tool:x_agent-manager_get_agent': 'Ask' },
        ],
        undefined,
        family,
      ),
    ).toBe('unknown');
    expect(
      status(
        ['preset:agent-platform', 'server:managers'],
        ['preset:agent-platform', { 'server:managers': 'Block' }],
        undefined,
        family,
      ),
    ).toBe('unknown');
    expect(status(['server:managers'], undefined, undefined, family)).toBe(
      'unknown',
    );
  });
});

describe('platformToolsSelection', () => {
  const draft = { settings: { 'preset:agent-platform': 'Block' as const } };

  it('keeps an opt-out where an edit removes the preset on a 4.x agent', () => {
    expect(
      platformToolsSelection(['server:github'], draft, {
        composes: true,
        seeded: true,
      }),
    ).toEqual({
      saved: ['server:github', 'preset:agent-platform'],
      reported: ['server:github', 'preset:agent-platform'],
      draft: { settings: { 'preset:agent-platform': 'Block' } },
    });
  });

  it('writes a Block where an edit removes a plain preset', () => {
    const got = platformToolsSelection(
      ['server:github'],
      { settings: {} },
      { composes: true, seeded: true },
    );
    expect(got.saved).toEqual(['server:github', 'preset:agent-platform']);
    expect(got.draft.settings).toEqual({ 'preset:agent-platform': 'Block' });
  });

  it('reports a new custom list as the 4.x chart renders it, and saves it as chosen', () => {
    expect(
      platformToolsSelection(
        ['server:github'],
        { settings: {} },
        { composes: true, seeded: false },
      ),
    ).toEqual({
      saved: ['server:github'],
      reported: ['server:github', 'preset:agent-platform'],
      draft: { settings: {} },
    });
  });

  it('leaves 3.x, chat-only and lists naming the preset alone', () => {
    for (const [selection, wizard] of [
      [['server:github'], { composes: false, seeded: true }],
      [['preset:none'], { composes: true, seeded: true }],
      [['preset:agent-platform'], { composes: true, seeded: true }],
    ] as const) {
      const got = platformToolsSelection(selection, { settings: {} }, wizard);
      expect(got.saved).toEqual(selection);
      expect(got.reported).toEqual(selection);
    }
  });
});

describe('chartComposesPlatformTools', () => {
  it('is true from agent chart 4.0', () => {
    expect(chartComposesPlatformTools('4.0.0')).toBe(true);
    expect(chartComposesPlatformTools('v4.1.0-rc.1')).toBe(true);
    expect(chartComposesPlatformTools('3.9.0')).toBe(false);
    expect(chartComposesPlatformTools(undefined)).toBe(false);
  });
});

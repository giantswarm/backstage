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
  it('is on where the preset is composed in without a Block', () => {
    expect(
      platformToolsStatus(
        declared(['server:github', 'preset:agent-platform']),
        ['server:github'],
        platform,
      ).status,
    ).toBe('on');
  });

  it('is on with an Ask on the preset', () => {
    expect(
      platformToolsStatus(
        declared(['preset:agent-platform']),
        [{ 'preset:agent-platform': 'Ask' }],
        platform,
      ).status,
    ).toBe('on');
  });

  it('is off where the preset is Blocked and nothing more specific selects one', () => {
    expect(
      platformToolsStatus(
        declared(['server:github', 'preset:agent-platform']),
        ['server:github', { 'preset:agent-platform': 'Block' }],
        platform,
      ),
    ).toEqual({ status: 'off', exceptions: [], blocked: [] });
  });

  it('is partial where a more specific platform entry wins over the Block', () => {
    expect(
      platformToolsStatus(
        declared(['preset:agent-platform', 'server:agent-manager']),
        [
          { 'preset:agent-platform': 'Block' },
          { 'server:agent-manager': 'Ask' },
        ],
        platform,
      ),
    ).toEqual({
      status: 'partial',
      exceptions: ['server:agent-manager'],
      blocked: [],
    });
  });

  it('is partial without the preset where a platform server is selected', () => {
    expect(
      platformToolsStatus(
        declared(['tool:x_agent-manager_create_agent']),
        undefined,
        platform,
      ).status,
    ).toBe('partial');
  });

  it('is off for an older chart that composes nothing', () => {
    expect(
      platformToolsStatus(declared(['server:github']), undefined, platform)
        .status,
    ).toBe('off');
  });

  it('says full for preset:full and implicit full access', () => {
    expect(
      platformToolsStatus(declared(['preset:full']), undefined, platform)
        .status,
    ).toBe('full');
    expect(
      platformToolsStatus(
        { state: 'implicit-full', carrier: 'agent' } as DeclaredToolset,
        undefined,
        platform,
      ).status,
    ).toBe('full');
  });

  it('says chat-only without a gateway, unknown while unread', () => {
    expect(
      platformToolsStatus(
        { state: 'no-gateway' } as DeclaredToolset,
        undefined,
        platform,
      ).status,
    ).toBe('chat-only');
    expect(
      platformToolsStatus(
        { state: 'unresolved' } as DeclaredToolset,
        undefined,
        platform,
      ).status,
    ).toBe('unknown');
  });

  it('is off where the default Blocks and the preset has no setting of its own', () => {
    expect(
      platformToolsStatus(
        declared(['preset:agent-platform']),
        ['preset:agent-platform'],
        platform,
        'Block',
      ),
    ).toEqual({ status: 'off', exceptions: [], blocked: [] });
  });

  it('is on where the preset Asks over a default Block', () => {
    expect(
      platformToolsStatus(
        declared(['preset:agent-platform']),
        [{ 'preset:agent-platform': 'Ask' }],
        platform,
        'Block',
      ).status,
    ).toBe('on');
  });

  it('is off where preset:full Blocks the platform tools', () => {
    expect(
      platformToolsStatus(
        declared(['preset:full', 'preset:agent-platform']),
        [{ 'preset:full': 'Block' }],
        platform,
      ),
    ).toEqual({ status: 'off', exceptions: [], blocked: [] });
  });

  it('is off where a platform selector without a setting sits beside the Block', () => {
    expect(
      platformToolsStatus(
        declared(['preset:agent-platform', 'server:agent-manager']),
        [{ 'preset:agent-platform': 'Block' }, 'server:agent-manager'],
        platform,
      ),
    ).toEqual({ status: 'off', exceptions: [], blocked: [] });
  });

  it('is off for implicit full access with a default Block', () => {
    expect(
      platformToolsStatus(
        { state: 'implicit-full' } as DeclaredToolset,
        undefined,
        platform,
        'Block',
      ).status,
    ).toBe('off');
  });
  it("is off where a tool sits under its server's Block", () => {
    expect(
      platformToolsStatus(
        declared(['server:agent-manager', 'tool:x_agent-manager_create_agent']),
        [
          { 'server:agent-manager': 'Block' },
          'tool:x_agent-manager_create_agent',
        ],
        platform,
      ),
    ).toEqual({ status: 'off', exceptions: [], blocked: [] });
  });

  it("is partial where a tool's own setting wins over its server's Block", () => {
    expect(
      platformToolsStatus(
        declared(['server:agent-manager', 'tool:x_agent-manager_create_agent']),
        [
          { 'server:agent-manager': 'Block' },
          { 'tool:x_agent-manager_create_agent': 'Ask' },
        ],
        platform,
      ),
    ).toEqual({
      status: 'partial',
      exceptions: ['tool:x_agent-manager_create_agent'],
      blocked: [],
    });
  });

  it('is partial where the preset is on and a server Blocks', () => {
    expect(
      platformToolsStatus(
        declared(['preset:agent-platform', 'server:agent-manager']),
        [{ 'server:agent-manager': 'Block' }],
        platform,
      ),
    ).toEqual({
      status: 'partial',
      exceptions: [],
      blocked: ['server:agent-manager'],
    });
  });

  it('is off where the preset is on and every platform server Blocks', () => {
    expect(
      platformToolsStatus(
        declared([
          'preset:agent-platform',
          'server:agent-manager',
          'server:workspace-manager',
        ]),
        [
          { 'server:agent-manager': 'Block' },
          { 'server:workspace-manager': 'Block' },
        ],
        platform,
      ).status,
    ).toBe('off');
  });
  it('names a platform tool a Block keeps out where the preset is on', () => {
    for (const preset of ['preset:agent-platform', 'preset:full']) {
      expect(
        platformToolsStatus(
          declared([preset, 'tool:x_agent-manager_create_agent']),
          [preset, { 'tool:x_agent-manager_create_agent': 'Block' }],
          platform,
        ),
      ).toEqual({
        status: 'partial',
        exceptions: [],
        blocked: ['tool:x_agent-manager_create_agent'],
      });
    }
  });

  it('says nothing where another preset may select the platform tools', () => {
    expect(
      platformToolsStatus(declared(['preset:read-only']), undefined, platform)
        .status,
    ).toBe('unknown');
    expect(
      platformToolsStatus(
        declared(['preset:agent-platform', 'preset:read-only']),
        [{ 'preset:read-only': 'Block' }],
        platform,
      ).status,
    ).toBe('unknown');
  });

  it("says nothing where another preset's Block may close a plain selector", () => {
    for (const selector of [
      'tool:x_agent-manager_get_agent',
      'server:agent-manager',
    ]) {
      expect(
        platformToolsStatus(
          declared(['preset:read-only', selector]),
          [{ 'preset:read-only': 'Block' }, selector],
          platform,
        ).status,
      ).toBe('unknown');
    }
  });

  it("keeps an exception its own setting holds against another preset's Block", () => {
    expect(
      platformToolsStatus(
        declared(['preset:read-only', 'tool:x_agent-manager_get_agent']),
        [
          { 'preset:read-only': 'Block' },
          { 'tool:x_agent-manager_get_agent': 'Ask' },
        ],
        platform,
      ),
    ).toEqual({
      status: 'partial',
      exceptions: ['tool:x_agent-manager_get_agent'],
      blocked: [],
    });
  });

  it('says nothing where tool Blocks may close every tool of an open server', () => {
    const blocks: AgentToolEntry[] = [
      { 'tool:x_agent-manager_get_agent': 'Block' },
      { 'tool:x_workspace-manager_list_workspaces': 'Block' },
    ];
    expect(
      platformToolsStatus(
        declared([
          'preset:agent-platform',
          'tool:x_agent-manager_get_agent',
          'tool:x_workspace-manager_list_workspaces',
        ]),
        ['preset:agent-platform', ...blocks],
        platform,
      ).status,
    ).toBe('unknown');
    expect(
      platformToolsStatus(
        declared(['server:agent-manager', 'tool:x_agent-manager_get_agent']),
        [{ 'server:agent-manager': 'Ask' }, blocks[0]],
        platform,
      ).status,
    ).toBe('unknown');
  });

  it('names a server a tool Block leaves open beside a tool known to stay', () => {
    expect(
      platformToolsStatus(
        declared([
          'server:agent-manager',
          'tool:x_agent-manager_get_agent',
          'tool:x_agent-manager_list_agents',
        ]),
        [
          { 'server:agent-manager': 'Ask' },
          { 'tool:x_agent-manager_get_agent': 'Block' },
          { 'tool:x_agent-manager_list_agents': 'Ask' },
        ],
        platform,
      ).status,
    ).toBe('partial');
  });

  it('says nothing where tool settings may reopen a Blocked server', () => {
    expect(
      platformToolsStatus(
        declared([
          'preset:agent-platform',
          'server:agent-manager',
          'tool:x_agent-manager_get_agent',
        ]),
        [
          'preset:agent-platform',
          { 'server:agent-manager': 'Block' },
          { 'tool:x_agent-manager_get_agent': 'Ask' },
        ],
        platform,
      ).status,
    ).toBe('unknown');
  });

  it('names a server wholly kept beside a tool known to be out', () => {
    expect(
      platformToolsStatus(
        declared([
          'server:agent-manager',
          'server:workspace-manager',
          'tool:x_agent-manager_get_agent',
        ]),
        [
          { 'server:agent-manager': 'Ask' },
          { 'server:workspace-manager': 'Ask' },
          { 'tool:x_agent-manager_get_agent': 'Block' },
        ],
        platform,
      ),
    ).toEqual({
      status: 'partial',
      exceptions: ['server:workspace-manager'],
      blocked: [],
    });
  });

  it('says nothing where a server named as still selected may have every tool Blocked', () => {
    expect(
      platformToolsStatus(
        declared([
          'preset:agent-platform',
          'server:agent-manager',
          'server:workspace-manager',
          'tool:x_agent-manager_get_agent',
        ]),
        [
          { 'preset:agent-platform': 'Block' },
          { 'server:agent-manager': 'Ask' },
          { 'tool:x_agent-manager_get_agent': 'Block' },
        ],
        platform,
      ).status,
    ).toBe('unknown');
  });

  it('is on where every platform server is selected over the Block', () => {
    for (const selectors of [
      [
        'preset:agent-platform',
        'server:agent-manager',
        'server:workspace-manager',
      ],
      ['server:agent-manager', 'server:workspace-manager'],
    ]) {
      expect(
        platformToolsStatus(
          declared(selectors),
          [
            { 'preset:agent-platform': 'Block' },
            { 'server:agent-manager': 'Ask' },
            { 'server:workspace-manager': 'Ask' },
          ],
          platform,
        ).status,
      ).toBe('on');
    }
  });

  it('says on, not full, where a Block sits outside the platform', () => {
    expect(
      platformToolsStatus(
        declared(['preset:full', 'server:github']),
        ['preset:full', { 'server:github': 'Block' }],
        platform,
      ).status,
    ).toBe('on');
    expect(
      platformToolsStatus(
        declared(['preset:full', 'preset:agent-platform']),
        ['preset:full', { 'preset:agent-platform': 'Ask' }],
        platform,
        'Block',
      ).status,
    ).toBe('on');
  });

  it("counts a family's server: entry at the server's rank", () => {
    const family = [
      {
        name: 'agent-manager',
        toolNamePrefix: 'x_managers',
        family: 'managers',
      },
      { name: 'workspace-manager', toolNamePrefix: 'x_workspace-manager' },
    ];
    expect(
      platformToolsStatus(
        declared(['server:managers']),
        ['server:managers'],
        family,
      ).status,
    ).toBe('partial');
    expect(
      platformToolsStatus(
        declared(['preset:agent-platform', 'server:managers']),
        ['preset:agent-platform', { 'server:managers': 'Block' }],
        family,
      ),
    ).toEqual({
      status: 'partial',
      exceptions: [],
      blocked: ['server:agent-manager'],
    });
    expect(
      platformToolsStatus(
        declared(['server:managers', 'tool:x_managers_get_agent']),
        [{ 'server:managers': 'Block' }, 'tool:x_managers_get_agent'],
        family,
      ).status,
    ).toBe('off');
  });

  it('says nothing where servers share a tool prefix', () => {
    const shared = [
      { name: 'model-manager-a', toolNamePrefix: 'x_models', family: 'models' },
      { name: 'model-manager-b', toolNamePrefix: 'x_models', family: 'models' },
    ];
    for (const order of [shared, [...shared].reverse()]) {
      expect(
        platformToolsStatus(
          declared([
            'preset:agent-platform',
            'server:model-manager-b',
            'tool:x_models_get_model',
          ]),
          [
            'preset:agent-platform',
            { 'server:model-manager-b': 'Block' },
            { 'tool:x_models_get_model': 'Ask' },
          ],
          order,
        ).status,
      ).toBe('unknown');
    }
  });

  it('is off where the default Blocks another preset', () => {
    expect(
      platformToolsStatus(
        declared(['preset:read-only']),
        undefined,
        platform,
        'Block',
      ).status,
    ).toBe('off');
  });

  it("is off where the preset's Block wins over another preset's Ask", () => {
    expect(
      platformToolsStatus(
        declared(['preset:agent-platform', 'preset:read-only']),
        [{ 'preset:agent-platform': 'Block' }, { 'preset:read-only': 'Ask' }],
        platform,
      ).status,
    ).toBe('off');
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

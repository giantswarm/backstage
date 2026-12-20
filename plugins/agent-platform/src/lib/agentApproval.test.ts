import type { ToolSummary } from '@giantswarm/backstage-plugin-muster-react';

import {
  agentToolListOf,
  agentToolsArgumentOf,
  approvalEnforcementOf,
  approvalNotEnforced,
  approvalStateKey,
  reportSummary,
  allowBlocker,
  allowBlockerOfMany,
  approvalDraftOf,
  approvalSummary,
  approvalCounts,
  composeToolList,
  createApprovalSplit,
  editApprovalPlan,
  shownSetting,
} from './agentApproval';
import { noApprovalChartRefusal } from './agentManager';

const merge: ToolSummary = {
  name: 'x_github_merge',
  server: 'github',
  kind: 'tool',
  approval: {
    setting: 'ask',
    source: 'tool',
    entry: 'tool:x_github_merge',
    admin: { setting: 'ask', source: 'tool' },
  },
};
const list: ToolSummary = {
  name: 'x_github_list',
  server: 'github',
  kind: 'tool',
  approval: {
    setting: 'allow',
    source: 'tool',
    entry: 'server:github',
    admin: { setting: 'allow', source: 'tool' },
  },
};

describe('agentToolListOf', () => {
  it('reads the tool list from its own field, never the kagent bindings', () => {
    expect(
      agentToolListOf({
        toolSettings: ['server:github', { 'tool:x_github_merge': 'Allow' }],
      }),
    ).toEqual(['server:github', { 'tool:x_github_merge': 'Allow' }]);
    expect(
      agentToolListOf({ toolSettings: [{ server: 'x' }] }),
    ).toBeUndefined();
    expect(agentToolListOf({})).toBeUndefined();
  });

  it('seeds the draft from the stored settings and default', () => {
    expect(
      approvalDraftOf({
        toolSettings: ['server:pd', { 'server:github': 'Ask' }],
        defaultApproval: 'Block',
      }),
    ).toEqual({ settings: { 'server:github': 'Ask' }, default: 'Block' });
  });

  it('reads a not-enforced answer', () => {
    expect(approvalNotEnforced({ approvalEnforced: false })).toBe(true);
    expect(approvalNotEnforced({})).toBe(false);
  });
});

describe('composeToolList', () => {
  const draft = {
    settings: {
      'server:github': 'Ask' as const,
      'tool:x_github_merge': 'Block' as const,
      'server:gone': 'Allow' as const,
    },
  };

  it('writes settings on the selection, then on covered tools', () => {
    expect(
      composeToolList(
        ['server:github', 'server:pd'],
        draft,
        new Set(['tool:x_github_merge']),
      ),
    ).toEqual([
      { 'server:github': 'Ask' },
      'server:pd',
      { 'tool:x_github_merge': 'Block' },
    ]);
  });

  it('never writes a setting that would make an uncovered tool visible', () => {
    expect(composeToolList(['server:pd'], draft, new Set())).toEqual([
      'server:pd',
    ]);
  });
});

describe('createApprovalSplit', () => {
  it("leaves an Allow over a connector's Ask and an allowing default to set_agent_approval", () => {
    expect(
      createApprovalSplit(
        [
          { 'server:github': 'Allow' },
          { 'tool:x_github_merge': 'Allow' },
          { 'server:pd': 'Block' },
        ],
        'Allow',
        [merge, list],
      ),
    ).toEqual({
      tools: [
        { 'server:github': 'Allow' },
        'tool:x_github_merge',
        { 'server:pd': 'Block' },
      ],
      followUp: {
        settings: { 'tool:x_github_merge': 'Allow' },
        default: 'Allow',
      },
    });
  });

  it('takes every Allow as needing a grant without a report', () => {
    expect(
      createApprovalSplit([{ 'server:x': 'Allow' }], 'Ask', undefined),
    ).toEqual({
      tools: ['server:x'],
      default: 'Ask',
      followUp: { settings: { 'server:x': 'Allow' } },
    });
  });
});

describe('editApprovalPlan', () => {
  it('writes changed settings through set_agent_approval when the entries stay', () => {
    expect(
      editApprovalPlan(
        { tools: ['server:github', { 'server:pd': 'Ask' }], default: 'Ask' },
        { tools: [{ 'server:github': 'Block' }, 'server:pd'] },
        [],
      ),
    ).toEqual({
      approval: {
        settings: { 'server:github': 'Block', 'server:pd': '' },
        default: '',
      },
    });
  });

  it("carries a new Allow over a connector's Ask as it stood, then grants it", () => {
    expect(
      editApprovalPlan(
        { tools: ['server:github'] },
        {
          tools: [
            'server:github',
            { 'tool:x_github_merge': 'Allow' },
            { 'server:pd': 'Ask' },
          ],
        },
        [merge],
      ),
    ).toEqual({
      tools: ['server:github', 'tool:x_github_merge', { 'server:pd': 'Ask' }],
      approval: { settings: { 'tool:x_github_merge': 'Allow' } },
    });
  });

  it('changes nothing for an unchanged list', () => {
    expect(
      editApprovalPlan(
        { tools: [{ 'tool:x': 'Allow' }], default: 'Ask' },
        { tools: [{ 'tool:x': 'Allow' }], default: 'Ask' },
        undefined,
      ),
    ).toEqual({});
  });
});

describe('allowBlocker', () => {
  it("offers Allow over a connector's Ask to everyone, as agent-manager decides it, except for an agent applied from Git", () => {
    expect(allowBlocker(merge)).toBeUndefined();
    expect(allowBlocker(merge, { viaGit: true })).toMatch(/Git/);
    expect(allowBlocker(list, { viaGit: true })).toBeUndefined();
  });

  it('never offers Allow as lifting a built-in or governance Ask', () => {
    expect(
      allowBlocker({ approval: { setting: 'ask', source: 'governance' } }),
    ).toMatch(/governance mode asks first/);
    expect(
      allowBlocker({ approval: { setting: 'ask', source: 'builtin' } }),
    ).toBe('Built in. Always asks.');
  });

  it('for a whole connector, skips the tools the platform asks for', () => {
    expect(
      allowBlockerOfMany(
        [{ approval: { setting: 'ask', source: 'governance' } }, list],
        { viaGit: true },
      ),
    ).toBeUndefined();
    expect(allowBlockerOfMany([list, merge])).toBeUndefined();
    expect(allowBlockerOfMany([list, merge], { viaGit: true })).toMatch(/Git/);
  });
});

describe('shownSetting and the summary', () => {
  it("shows the draft's own setting before muster's report", () => {
    expect(shownSetting(merge, { settings: {} })).toBe('Ask');
    expect(
      shownSetting(merge, { settings: { 'tool:x_github_merge': 'Allow' } }),
    ).toBe('Allow');
  });

  it('counts what runs, asks and is hidden', () => {
    expect(approvalSummary(approvalCounts([merge, list, list]))).toBe(
      '2 run without asking, 1 ask first',
    );
  });
});

describe('review fixes', () => {
  it('forwards the tools a grant covers to muster (a mark without them lifts nothing)', () => {
    expect(
      agentToolsArgumentOf(['server:gh'], undefined, [
        {
          entry: 'server:gh',
          server: 'gh',
          connectorUid: 'u',
          tools: ['merge'],
        },
      ]),
    ).toEqual({
      tools: ['server:gh'],
      grants: [
        { entry: 'server:gh', server: 'gh', uid: 'u', tools: ['merge'] },
      ],
    });
  });

  it('marks a partial report and settings saved but not enforced', () => {
    expect(reportSummary({ tools: [merge], truncated: true }, true)).toBe(
      '1 ask first (of the first tools listed only) — saved, not enforced',
    );
  });

  it('tells a changed list, default, grant, generation or etag apart', () => {
    const agent = {
      toolSettings: ['server:gh'],
      defaultApproval: 'Ask',
      grants: [{ entry: 'server:gh', server: 'gh', tools: ['a'] }],
      generation: 3,
      etag: 'W/"uid-3"',
    };
    expect(approvalStateKey(agent)).toBe(approvalStateKey({ ...agent }));
    expect(approvalStateKey({ ...agent, generation: 4 })).not.toBe(
      approvalStateKey(agent),
    );
    expect(approvalStateKey({ ...agent, etag: 'W/"uid-4"' })).not.toBe(
      approvalStateKey(agent),
    );
    expect(
      approvalStateKey({ ...agent, toolSettings: [{ 'server:gh': 'Block' }] }),
    ).not.toBe(approvalStateKey(agent));
  });
});

describe('approval enforcement', () => {
  it('reads the three states, and the boolean of an earlier agent-manager', () => {
    expect(approvalEnforcementOf({ approvalEnforcement: 'pending' })).toBe(
      'pending',
    );
    expect(approvalEnforcementOf({ approvalEnforced: false })).toBe(
      'not-enforced',
    );
    expect(approvalNotEnforced({ approvalEnforcement: 'pending' })).toBe(false);
    expect(
      reportSummary({ tools: [merge], truncated: false }, false, true),
    ).toBe('1 ask first — applies once the agent has rolled out');
  });

  it("recognises agent-manager's refusal of settings on an older chart", () => {
    expect(
      noApprovalChartRefusal({
        code: 'unsupported',
        message:
          'the agent chart 1.4.0 has no tool approval settings (tools, default); use a chart that has them',
      }),
    ).toEqual({ chart: '1.4.0' });
    expect(
      noApprovalChartRefusal({
        code: 'conflict',
        message: 'the agent chart 1.4.0 has no tool approval settings',
      }),
    ).toBeUndefined();
  });
});

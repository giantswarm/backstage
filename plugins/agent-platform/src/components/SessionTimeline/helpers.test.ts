import {
  builtinCallLine,
  groupIntoTurns,
  humanizeToolName,
  musterCallLine,
  segmentTurn,
  summarizeWork,
} from './helpers';
import { TimelineItem } from '../../lib/kagentTimeline';

describe('groupIntoTurns', () => {
  function item(taskIndex: number, at?: string): TimelineItem {
    return {
      kind: 'user-message',
      id: `i${taskIndex}`,
      taskIndex,
      at,
      text: 'x',
    } as TimelineItem;
  }

  it('groups consecutive items of the same task', () => {
    const turns = groupIntoTurns([item(0), item(0), item(1)]);

    expect(turns.map(t => t.items.length)).toEqual([2, 1]);
    expect(turns.map(t => t.taskIndex)).toEqual([0, 1]);
  });

  it('takes the turn’s timestamp from its first item', () => {
    const turns = groupIntoTurns([
      item(0, '2026-07-23T16:05:00.000Z'),
      item(0, '2026-07-23T16:05:00.000Z'),
    ]);

    expect(turns[0].at).toBe('2026-07-23T16:05:00.000Z');
  });

  it('starts a new group when a task index reappears non-contiguously', () => {
    // Grouping on runs rather than a keyed map, so items can never be reordered
    // relative to what buildTimeline produced.
    const turns = groupIntoTurns([item(0), item(1), item(0)]);

    expect(turns.map(t => t.taskIndex)).toEqual([0, 1, 0]);
  });

  it('returns nothing for an empty timeline', () => {
    expect(groupIntoTurns([])).toEqual([]);
  });
});

describe('humanizeToolName', () => {
  it('turns identifiers into readable phrases', () => {
    expect(humanizeToolName('github_search_issues')).toBe(
      'Github search issues',
    );
    expect(humanizeToolName('post-message')).toBe('Post message');
    expect(humanizeToolName('listClusters')).toBe('List clusters');
  });

  it('leaves a name with nothing to split as itself', () => {
    expect(humanizeToolName('reconcile')).toBe('Reconcile');
    expect(humanizeToolName('___')).toBe('___');
  });
});

describe('segmentTurn', () => {
  const at = (kind: TimelineItem['kind'], id: string, extra = {}) =>
    ({ kind, id, taskIndex: 0, text: 'x', ...extra }) as TimelineItem;
  const tool = (id: string, toolName = 't') =>
    at('tool-call', id, { toolName, isPending: false });

  it('folds a run of work that holds a call and more than one step', () => {
    const segments = segmentTurn([
      at('user-message', 'u'),
      at('reasoning', 'r'),
      tool('a'),
      at('agent-message', 'm'),
    ]);

    expect(
      segments.map(s => (s.kind === 'work' ? s.items.length : s.kind)),
    ).toEqual(['item', 2, 'item']);
  });

  it('folds a lone call too, the same way as many (T40)', () => {
    // No lone-call special case: "Used 1 tool" opens onto a list of one.
    const segments = segmentTurn([
      at('user-message', 'u'),
      tool('a'),
      at('agent-message', 'm'),
    ]);

    expect(
      segments.map(s => (s.kind === 'work' ? s.items.map(i => i.id) : s.kind)),
    ).toEqual(['item', ['a'], 'item']);
  });

  it('folds a lone skill load, and a lone delegation, as a run of one', () => {
    const segments = segmentTurn([
      tool('s', 'load_skill'),
      at('agent-message', 'm'),
      at('agent-call', 'd', { agentId: 'k__NS__sre', isPending: false }),
    ]);

    expect(segments.map(s => s.kind)).toEqual(['work', 'item', 'work']);
  });

  it('keeps reasoning on its own inline', () => {
    const segments = segmentTurn([
      at('agent-message', 'm'),
      at('reasoning', 'r1'),
      at('reasoning', 'r2'),
    ]);

    expect(segments.every(s => s.kind === 'item')).toBe(true);
  });

  it('splits on what the agent says between runs, keeping order', () => {
    const segments = segmentTurn([
      tool('a'),
      tool('b'),
      at('agent-message', 'm'),
      tool('c'),
      tool('d'),
    ]);

    expect(segments.map(s => (s.kind === 'work' ? s.id : 'item'))).toEqual([
      'a',
      'item',
      'c',
    ]);
  });

  it('never folds an approval', () => {
    const segments = segmentTurn([
      tool('a'),
      at('approval', 'p', { asks: 'approval' }),
      tool('b'),
    ]);

    // The calls on either side fold (each a run of one); the approval between
    // them stays in the conversation.
    expect(segments.map(s => s.kind)).toEqual(['work', 'item', 'work']);
  });
});

describe('summarizeWork', () => {
  it('counts tools by name and calls by call, as the prototype does', () => {
    const items = [
      { kind: 'reasoning', id: 'r', taskIndex: 0, text: 'x' },
      {
        kind: 'tool-call',
        id: 'a',
        taskIndex: 0,
        toolName: 'get',
        isPending: false,
      },
      {
        kind: 'tool-call',
        id: 'b',
        taskIndex: 0,
        toolName: 'get',
        isPending: false,
      },
      {
        kind: 'tool-call',
        id: 'c',
        taskIndex: 0,
        toolName: 'post',
        isPending: false,
      },
      {
        kind: 'agent-call',
        id: 'd',
        taskIndex: 0,
        agentId: 'k__NS__sre',
        isPending: false,
      },
    ] as TimelineItem[];

    expect(summarizeWork(items)).toEqual({
      label: 'Used 2 tools · Asked 1 agent',
      technicalLabel: '5 steps · 4 tool calls',
    });
  });

  it('speaks in the singular for one', () => {
    const items = [
      { kind: 'reasoning', id: 'r', taskIndex: 0, text: 'x' },
      {
        kind: 'tool-call',
        id: 'a',
        taskIndex: 0,
        toolName: 'get',
        isPending: false,
      },
    ] as TimelineItem[];

    expect(summarizeWork(items)).toEqual({
      label: 'Used 1 tool',
      technicalLabel: '2 steps · 1 tool call',
    });
  });

  it('names skill loads apart, counting skills by name', () => {
    const load = (id: string, args?: unknown) =>
      ({
        kind: 'tool-call',
        id,
        taskIndex: 0,
        toolName: 'load_skill',
        args,
        isPending: false,
      }) as TimelineItem;
    const items = [
      load('a', { name: 'cluster-triage' }),
      load('b', { name: 'cluster-triage' }),
      load('c', { name: 'flux-debugging' }),
      {
        kind: 'tool-call',
        id: 'd',
        taskIndex: 0,
        toolName: 'get',
        isPending: false,
      },
    ] as TimelineItem[];

    expect(summarizeWork(items)).toEqual({
      label: 'Loaded 2 skills · Used 1 tool',
      technicalLabel: '4 steps · 4 tool calls',
    });
    // One load whose arguments name no skill is still one skill loaded.
    expect(summarizeWork([load('x')]).label).toBe('Loaded 1 skill');
  });
});

describe('musterCallLine', () => {
  const ref = (tool: string) =>
    ({ tool, identifier: `meadow-agent.${tool}` }) as Parameters<
      typeof musterCallLine
    >[0];

  it.each([
    [
      'call_tool',
      'x_kubernetes_logs',
      {},
      { label: 'Tool call', tool: 'x_kubernetes_logs' },
    ],
    [
      'describe_tool',
      'meadow-agent.describe_tool',
      { name: 'x_kubernetes_get' },
      { label: 'Get tool info', tool: 'x_kubernetes_get' },
    ],
    [
      'filter_tools',
      'n',
      { pattern: 'x_kubernetes_*', query: 'pods' },
      { label: 'Find tools', summary: 'x_kubernetes_*' },
    ],
    [
      'filter_tools',
      'n',
      { query: 'list pods' },
      { label: 'Find tools', summary: 'list pods' },
    ],
    [
      'filter_tools',
      'n',
      { description_filter: 'logs' },
      { label: 'Find tools', summary: 'logs' },
    ],
    ['filter_tools', 'n', {}, { label: 'Find tools' }],
    ['list_tools', 'n', undefined, { label: 'List tools' }],
    ['list_core_tools', 'n', undefined, { label: 'List core tools' }],
    [
      'filter_resources',
      'n',
      { pattern: '*.md', server: 'wiki' },
      { label: 'Find resources', summary: '*.md · wiki' },
    ],
    [
      'filter_resources',
      'n',
      { server: 'wiki' },
      { label: 'Find resources', summary: 'wiki' },
    ],
    [
      'get_resource',
      'n',
      { uri: 'wiki://runbooks' },
      { label: 'Get resource', summary: 'wiki://runbooks' },
    ],
    [
      'describe_resource',
      'n',
      { uri: 'wiki://runbooks' },
      { label: 'Get resource info', summary: 'wiki://runbooks' },
    ],
    ['list_resources', 'n', {}, { label: 'List resources' }],
    [
      'filter_prompts',
      'n',
      { pattern: 'triage*' },
      { label: 'Find prompts', summary: 'triage*' },
    ],
    [
      'get_prompt',
      'n',
      { name: 'triage' },
      { label: 'Get prompt', summary: 'triage' },
    ],
    [
      'describe_prompt',
      'n',
      { name: 'triage' },
      { label: 'Get prompt info', summary: 'triage' },
    ],
    ['list_prompts', 'n', {}, { label: 'List prompts' }],
  ])('reads %s %#', (tool, toolName, args, line) => {
    expect(musterCallLine(ref(tool), toolName, args)).toEqual(line);
  });

  it('puts a multi-line argument on one line', () => {
    expect(
      musterCallLine(ref('filter_tools'), 'n', { query: ' list\n  pods ' }),
    ).toEqual({ label: 'Find tools', summary: 'list pods' });
  });

  it('shows no argument that is not text', () => {
    expect(
      musterCallLine(ref('filter_tools'), 'n', { pattern: { a: 1 } }),
    ).toEqual({ label: 'Find tools' });
  });
});

describe('builtinCallLine', () => {
  it.each([
    [
      'load_skill',
      { name: 'agent-platform-agent-routing' },
      { label: 'Use skill', summary: 'agent-platform-agent-routing' },
    ],
    [
      'load_skill',
      { skill_name: 'triage' },
      { label: 'Use skill', summary: 'triage' },
    ],
    [
      'write_file',
      { file_path: 'skills/subagents/SKILL.md', content: '---\nname: x' },
      { label: 'Write file', summary: 'skills/subagents/SKILL.md' },
    ],
    [
      'write_file',
      { path: '/tmp/notes.md', content: 'notes' },
      { label: 'Write file', summary: '/tmp/notes.md' },
    ],
    [
      'read_file',
      { file_path: 'README.md', offset: 10 },
      { label: 'Read file', summary: 'README.md' },
    ],
    [
      'edit_file',
      { file_path: 'go.mod', old_string: 'a', new_string: 'b' },
      { label: 'Edit file', summary: 'go.mod' },
    ],
  ])('reads %s %#', (tool, args, line) => {
    expect(builtinCallLine(tool, args)).toEqual(line);
  });

  it.each([
    ['write_file', { content: 'no path' }],
    ['write_file', { file_path: '  ' }],
    ['load_skill', undefined],
    ['bash', { command: 'ls' }],
    ['wiki.write_file', { file_path: 'a.md' }],
    ['toString', { name: 'x' }],
  ])('leaves %s %# to the raw row', (tool, args) => {
    expect(builtinCallLine(tool, args)).toBeUndefined();
  });
});

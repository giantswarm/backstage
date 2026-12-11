import { renderInTestApp } from '@backstage/frontend-test-utils';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { TimelineItem } from '../../lib/kagentTimeline';
import { ConnectorOf, TimelineEntry } from './TimelineEntry';

const ICON = 'data:image/svg+xml;base64,PHN2Zy8+';

/** The fixture's connectors: Kubernetes with an icon, Wiki without. */
const connectorOf: ConnectorOf = toolName => {
  if (toolName.startsWith('x_kubernetes_')) {
    return {
      connector: 'Kubernetes',
      tool: toolName.slice('x_kubernetes_'.length),
      icon: ICON,
    };
  }
  if (toolName.startsWith('x_wiki_')) {
    return { connector: 'Wiki', tool: toolName.slice('x_wiki_'.length) };
  }
  return undefined;
};

function toolCall(
  fields: Partial<Extract<TimelineItem, { kind: 'tool-call' }>>,
): TimelineItem {
  return {
    kind: 'tool-call',
    id: '0:0:0',
    taskIndex: 0,
    toolName: 'unknown tool',
    isPending: false,
    result: 'ok',
    ...fields,
  };
}

async function renderRow(item: TimelineItem, technical = true) {
  await renderInTestApp(
    <TimelineEntry
      item={item}
      technical={technical}
      connectorOf={connectorOf}
    />,
  );
  return screen.getByRole('button');
}

describe('TimelineEntry, a call of one of muster’s meta tools', () => {
  // jsdom loads no image, and bui's Avatar shows its `<img>` only once its
  // preload has: as `stubImageLoad` in the muster plugin, every image loads.
  const RealImage = window.Image;
  beforeEach(() => {
    window.Image = class {
      onload: (() => void) | null = null;
      set src(_value: string) {
        setTimeout(() => this.onload?.());
      }
    } as unknown as typeof Image;
  });
  afterEach(() => {
    window.Image = RealImage;
  });

  const logsCall = toolCall({
    toolName: 'x_kubernetes_logs',
    via: 'Muster',
    muster: { tool: 'call_tool', identifier: 'meadow-agent.call_tool' },
    args: { namespace: 'kagent', tailLines: 1000 },
    result: 'line 1',
  });

  it.each([
    [true, 'Tool call: Kubernetes logs'],
    [false, 'Tool call: Kubernetes Logs'],
  ])(
    'names a call_tool’s connector and tool, technical: %s',
    async (technical, name) => {
      const row = await renderRow(logsCall, technical);

      expect(row).toHaveAccessibleName(name);
      expect(screen.getByTestId('timeline-connector')).toHaveTextContent(
        'Kubernetes',
      );
      await waitFor(() =>
        expect(row.querySelector(`img[src="${ICON}"]`)).not.toBeNull(),
      );
      expect(row).not.toHaveTextContent('meadow-agent');
      expect(row).not.toHaveTextContent('x_kubernetes_');
      expect(row).not.toHaveTextContent('tailLines');
      expect(row).not.toHaveTextContent('via Muster');
    },
  );

  it('keeps the whole tool name on hover', async () => {
    await renderRow(logsCall);

    expect(screen.getByTitle('x_kubernetes_logs')).toHaveTextContent(/^logs$/);
  });

  it('keeps the name of a tool that is only its connector’s prefix', async () => {
    const row = await renderRow(
      toolCall({
        toolName: 'x_kubernetes_',
        via: 'Muster',
        muster: { tool: 'call_tool', identifier: 'call_tool' },
      }),
    );

    expect(row).toHaveAccessibleName('Tool call: Kubernetes x_kubernetes_');
  });

  it('opens onto the exact call, its arguments and its result', async () => {
    const row = await renderRow(logsCall);
    await userEvent.click(row);

    expect(screen.getByTestId('timeline-exact-name')).toHaveTextContent(
      'x_kubernetes_logsthrough meadow-agent.call_tool',
    );
    // The tool's own arguments, out of the wrapper.
    expect(document.body).toHaveTextContent('"tailLines": 1000');
    expect(document.body).not.toHaveTextContent('"arguments"');
    expect(screen.getByText('line 1')).toBeInTheDocument();
  });

  it('names the connector of a described tool with its letter when it has no icon', async () => {
    const row = await renderRow(
      toolCall({
        toolName: 'meadow-agent.describe_tool',
        muster: {
          tool: 'describe_tool',
          identifier: 'meadow-agent.describe_tool',
        },
        args: { name: 'x_wiki_search' },
      }),
    );

    expect(row).toHaveAccessibleName('Get tool info: Wiki search');
    expect(row.querySelector('img')).toBeNull();
  });

  it('names a tool no connector has without one', async () => {
    const row = await renderRow(
      toolCall({
        toolName: 'x_retired_tool',
        via: 'Muster',
        muster: { tool: 'call_tool', identifier: 'call_tool' },
      }),
    );

    expect(row).toHaveAccessibleName('Tool call: x_retired_tool');
    expect(screen.queryByTestId('timeline-connector')).toBeNull();
  });

  it('shows what a search looked for', async () => {
    const row = await renderRow(
      toolCall({
        toolName: 'meadow-agent.filter_tools',
        muster: {
          tool: 'filter_tools',
          identifier: 'meadow-agent.filter_tools',
        },
        args: { pattern: 'x_kubernetes_*' },
      }),
    );

    expect(row).toHaveAccessibleName('Find tools: x_kubernetes_*');
    await userEvent.click(row);
    expect(screen.getByTestId('timeline-exact-name')).toHaveTextContent(
      /^meadow-agent\.filter_tools$/,
    );
  });

  it('names a listing alone, and still opens onto its name', async () => {
    const row = await renderRow(
      toolCall({
        toolName: 'meadow-agent.list_core_tools',
        muster: {
          tool: 'list_core_tools',
          identifier: 'meadow-agent.list_core_tools',
        },
        result: undefined,
      }),
    );

    expect(row).toHaveAccessibleName('List core tools');
    await userEvent.click(row);
    expect(screen.getByTestId('timeline-exact-name')).toHaveTextContent(
      'meadow-agent.list_core_tools',
    );
  });

  it('renders the agent’s text as text, never as markup', async () => {
    const row = await renderRow(
      toolCall({
        toolName: 'filter_tools',
        muster: { tool: 'filter_tools', identifier: 'filter_tools' },
        args: { query: '<img src=x onerror=alert(1)>' },
      }),
    );

    expect(row).toHaveTextContent('<img src=x onerror=alert(1)>');
    expect(row.querySelector('img')).toBeNull();
  });

  it('names a proposed meta call as its row does, with what Allow sends', async () => {
    const row = await renderRow({
      kind: 'approval',
      id: '0:0:0',
      taskIndex: 0,
      asks: 'approval',
      toolName: 'meadow-agent.filter_tools',
      muster: {
        tool: 'filter_tools',
        identifier: 'meadow-agent.filter_tools',
        args: { pattern: 'x_kubernetes_*' },
      },
      args: { arguments: { pattern: 'x_kubernetes_*' } },
    });

    expect(row).toHaveAccessibleName(/Find tools: x_kubernetes_\*/);
    expect(row).not.toHaveTextContent('meadow-agent');
    await userEvent.click(row);
    expect(document.body).toHaveTextContent('"arguments"');
  });

  it('names an ordinary tool in the row’s font, and in monospace once opened', async () => {
    const row = await renderRow(
      toolCall({ toolName: 'wiki.list_resources', args: { arguments: {} } }),
    );
    const name = screen.getByTitle('wiki.list_resources');

    expect(getComputedStyle(name).fontFamily).not.toMatch(/monospace/);
    await userEvent.click(row);
    expect(
      getComputedStyle(
        screen.getByTestId('timeline-exact-name').firstElementChild!,
      ).fontFamily,
    ).toMatch(/monospace/);
  });

  it('shows a call that did not fit as it came', async () => {
    const row = await renderRow(
      toolCall({
        toolName: 'meadow-agent.call_tool',
        args: { arguments: { arguments: { namespace: 'kagent' } } },
      }),
    );

    expect(row).toHaveTextContent('meadow-agent.call_tool');
    expect(row).toHaveTextContent('arguments:');
  });
});

describe('TimelineEntry, a call of one of the harness’s built-ins', () => {
  it.each([
    [
      'load_skill',
      { name: 'agent-platform-agent-routing' },
      'Use skill: agent-platform-agent-routing',
    ],
    [
      'write_file',
      { file_path: 'skills/subagents/SKILL.md', content: '---\nname: sub' },
      'Write file: skills/subagents/SKILL.md',
    ],
    ['read_file', { file_path: 'README.md' }, 'Read file: README.md'],
    [
      'edit_file',
      { file_path: 'go.mod', old_string: 'a', new_string: 'b' },
      'Edit file: go.mod',
    ],
  ])('names %s by what it acted on', async (toolName, args, name) => {
    const row = await renderRow(toolCall({ toolName, args }));

    expect(row).toHaveAccessibleName(name);
    expect(row).not.toHaveTextContent('content:');
    await userEvent.click(row);
    expect(screen.getByTestId('timeline-exact-name')).toHaveTextContent(
      new RegExp(`^${toolName}$`),
    );
    // Every argument stays in the detail, not only the one the row names.
    for (const key of Object.keys(args)) {
      expect(document.body).toHaveTextContent(`"${key}":`);
    }
  });

  it.each([true, false])(
    'names the file a proposed write would change, technical: %s',
    async technical => {
      const row = await renderRow(
        {
          kind: 'approval',
          id: '0:0:0',
          taskIndex: 0,
          asks: 'approval',
          toolName: 'write_file',
          args: { file_path: 'notes/records.md', content: 'notes' },
        },
        technical,
      );

      expect(row).toHaveAccessibleName(/Write file: notes\/records\.md/);
      expect(row).not.toHaveTextContent('content');
      await userEvent.click(row);
      expect(screen.getByTestId('timeline-exact-name')).toHaveTextContent(
        /^write_file$/,
      );
      expect(document.body).toHaveTextContent('"content": "notes"');
    },
  );

  it('keeps the raw row for a write without a path', async () => {
    const row = await renderRow(
      toolCall({ toolName: 'write_file', args: { content: 'notes' } }),
    );

    expect(row).toHaveTextContent('write_file');
    expect(row).toHaveTextContent('content: notes');
  });

  it('keeps the raw row for a proxied tool of the same name', async () => {
    const row = await renderRow(
      toolCall({
        toolName: 'write_file',
        via: 'Muster',
        args: { file_path: 'a.md' },
      }),
    );

    expect(row).toHaveTextContent('write_file');
    expect(row).toHaveTextContent('file_path: a.md');
  });
});

describe('TimelineEntry, a completed turn without an answer', () => {
  const ending = (state: string, reason?: string): TimelineItem => ({
    kind: 'turn-failed',
    id: '0:ended:1',
    taskIndex: 0,
    state,
    ...(reason && { reason }),
  });
  const unanswered = (reason?: string) => ending('completed', reason);

  it('says the turn ended without an answer, and what to do', async () => {
    await renderInTestApp(<TimelineEntry item={unanswered()} />);

    const entry = screen.getByTestId('timeline-turn-unanswered');
    expect(entry).toHaveTextContent('This turn ended without an answer');
    expect(entry).toHaveTextContent(
      'The model returned no output, and kagent recorded no reason. Send your message again to retry.',
    );
    expect(screen.queryByTestId('timeline-turn-failed')).toBeNull();
    expect(screen.queryByText('This turn failed')).toBeNull();
  });

  it('names the model’s stop reason when the turn carries one', async () => {
    await renderInTestApp(<TimelineEntry item={unanswered('MAX_TOKENS')} />);

    expect(screen.getByTestId('timeline-turn-unanswered')).toHaveTextContent(
      'The model returned no output. Its stop reason: MAX_TOKENS. Send your message again to retry.',
    );
    expect(screen.queryByText(/recorded no reason/)).toBeNull();
  });

  it('leaves a failed turn as it was', async () => {
    await renderInTestApp(
      <TimelineEntry item={ending('failed', 'Provider error')} />,
    );

    expect(screen.getByText('This turn failed')).toBeInTheDocument();
    expect(screen.queryByTestId('timeline-turn-unanswered')).toBeNull();
  });
});

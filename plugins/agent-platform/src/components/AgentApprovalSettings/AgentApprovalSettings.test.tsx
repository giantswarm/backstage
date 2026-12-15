import { useState } from 'react';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderInTestApp } from '@backstage/test-utils';
import type { ToolSummary } from '@giantswarm/backstage-plugin-muster-react';

import type { AgentApprovalDraft } from '../../lib/agentApproval';
import type { AgentApprovalSetting } from '../../lib/agentManager';
import { AgentApprovalSettings } from './AgentApprovalSettings';
import { ApprovalChartRefusal } from './ApprovalChartRefusal';

const merge: ToolSummary = {
  name: 'x_github_merge',
  server: 'github',
  kind: 'tool',
  approval: { setting: 'ask', source: 'tool' },
};
const list: ToolSummary = {
  name: 'x_github_list',
  server: 'github',
  kind: 'tool',
  approval: { setting: 'allow', source: 'tool' },
};
const GIT_BLOCKER =
  "An agent applied from Git can't skip a connector's Ask: its pull request carries no exceptions.";
const deploy: ToolSummary = {
  name: 'x_platform_deploy',
  server: 'platform',
  kind: 'tool',
  approval: { setting: 'ask', source: 'governance' },
};

function Harness({
  tools,
  initial = { settings: {} },
  onChange,
  viaGit,
}: {
  tools: ToolSummary[];
  initial?: AgentApprovalDraft;
  onChange?: (draft: AgentApprovalDraft) => void;
  viaGit?: boolean;
}) {
  const [draft, setDraft] = useState(initial);
  const update = (next: AgentApprovalDraft) => {
    setDraft(next);
    onChange?.(next);
  };
  return (
    <AgentApprovalSettings
      selection={['server:github', 'server:platform']}
      draft={draft}
      report={{
        status: 'ready',
        tools,
        truncated: false,
        governance: 'trusted',
      }}
      servers={[]}
      labelOf={server => (server === 'github' ? 'GitHub' : server)}
      onSetting={(selector, setting?: AgentApprovalSetting) => {
        const { [selector]: _, ...rest } = draft.settings;
        update({
          ...draft,
          settings: setting ? { ...rest, [selector]: setting } : rest,
        });
      }}
      onDefault={setting => update({ ...draft, default: setting })}
      viaGit={viaGit}
    />
  );
}

describe('AgentApprovalSettings', () => {
  it("disables Allow over a connector's Ask for an agent applied from Git", async () => {
    await renderInTestApp(<Harness tools={[merge, list]} viaGit />);
    const pills = screen.getByRole('radiogroup', {
      name: 'Approval for x_github_merge',
    });
    expect(within(pills).getByRole('radio', { name: 'Allow' })).toBeDisabled();
    expect(within(pills).getByRole('radio', { name: 'Ask' })).toBeChecked();
    expect(screen.getAllByText(GIT_BLOCKER).length).toBeGreaterThan(0);
    // The connector's whole entry and the default cannot allow it either.
    expect(
      within(
        screen.getByRole('radiogroup', { name: 'Approval for GitHub' }),
      ).getByRole('radio', { name: 'Allow' }),
    ).toBeDisabled();
    expect(
      within(
        screen.getByRole('radiogroup', { name: 'Default approval' }),
      ).getByRole('radio', { name: 'Allow' }),
    ).toBeDisabled();
  });

  it('lets the person allow a tool its connector asks for, as an exception agent-manager decides on', async () => {
    const onChange = jest.fn();
    await renderInTestApp(<Harness tools={[merge]} onChange={onChange} />);
    const pills = screen.getByRole('radiogroup', {
      name: 'Approval for x_github_merge',
    });
    await userEvent.click(within(pills).getByRole('radio', { name: 'Allow' }));
    expect(onChange).toHaveBeenLastCalledWith({
      settings: { 'tool:x_github_merge': 'Allow' },
    });
    expect(screen.getByText(/An exception for this agent/)).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'Reset approval for x_github_merge' }),
    );
    expect(onChange).toHaveBeenLastCalledWith({ settings: {} });
  });

  it('never suggests an exception lifts an Ask the governance mode makes', async () => {
    await renderInTestApp(<Harness tools={[deploy]} />);
    const pills = screen.getByRole('radiogroup', {
      name: 'Approval for x_platform_deploy',
    });
    expect(within(pills).getByRole('radio', { name: 'Allow' })).toBeDisabled();
    expect(
      screen.getByText(/governance mode asks first when an agent calls it/),
    ).toBeInTheDocument();
    expect(screen.getByText(/1 of its tools always ask/)).toBeInTheDocument();
  });

  it('shows what muster reports, not a stored Allow, where the platform asks', async () => {
    await renderInTestApp(
      <Harness
        tools={[deploy]}
        initial={{ settings: { 'tool:x_platform_deploy': 'Allow' } }}
      />,
    );
    const pills = screen.getByRole('radiogroup', {
      name: 'Approval for x_platform_deploy',
    });
    expect(within(pills).getByRole('radio', { name: 'Ask' })).toBeChecked();
    expect(within(pills).getByRole('radio', { name: 'Allow' })).toBeDisabled();
    expect(screen.queryByText(/An exception for this agent/)).toBeNull();
  });

  it("says a connector's Allow over its Ask is an exception", async () => {
    await renderInTestApp(<Harness tools={[merge]} />);
    await userEvent.click(
      within(
        screen.getByRole('radiogroup', { name: 'Approval for GitHub' }),
      ).getByRole('radio', { name: 'Allow' }),
    );
    expect(
      screen.getByText(/the tools here that ask run without asking once saved/),
    ).toBeInTheDocument();
  });

  it('describes each group by why Allow cannot be picked', async () => {
    await renderInTestApp(<Harness tools={[merge, list]} viaGit />);
    expect(
      screen.getByRole('radiogroup', { name: 'Approval for x_github_merge' }),
    ).toHaveAccessibleDescription(GIT_BLOCKER);
    expect(
      screen.getByRole('radiogroup', { name: 'Approval for GitHub' }),
    ).toHaveAccessibleDescription(GIT_BLOCKER);
  });

  it('says on a trusted platform that agents create and start agents freely', async () => {
    await renderInTestApp(<Harness tools={[list]} />);
    expect(
      screen.getByText('Agents can create and start agents without asking.'),
    ).toBeInTheDocument();
  });

  it('sets and clears the default', async () => {
    const onChange = jest.fn();
    await renderInTestApp(<Harness tools={[list]} onChange={onChange} />);
    await userEvent.click(
      within(
        screen.getByRole('radiogroup', { name: 'Default approval' }),
      ).getByRole('radio', { name: 'Disable' }),
    );
    expect(onChange).toHaveBeenLastCalledWith({
      settings: {},
      default: 'Block',
    });
    await userEvent.click(
      screen.getByRole('button', { name: 'Remove the default approval' }),
    );
    expect(onChange).toHaveBeenLastCalledWith({
      settings: {},
      default: undefined,
    });
  });
});

describe('ApprovalChartRefusal', () => {
  it("says in plain words that the namespace's chart takes no settings", async () => {
    await renderInTestApp(
      <ApprovalChartRefusal
        failure={{
          code: 'unsupported',
          message:
            'the agent chart 1.4.0 has no tool approval settings (tools, default); use a chart that has them',
        }}
      />,
    );
    expect(
      screen.getByText("This agent's chart takes no approval settings"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /The agent chart 1\.4\.0 that this agent's namespace uses/,
      ),
    ).toBeInTheDocument();
  });
});

describe('ApprovalChartRefusal after the tool list was saved', () => {
  it('says the settings were not saved but the rest of the edit was, not that nothing was', async () => {
    await renderInTestApp(
      <ApprovalChartRefusal
        failure={{
          code: 'unsupported',
          message:
            'Saved: every other change, the tool list included. Not saved (set_agent_approval refused it): github merge Allow. the agent chart 1.4.0 has no tool approval settings (tools, default); use a chart that has them Reload the agent before trying again.',
        }}
      />,
    );
    expect(
      screen.getByText(/Every other change, the tool list included, was saved/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/so nothing was saved/)).not.toBeInTheDocument();
  });
});

describe('AgentApprovalSettings while the settings wait for the rollout', () => {
  it('says they apply once the agent has rolled out, as information', async () => {
    await renderInTestApp(
      <AgentApprovalSettings
        selection={['server:github']}
        draft={{ settings: {} }}
        report={{ status: 'ready', tools: [list], truncated: false }}
        servers={[]}
        labelOf={server => server}
        onSetting={() => {}}
        onDefault={() => {}}
        pending
      />,
    );
    expect(
      screen.getByText('Applies once the agent has rolled out.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Not enforced')).toBeNull();
  });
});

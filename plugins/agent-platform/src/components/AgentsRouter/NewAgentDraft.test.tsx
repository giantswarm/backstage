import type { ReactNode } from 'react';
import { Route, Routes } from 'react-router-dom';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { identityApiRef } from '@backstage/frontend-plugin-api';
import { mockApis, renderInTestApp } from '@backstage/frontend-test-utils';
import {
  PageHeaderActionsProvider,
  sessionDraftStorageKey,
} from '@giantswarm/backstage-plugin-ui-react';

import {
  agentsRouteRef,
  customizeExternalRouteRef,
  musterServersExternalRouteRef,
} from '../../routes';
import { NEW_AGENT_DRAFT_NAME, useNewAgentForm } from '../NewAgentFormProvider';
import { AgentsRouter } from './AgentsRouter';

// The create flow as the person meets it: the real form state with its draft,
// the real first step and its environment card with the links that lost the
// input in the UX test (giantswarm/giantswarm#38775). The other steps and the
// pickers that read the fleet are markers.

jest.mock('../QueryClientProvider', () => ({
  QueryClientProvider: ({ children }: { children: ReactNode }) => (
    <>{children}</>
  ),
}));
jest.mock('../../hooks/useSkillCatalog', () => ({
  useSkillCatalog: () => ({ hasRepositories: false }),
}));
jest.mock('../ModelConfigsProvider', () => ({
  ModelConfigsProvider: ({ children }: { children: ReactNode }) => children,
  useModelConfigs: () => ({
    isLoading: false,
    hasInstallations: true,
    availableInstallations: ['alpha', 'beta'],
    unreachableInstallations: [],
    inaccessibleInstallations: [],
    modelConfigsFor: () => [],
  }),
}));
jest.mock('@giantswarm/backstage-plugin-gs-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-gs-react'),
  useInstallations: () => ({
    installations: [{ name: 'alpha' }, { name: 'beta' }],
    isLoading: false,
  }),
  useHomeInstallation: () => ({ home: undefined, isLoading: false }),
}));
let mockAgentManagerInfo: {
  info?: { namespaces: { managed: string[] } };
  isLoading: boolean;
} = { isLoading: false };
// alpha is offered; beta's muster could not be read, so the card says so and
// links to signing in there.
jest.mock('../../hooks/useToolsetSelectorLimit', () => ({
  useToolsetSelectorLimit: () => 128,
}));

jest.mock('../../hooks/useAgentManager', () => ({
  useAgentManagerAvailability: () => ({
    available: ['alpha'],
    missing: [],
    sharedIdentity: [],
    presenceOf: (name: string) => (name === 'alpha' ? 'available' : 'unknown'),
    isLoading: false,
    isUnavailable: false,
    recheck: () => Promise.resolve(),
  }),
  // By default agent-manager does not answer: no tenant to check.
  useAgentManagerInfo: () => mockAgentManagerInfo,
}));
jest.mock('../ModelConfigPicker', () => ({ ModelConfigPicker: () => null }));
jest.mock('../NewAgentPage/hooks/useOwnerField', () => ({
  useOwnerField: () => ({ inMain: false, field: null }),
}));
jest.mock('../HarnessPicker', () => ({
  HarnessPicker: () => null,
  // The platform Harness not read: the summaries name it by its mark.
  useRuntimeChoices: () => ({
    choices: [],
    platformHarness: 'kagent',
    platformChoice: undefined,
  }),
}));
jest.mock('../EgressPolicyPicker', () => ({ EgressPolicyPicker: () => null }));
jest.mock('../DefaultWorkspacePicker', () => ({
  DefaultWorkspacePicker: () => null,
}));
jest.mock('../CreateAgentAssist', () => ({ CreateAgentAssist: () => null }));
jest.mock('../AgentAvatarPreview', () => ({ AgentAvatarPreview: () => null }));

/** Every name the Tools step was rendered with, in order. */
let toolsStepNames: string[] = [];
/**
 * Whether the Tools step goes back to Details on an incomplete form, as the
 * real one does (`<Navigate>`, whose effect runs before its parents').
 */
let mockToolsRedirects = false;
jest.mock('../NewAgentToolsPage', () => ({
  NewAgentToolsPage: function MockToolsStep() {
    const { AgentWizardFrame } = jest.requireActual('../AgentWizardFrame');
    const { Navigate } = jest.requireActual('react-router-dom');
    const { state, isComplete } = useNewAgentForm();
    toolsStepNames.push(state.name);
    if (mockToolsRedirects && !isComplete) {
      return <Navigate to="/customize/agents/new" replace />;
    }
    return (
      <AgentWizardFrame step="tools">
        <p>{`tools step for "${state.name}" in ${
          state.tenant ?? 'no tenant'
        }`}</p>
      </AgentWizardFrame>
    );
  },
}));

const PERSON = 'user:default/alice';
const STORAGE_KEY = sessionDraftStorageKey(NEW_AGENT_DRAFT_NAME, PERSON);

function renderFlow(path = '/customize/agents/new') {
  return renderInTestApp(
    <PageHeaderActionsProvider>
      <Routes>
        <Route path="/customize/agents/*" element={<AgentsRouter />} />
      </Routes>
    </PageHeaderActionsProvider>,
    {
      initialRouteEntries: [path],
      apis: [[identityApiRef, mockApis.identity({ userEntityRef: PERSON })]],
      mountedRoutes: {
        '/customize/agents': agentsRouteRef,
        '/customize': customizeExternalRouteRef,
        '/customize/connectors': musterServersExternalRouteRef,
      },
    },
  );
}

const nameField = () => screen.findByLabelText(/^Name/);

beforeEach(() => {
  window.sessionStorage.clear();
  toolsStepNames = [];
  mockToolsRedirects = false;
  mockAgentManagerInfo = { isLoading: false };
});

/** A draft of a complete form in tenant `team-a`, as an earlier visit kept it. */
function keepCompleteDraft(tenant: string | undefined = 'team-a') {
  window.sessionStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      version: 1,
      value: {
        state: {
          name: 'Support triage',
          slug: 'support-triage',
          description: '',
          installation: 'alpha',
          tenant,
          modelConfigName: 'default',
          modelConfigNamespace: 'team-a',
          systemMessage: '',
          egressText: '',
          defaultWorkspace: '',
          selectedSkills: [],
          keptSkills: [],
          selectedPlugins: [],
          keptPlugins: [],
          toolset: [],
          toolsChatOnly: true,
        },
        slugEdited: false,
      },
    }),
  );
}

describe('the new-agent draft', () => {
  it('keeps the input when a link in the environment card is followed', async () => {
    const { unmount } = await renderFlow();
    await userEvent.type(await nameField(), 'Support triage');

    // The link opens a new tab and says so: this one stays as it is.
    const link = screen.getByRole('link', {
      name: 'Sign in to muster (opens in a new tab)',
    });
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    await userEvent.click(link);
    expect(await nameField()).toHaveValue('Support triage');

    // Followed in this tab anyway (a modified click, a link elsewhere on the
    // page): the form unmounts, and coming back brings the input with it.
    unmount();
    await renderFlow();
    expect(await nameField()).toHaveValue('Support triage');
  });

  it('restores the draft on return, and starts fresh on request', async () => {
    const { unmount } = await renderFlow();
    await userEvent.type(await nameField(), 'Support triage');
    await userEvent.type(
      screen.getByLabelText(/^What is it for\?/),
      'Routes tickets',
    );
    unmount();

    await renderFlow();
    expect(await nameField()).toHaveValue('Support triage');
    expect(screen.getByLabelText(/^What is it for\?/)).toHaveValue(
      'Routes tickets',
    );
    expect(screen.getByText('Your draft is back')).toBeInTheDocument();
    expect(
      screen.getByText(/kept in this browser tab until you create the agent/),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Start over' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Start over?');
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Discard draft' }),
    );

    expect(await nameField()).toHaveValue('');
    expect(screen.getByLabelText(/^What is it for\?/)).toHaveValue('');
    expect(screen.queryByText('Your draft is back')).not.toBeInTheDocument();
    expect(window.sessionStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('closes the note once the person moves on to another step', async () => {
    keepCompleteDraft();
    await renderFlow('/customize/agents/new/tools');
    expect(await screen.findByText('Your draft is back')).toBeInTheDocument();

    await userEvent.click(
      within(screen.getByRole('list', { name: 'Steps' })).getByRole('link', {
        name: /Details/,
      }),
    );

    expect(await nameField()).toHaveValue('Support triage');
    expect(screen.queryByText('Your draft is back')).not.toBeInTheDocument();
  });

  it('keeps the draft when its note is closed', async () => {
    const { unmount } = await renderFlow();
    await userEvent.type(await nameField(), 'Support triage');
    unmount();

    await renderFlow();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Close draft note' }),
    );

    expect(screen.queryByText('Your draft is back')).not.toBeInTheDocument();
    expect(await nameField()).toHaveValue('Support triage');
    expect(window.sessionStorage.getItem(STORAGE_KEY)).not.toBeNull();
  });

  it('restores the draft after a reload, on the step it was on', async () => {
    const { unmount } = await renderFlow();
    await userEvent.type(await nameField(), 'Support triage');
    unmount();

    // A reload on a later step: the step waits for the draft rather than
    // meeting an empty form first.
    await renderFlow('/customize/agents/new/tools');

    expect(
      await screen.findByText(/^tools step for "Support triage"/),
    ).toBeInTheDocument();
    expect(toolsStepNames).not.toContain('');
  });

  it('checks a restored tenant again on a later step, and waits for the answer', async () => {
    keepCompleteDraft();
    mockAgentManagerInfo = { isLoading: true };
    const { unmount } = await renderFlow('/customize/agents/new/tools');

    expect(
      await screen.findByRole('progressbar', { name: 'Loading your draft…' }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/^tools step/)).not.toBeInTheDocument();
    unmount();

    // team-a is no longer one the person may create in: the first place
    // offered takes its place.
    mockAgentManagerInfo = {
      isLoading: false,
      info: { namespaces: { managed: ['team-b', 'team-c'] } },
    };
    await renderFlow('/customize/agents/new/tools');
    expect(
      await screen.findByText('tools step for "Support triage" in team-b'),
    ).toBeInTheDocument();
  });

  it('does not let a restored tenant through while where the person may create could not be read', async () => {
    // agent-manager does not answer (the default here): team-a may be one
    // the person may no longer create in, so the form is not complete and
    // the step sends them back to Details.
    keepCompleteDraft();
    mockToolsRedirects = true;
    await renderFlow('/customize/agents/new/tools');

    expect(await nameField()).toHaveValue('Support triage');
    expect(screen.queryByText(/^tools step/)).not.toBeInTheDocument();
  });

  it('reads the places on a later step for a draft without a tenant, rather than sending the person back', async () => {
    keepCompleteDraft(undefined);
    mockAgentManagerInfo = { isLoading: true };
    const { unmount } = await renderFlow('/customize/agents/new/tools');

    expect(
      await screen.findByRole('progressbar', { name: 'Loading your draft…' }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/^tools step/)).not.toBeInTheDocument();
    unmount();

    // The answer picks the first place offered, and the step goes on.
    mockAgentManagerInfo = {
      isLoading: false,
      info: { namespaces: { managed: ['team-b', 'team-c'] } },
    };
    await renderFlow('/customize/agents/new/tools');
    expect(
      await screen.findByText('tools step for "Support triage" in team-b'),
    ).toBeInTheDocument();
  });

  it('keeps a later step for a draft without a tenant where the answer is already cached', async () => {
    // Warmed from the agents list: the answer is there on the first render,
    // before the form has taken it.
    keepCompleteDraft(undefined);
    mockToolsRedirects = true;
    mockAgentManagerInfo = {
      isLoading: false,
      info: { namespaces: { managed: ['team-a', 'team-c'] } },
    };
    await renderFlow('/customize/agents/new/tools');

    expect(
      await screen.findByText('tools step for "Support triage" in team-a'),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Name/)).not.toBeInTheDocument();
  });

  it('drops the draft when the person discards their changes', async () => {
    await renderFlow();
    await userEvent.type(await nameField(), 'Support triage');
    expect(window.sessionStorage.getItem(STORAGE_KEY)).not.toBeNull();

    await userEvent.click(screen.getByRole('link', { name: 'Cancel' }));
    await userEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', {
        name: 'Discard changes',
      }),
    );

    expect(window.sessionStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('keeps nothing for a form left untouched', async () => {
    await renderFlow();
    await nameField();

    expect(window.sessionStorage.getItem(STORAGE_KEY)).toBeNull();
  });
});

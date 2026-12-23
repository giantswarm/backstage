import { useEffect, useMemo, type ReactNode } from 'react';
import { useRouteRef } from '@backstage/frontend-plugin-api';
import {
  DraftRestoredAlert,
  WizardFrame,
  type WizardStep,
} from '@giantswarm/backstage-plugin-ui-react';

import { useCustomizePaths } from '../../hooks/useCustomizePaths';
import { useCloseHref } from '../../hooks/useCloseHref';
import {
  agentEditRouteRef,
  agentsRouteRef,
  newAgentReviewRouteRef,
  newAgentRouteRef,
  newAgentSkillsRouteRef,
  newAgentToolsRouteRef,
} from '../../routes';
import { useSkillCatalog } from '../../hooks/useSkillCatalog';
import { useNewAgentForm } from '../NewAgentFormProvider';

/** The create-agent wizard's steps, in order (Skills only with repositories). */
export type AgentWizardStepId = 'details' | 'skills' | 'tools' | 'review';

/**
 * Where leaving the create-agent wizard lands: the shell's Customize screen's
 * Agents tab. Where the app binds no Customize page, the plugin's own Agents
 * address, which says the list is not available.
 */
export function useAgentWizardCloseHref(): string {
  const { agents } = useCustomizePaths();
  const agentsRoute = useRouteRef(agentsRouteRef);
  return useCloseHref(agents, agentsRoute?.());
}

/** Where each step of the agent wizard lives, as route-ref-shaped functions. */
export type AgentWizardLinks = {
  details?: () => string;
  skills?: () => string;
  tools?: () => string;
  review?: () => string;
};

/**
 * The steps' addresses for the wizard as it is running: the create flow's
 * `/customize/agents/new[/skills|/tools|/review]`, or, while editing,
 * `/customize/agents/<installation>/<namespace>/<name>/edit[/…]`. Every
 * step navigates through these, so the same pages serve both.
 */
export function useAgentWizardLinks(): AgentWizardLinks {
  const { edit } = useNewAgentForm();
  const details = useRouteRef(newAgentRouteRef);
  const skills = useRouteRef(newAgentSkillsRouteRef);
  const tools = useRouteRef(newAgentToolsRouteRef);
  const review = useRouteRef(newAgentReviewRouteRef);
  const editRoute = useRouteRef(agentEditRouteRef);
  const installation = edit?.installation;
  const namespace = edit?.agent.namespace;
  const name = edit?.agent.name;
  return useMemo(() => {
    if (!installation || !namespace || !name) {
      return { details, skills, tools, review };
    }
    const base = editRoute?.({ installation, namespace, name });
    if (!base) {
      return {};
    }
    return {
      details: () => base,
      skills: () => `${base}/skills`,
      tools: () => `${base}/tools`,
      review: () => `${base}/review`,
    };
  }, [
    details,
    skills,
    tools,
    review,
    editRoute,
    installation,
    namespace,
    name,
  ]);
}

/**
 * The create-agent wizard's chrome: the shared in-content wizard frame (header
 * with Close and the Details / Skills / Tools / Review step strip, sticky
 * footer with Cancel, Back and the step's own actions) around a centered
 * column — the same presentation as the connector wizard. The Skills step only
 * appears when skill repositories are configured, matching the routing. Each
 * step provides its primary button through `useProvidePageHeaderActions`.
 * Editing an agent is the same wizard, titled "Edit agent" and closing to the
 * agent's page. Close and Cancel ask before discarding a dirty form
 * (`isDirty`), on every step, and so does the browser on a reload or a closed
 * tab. Leaving through the shell's nav, rail or palette, the browser's Back,
 * or a link followed in the same tab is not asked about (blocking in-app
 * navigation needs a router blocker, which the app does not have, R2-6):
 * creating keeps a draft instead (`NewAgentFormProvider`'s `persistDraft`),
 * and the form comes back with it, saying so on the step it reopens on (the
 * note closes once the person moves to another step), with a way to start
 * over. Discarding drops the draft.
 */
export function AgentWizardFrame({
  step,
  onBack,
  isProposed = false,
  rail,
  children,
}: {
  step: AgentWizardStepId;
  /** Shown as the footer's Back button; the first step passes none. */
  onBack?: () => void;
  /**
   * The review proposed the form as a pull request: the work is in it, so
   * leaving no longer asks.
   */
  isProposed?: boolean;
  /** A sticky overview beside the step, where there is room (`WizardFrame`). */
  rail?: ReactNode;
  children: ReactNode;
}) {
  const links = useAgentWizardLinks();
  const {
    state,
    edit,
    isDirty,
    proposal,
    isDraftRestored,
    draftNoticeStep,
    claimDraftNotice,
    dismissDraftNotice,
    discardDraft,
  } = useNewAgentForm();
  // The note about a restored draft belongs to the step the form reopened on:
  // moving on to another one closes it.
  useEffect(() => {
    if (!isDraftRestored) {
      return;
    }
    if (draftNoticeStep === undefined) {
      claimDraftNotice(step);
    } else if (draftNoticeStep !== step) {
      dismissDraftNotice();
    }
  }, [
    isDraftRestored,
    draftNoticeStep,
    step,
    claimDraftNotice,
    dismissDraftNotice,
  ]);
  const showDraftNotice = isDraftRestored && (draftNoticeStep ?? step) === step;
  const createCloseHref = useAgentWizardCloseHref();
  const closeHref = edit
    ? (edit.detailHref ?? createCloseHref)
    : createCloseHref;
  const { hasRepositories } = useSkillCatalog(state.installation);

  const steps: WizardStep[] = [
    { id: 'details', label: 'Details', href: links.details?.() },
    ...(hasRepositories
      ? [{ id: 'skills', label: 'Skills', href: links.skills?.() }]
      : []),
    { id: 'tools', label: 'Tools', href: links.tools?.() },
    { id: 'review', label: 'Review' },
  ];

  return (
    <WizardFrame
      title={edit ? 'Edit agent' : 'New agent'}
      documentTitle={
        edit
          ? [`Edit ${edit.agent.displayName || edit.agent.name}`, 'Agents']
          : undefined
      }
      context={
        edit
          ? `Customize / Agents / ${edit.agent.displayName || edit.agent.name}`
          : 'Customize / Agents'
      }
      steps={steps}
      currentStep={step}
      closeHref={closeHref}
      // After a partial proposal the rest is unsent whatever the form now
      // says (approval settings are not in `isDirty`): leaving always asks, as
      // it does while a proposal is still on its way and may end that way.
      confirmDiscard={
        (isDirty || Boolean(proposal?.partial || proposal?.pending)) &&
        !isProposed
      }
      onDiscard={edit ? undefined : discardDraft}
      onBack={onBack}
      width="wide"
      rail={rail}
    >
      {showDraftNotice && (
        <DraftRestoredAlert
          keptUntil="It is kept in this browser tab until you create the agent, propose it as a pull request, or discard it."
          onStartOver={discardDraft}
          onDismiss={dismissDraftNotice}
        />
      )}
      {children}
    </WizardFrame>
  );
}

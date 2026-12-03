import { useEffect, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { LoadingIndicator } from '@giantswarm/backstage-plugin-ui-react';

import { useWarmNewAgentForm } from '../../hooks/useWarmNewAgentForm';
import { publicAgentTargetOf } from '../../lib/publicNamespaces';
import { useNewAgentForm, useTenantChoicesSync } from '../NewAgentFormProvider';

/**
 * The public namespace an organization's page opens the Details step for
 * (New public agent, in the router state), taken into the form once its
 * draft is in, so it is what the form creates in and what a reload keeps.
 * The router state is dropped once the form holds the place, not before:
 * until then the step waits, so no field (the Environment field's pick of
 * a pinned environment, say) acts on the form without it. Choose another
 * owner then stays chosen.
 */
function usePublicAgentEntry(enabled: boolean): boolean {
  const { state, edit, isDraftLoaded, setPublicAgent } = useNewAgentForm();
  const location = useLocation();
  const navigate = useNavigate();
  const target =
    enabled && !edit ? publicAgentTargetOf(location.state) : undefined;
  // Keyed on contents: the state is read afresh each render.
  const targetKey = target ? JSON.stringify(target) : '';
  const isTaken =
    target !== undefined &&
    state.publicAgent?.namespace === target.namespace &&
    state.publicAgent?.installation === target.installation;
  const { pathname, search } = location;
  useEffect(() => {
    if (targetKey && isDraftLoaded) {
      setPublicAgent(JSON.parse(targetKey));
    }
  }, [targetKey, isDraftLoaded, setPublicAgent]);
  useEffect(() => {
    if (isTaken) {
      navigate(`${pathname}${search}`, { replace: true, state: null });
    }
  }, [isTaken, navigate, pathname, search]);
  return target !== undefined;
}

/**
 * A step of the create wizard, once the form is what it was: the kept draft
 * has been looked for, and a restored tenant has been checked against the
 * tenants the person may create in.
 *
 * Without the wait, a reload on a later step would meet an empty form, or one
 * whose owner is still being read, and be sent back to Details. The
 * tenant choices are agent-manager's answer, not part of the draft; a reload
 * on Skills, Tools or Review reads them here, so `setTenantChoices` settles
 * the tenant there too: a tenant no longer allowed is replaced, and a draft
 * without one gets the default place. Where agent-manager does not answer, a
 * restored tenant stands and the create call gets agent-manager's own answer;
 * a draft without one is incomplete and goes back to Details, which says why.
 *
 * Every step also starts the form's reads for its likely environment
 * (`useWarmNewAgentForm`), so a direct link or a reload does not wait for
 * the environment to be picked before `get_info` is asked.
 */
export function NewAgentStep({
  details = false,
  children,
}: {
  /**
   * The Details step: it reads the tenant choices itself and shows its own
   * field while they load, so it waits only for a restored tenant's check.
   */
  details?: boolean;
  children: ReactNode;
}) {
  const { state, edit, isDraftLoaded } = useNewAgentForm();
  useWarmNewAgentForm({ enabled: !edit });
  const { isPending } = useTenantChoicesSync();
  const takingPublicAgent = usePublicAgentEntry(details);

  // A restored tenant is checked, and on a later step a draft without one
  // gets the default place (`setTenantChoices`), before the step decides
  // whether the form is complete: it is not while the tenant is unknown.
  // That includes the render that brings the answer, before the form has
  // taken it.
  const isCheckingTenant =
    isPending && (state.tenant !== undefined || !details);
  if (!isDraftLoaded || isCheckingTenant || takingPublicAgent) {
    return <LoadingIndicator label="Loading your draft…" />;
  }
  return <>{children}</>;
}

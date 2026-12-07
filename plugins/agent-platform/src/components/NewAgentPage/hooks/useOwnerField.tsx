import { useId, useMemo, useState, type ReactNode } from 'react';
import { useRouteRef } from '@backstage/frontend-plugin-api';
import { Alert, Button, Flex, Select, Text } from '@backstage/ui';
import {
  ExternalLink,
  searchableIf,
  useGroupFieldError,
  useSelectFieldError,
} from '@giantswarm/backstage-plugin-ui-react';

import { useAgentManagerInfo } from '../../../hooks/useAgentManager';
import {
  useNamespaceModelStates,
  type NamespaceModelState,
} from '../../../hooks/useNamespaceModelStates';
import { newModelRouteRef } from '../../../routes';
import { listOf } from '../../../lib/listOf';
import {
  CREATE_AGENTS_ROLE_REASON,
  createAgentsBlockedIn,
  ORGANIZATIONS_CAPABILITY,
  organizationTenantChoices,
} from '../../../lib/organizations';
import {
  ACCESS_GRANT_HINT,
  OWNER_LABEL,
  ownerDisplayOf,
} from '../../../lib/tenants';
import {
  agentOwnerChoices,
  heldOwnerOf,
  isPickableOwner,
  type AgentOwnerChoice,
  type PublicAgentPlace,
} from '../../../lib/agentOwners';
import {
  visibilitiesOf,
  visibilityOf,
  type Visibility,
} from '../../../lib/owners';
import {
  publicOwnerName,
  type PublicAgentTarget,
  type PublicOwner,
} from '../../../lib/publicNamespaces';
import type { ListedOrganization } from '../../../lib/organizations';
import { useNewAgentForm } from '../../NewAgentFormProvider';
import { LabelledField } from '../../LabelledField';
import { areChangesOff } from '../../OrganizationPage/OrganizationStatusAlert';
import { PublicBadge } from '../../PublicBadge';
import { useOrganizationDirectory } from '../../OrganizationDirectoryProvider';
import { VisibilityField } from '../../VisibilityField';

/** Owner's description where the platform or another namespace may own it. */
const DESCRIPTION =
  'An agent belongs to its owner: the platform or one organization, whose editors change it.';

/** Owner's description where the choices are the person's organizations. */
const ORGANIZATION_DESCRIPTION =
  'An agent belongs to one of the organizations you are in, whose editors change it.';

/** The field when the owner is an organization's public namespace. */
const PUBLIC_DESCRIPTION =
  'A public agent of the organization: every person on the environment finds it and runs it as themselves, and its admins change it.';

/**
 * Who can add a person to an organization, when agent-manager's answer does
 * not say it (`list_organizations`' `none`).
 */
const NO_ORGANIZATION_HINT =
  'An admin of an organization adds you, or someone with the agent-platform:organizations-admin role creates one with you as its first admin.';

/**
 * Why an organization's Public is held back, by its public namespace's
 * models: only one known to hold a model is picked.
 */
function publicHeldReason(
  owner: string,
  models: Exclude<NamespaceModelState, 'ready'>,
): string {
  switch (models) {
    case 'none':
      return `${owner} has no public model yet: public agents run on one.`;
    case 'reading':
      return `Reading ${owner}’s public models…`;
    default:
      return `Could not read ${owner}’s public models.`;
  }
}

/**
 * The organizations whose public namespace the person may create agents in:
 * those they belong to whose public namespace agent-manager lists among the
 * places the person may create in (`get_info`'s `namespaces.managed`, an
 * access review as the person): today the organization's admins. Not one
 * on Pending erase or Erasing, whose changes are off.
 */
export function publicOwnersOf(
  organizations: readonly ListedOrganization[],
  managed: readonly string[] | undefined,
): (ListedOrganization & { publicNamespace: string })[] {
  return organizations.filter(
    (
      organization,
    ): organization is ListedOrganization & {
      publicNamespace: string;
    } =>
      organization.permissions.member &&
      !areChangesOff(organization) &&
      Boolean(organization.publicNamespace) &&
      (managed ?? []).includes(organization.publicNamespace ?? ''),
  );
}

/** Which of a field's problems shows now: `useFieldValidation`'s `errorFor`. */
export type TenantErrorFor = (
  field: 'tenant',
  problem: string | undefined,
) => string | undefined;

export type OwnerFieldOptions = {
  /**
   * Decides when the field's problem shows (the `forms` skill). None shows
   * without.
   */
  errorFor?: TenantErrorFor;
};

const quiet: TenantErrorFor = () => undefined;

/** No namespaces, one array for every render. */
const NONE: string[] = [];

export type OwnerField = {
  /**
   * Whether the field is a choice (or says why there is none), which puts it
   * and Environment in the main form; otherwise a line, or nothing.
   */
  inMain: boolean;
  /** The sole tenant's namespace, when the field is a line. */
  sole?: string;
  /** The field itself, for the page to put directly after Environment. */
  field: ReactNode;
};

/**
 * Who a new agent belongs to, its Owner, and for an organization its
 * Visibility, asked apart as New model asks them. Owner lists the platform,
 * the organizations by display name and other namespaces on the picked
 * environment in which the person may create agents, as agent-manager
 * answers it for them (`get_info`'s `namespaces.managed`, checked per
 * namespace with a `SelfSubjectAccessReview`; where it serves the
 * organization tools, the organizations the person belongs to). Never a
 * namespace typed by hand. Visibility, Organization preselected, sends an
 * organization's agent to its organization namespace or its public one
 * (its admins only, and only where it holds a model to run on); it shows
 * wherever some owner offers Public, off with the reason for an owner that
 * is no organization.
 *
 * The only owner, with no Visibility to choose, is picked and stated in a
 * line, for the page to put under More options. Renders nothing until an
 * environment is picked and agent-manager has answered, or while editing,
 * where the agent stays where it is.
 *
 * A hook rather than a component for the reason `useEnvironmentField` is
 * one: the page mounts it once, and places its field with Environment's.
 */
export function useOwnerField({
  errorFor = quiet,
}: OwnerFieldOptions = {}): OwnerField {
  const { state, edit, fieldErrors, selectTenant, setPublicAgent } =
    useNewAgentForm();
  const installation = edit ? undefined : state.installation;
  // For Check again only: the form takes the answer itself
  // (`useTenantChoicesSync`, mounted by every step).
  const { info, canRead, refetch } = useAgentManagerInfo(installation);
  const {
    directory,
    organizationsOf,
    failureOf,
    recheck,
    platformNamespaceOf,
  } = useOrganizationDirectory();
  // The platform's namespace on the form's installation, as its `get_info`
  // names it.
  const platform = platformNamespaceOf(state.installation ?? '');
  // Where agent-manager serves the organization tools, the choices are the
  // organizations the person belongs to (`useTenantChoicesSync`).
  const byOrganization =
    info?.capabilities?.[ORGANIZATIONS_CAPABILITY] === true;
  const mine =
    byOrganization && installation ? organizationsOf(installation) : undefined;
  const description = byOrganization ? ORGANIZATION_DESCRIPTION : DESCRIPTION;
  // The public namespaces the person may create agents in, each its
  // organization's Public.
  const publicOwners = useMemo(
    () =>
      byOrganization && mine
        ? publicOwnersOf(mine.organizations, info?.namespaces?.managed)
        : [],
    [byOrganization, mine, info?.namespaces?.managed],
  );
  const publicNamespaces = useMemo(
    () => publicOwners.map(organization => organization.publicNamespace),
    [publicOwners],
  );
  // A public namespace not known to hold a model is held back: an agent
  // there may have nothing to run on.
  const modelStates = useNamespaceModelStates(installation, publicNamespaces);
  // The visibility the person last chose, kept over a change of owner as
  // New model keeps it.
  const [chosenVisibility, setChosenVisibility] = useState<Visibility>();
  const publicNoteId = useId();
  // The places as the form holds them, so the field never shows a pick the
  // form does not hold. While Public is picked, the public namespace alone.
  const managed = state.tenantChoices;
  // The organizations the person belongs to but may not create agents in:
  // shown disabled, with the reason.
  const blocked = state.tenantChoicesBlocked ?? NONE;
  // A held organization the person may not create agents in, as a draft
  // brought it back: its problem shows at once, not only after Continue,
  // since nothing the person did put it there.
  const heldBlocked =
    state.tenant !== undefined && blocked.includes(state.tenant);
  const heldBlockedError = useSelectFieldError(
    heldBlocked ? fieldErrors.tenant : undefined,
  );
  // The line under the picker that names them, which describes it.
  const blockedNoteId = useId();
  // `get_info` failed, or there is no muster plugin to ask, which the
  // Environment field explains (no Check again then: there is nothing to
  // read again).
  const failed = state.tenantChoicesUnread === 'failed';

  // An agent of an organization's public namespace.
  const publicAgent =
    installation && state.publicAgent?.installation === installation
      ? state.publicAgent
      : undefined;

  // The owners: where agent-manager serves the organization tools, the
  // person's organizations as the directory lists them (the form's choices
  // are the public namespace alone while Public is picked); elsewhere the
  // form's choices.
  const owners = useMemo(() => {
    let choices: readonly string[] = managed ?? NONE;
    let notChoices: readonly string[] = blocked;
    if (byOrganization && mine) {
      const memberships = organizationTenantChoices(mine);
      choices = memberships.choices;
      notChoices = memberships.blocked;
    } else if (publicAgent) {
      choices = NONE;
    }
    const places: PublicAgentPlace[] = publicOwners.map(organization => ({
      organization: organization.name,
      label: publicOwnerName(ownerOfListed(organization)),
      namespace: organization.namespace,
      publicNamespace: organization.publicNamespace,
      models: modelStates.get(organization.publicNamespace) ?? 'reading',
    }));
    return agentOwnerChoices({
      choices,
      blocked: notChoices,
      publicPlaces: places,
      directory,
      platform,
      keepPublic: publicAgent?.namespace,
    });
  }, [
    managed,
    blocked,
    byOrganization,
    mine,
    publicAgent,
    publicOwners,
    modelStates,
    directory,
    platform,
  ]);

  // A blocked Continue's problem: while there is nothing to pick from yet,
  // or where there is nothing the person may pick. Once there is, one is
  // always picked, so the choice itself has none.
  const blockError = useGroupFieldError(
    !managed || managed.length === 0
      ? errorFor('tenant', fieldErrors.tenant)
      : undefined,
  );
  // The group takes the focus itself where it holds no control (`forms`
  // skill: a blocked Continue focuses the first invalid field), and reads
  // its message to a screen reader then.
  const blockGroup = (children: ReactNode, focusable: boolean) => (
    <div
      aria-label={OWNER_LABEL}
      {...blockError.groupProps}
      // Only while it is in error and holds no control: the invalid field a
      // blocked Continue must focus has nothing else to take it, and
      // `focusFirstInvalidField` takes no `tabIndex` -1.
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={focusable && blockError.message ? 0 : undefined}
    >
      {children}
    </div>
  );

  if (!installation) {
    return { inMain: false, field: null };
  }

  const isOffered = (target: PublicAgentTarget) =>
    publicOwners.some(
      organization => organization.publicNamespace === target.namespace,
    );
  // One the person may not create in, as a draft brought it back, or one the
  // directory does not list yet: that place alone, said with the Public
  // badge, with its refusal, and a way back to the person's organizations.
  if (
    publicAgent &&
    managed &&
    (managed.length === 0 || !isOffered(publicAgent))
  ) {
    const listed = mine?.organizations.find(
      organization => organization.name === publicAgent.organization,
    );
    const owner: PublicOwner = {
      organization: publicAgent.organization,
      ...(listed?.displayName ? { displayName: listed.displayName } : {}),
      member: listed?.permissions.member === true,
    };
    const name = publicOwnerName(owner);
    const chooseAnother = (
      <div>
        <Button
          size="small"
          variant="tertiary"
          onPress={() => setPublicAgent(undefined)}
        >
          Choose another owner
        </Button>
      </div>
    );
    return {
      inMain: true,
      field: (
        <LabelledField label={OWNER_LABEL} description={PUBLIC_DESCRIPTION}>
          {managed.length === 0 ? (
            // Refused: a blocked Continue focuses the group and reads why.
            blockGroup(
              <Flex direction="column" gap="2">
                <Alert
                  status="warning"
                  title={`You may not create public agents for ${name}`}
                  description={`Only ${name}'s admins create its public agents.`}
                />
                {blockError.message}
              </Flex>,
              true,
            )
          ) : (
            <Text as="p">
              <strong>{name}</strong>, shared with everyone on {installation}{' '}
              <PublicBadge owner={owner} />
            </Text>
          )}
          {chooseAnother}
        </LabelledField>
      ),
    };
  }

  if (!managed) {
    // Still reading, or agent-manager did not answer (or answered without
    // a list, where no owner is asked for). Nothing, rather than a line that
    // would vanish a moment later in the common single-place case, until a
    // blocked Continue asks for the owner: then the field says why there is
    // none yet, and offers to read it again where it failed.
    if (!blockError.message) {
      return { inMain: false, field: null };
    }
    const offersRetry = failed && canRead;
    return {
      inMain: true,
      field: (
        <LabelledField label={OWNER_LABEL} description={description}>
          {blockGroup(
            <>
              {blockError.message}
              {offersRetry && (
                <Button
                  size="small"
                  variant="secondary"
                  onPress={() =>
                    // The read that failed: the organizations the person
                    // belongs to, or `get_info` itself.
                    byOrganization && installation && failureOf(installation)
                      ? recheck(installation)
                      : refetch()
                  }
                >
                  Check again
                </Button>
              )}
            </>,
            !offersRetry,
          )}
        </LabelledField>
      ),
    };
  }

  const pickable = owners.filter(isPickableOwner);
  if (pickable.length === 0) {
    let nowhere: ReactNode;
    if (blocked.length > 0) {
      // Organizations, but none to create agents in: no picker of disabled
      // options, a plain statement instead.
      nowhere = (
        <Alert
          status="warning"
          title={`You may not create agents in your organizations on ${installation}`}
          description={`You belong to ${listOf(
            blocked.map(namespace =>
              ownerDisplayOf(namespace, directory, platform),
            ),
          )}, where you may use agents but not create them. Creating agents needs the editor role in an organization, which its admins can give you.`}
        />
      );
    } else if (byOrganization) {
      nowhere = (
        <Alert
          status="warning"
          title={`You belong to no organization on ${installation}`}
          description={capitalize(mine?.none ?? NO_ORGANIZATION_HINT)}
        />
      );
    } else {
      nowhere = (
        <Alert
          status="warning"
          title="You may not create agents here"
          description={`On ${installation}, you may create agents neither for the platform nor for an organization. ${ACCESS_GRANT_HINT}`}
        />
      );
    }
    return {
      inMain: true,
      field: (
        <LabelledField label={OWNER_LABEL} description={description}>
          {blockGroup(
            <Flex direction="column" gap="2">
              {nowhere}
              {blockError.message}
            </Flex>,
            true,
          )}
        </LabelledField>
      ),
    };
  }

  const offersVisibility = owners.some(
    owner => owner.publicNamespace || owner.heldPublic,
  );
  const held = heldOwnerOf(owners, state.tenant, publicAgent?.namespace);

  if (owners.length === 1 && !offersVisibility && managed.length === 1) {
    // Nothing to choose: a line says who owns it.
    return {
      inMain: false,
      sole: managed[0],
      field: (
        <Text as="p" variant="body-small" color="secondary">
          {OWNER_LABEL}: <strong>{owners[0].label}</strong>,{' '}
          {byOrganization
            ? `the only organization you belong to on ${installation}.`
            : `the only one you may create agents for on ${installation}.`}
        </Text>
      ),
    };
  }

  // Picks `owner` with `visibility`: its public namespace, or its own.
  const pick = (
    owner: AgentOwnerChoice,
    visibility: Visibility | undefined,
  ) => {
    if (
      visibility === 'public' &&
      owner.publicNamespace &&
      owner.organization
    ) {
      setPublicAgent({
        installation,
        organization: owner.organization,
        namespace: owner.publicNamespace,
      });
      return;
    }
    if (!owner.namespace) {
      return;
    }
    if (publicAgent) {
      setPublicAgent(undefined);
    }
    selectTenant(owner.namespace);
  };

  // Organizations the person may not create agents in at all, named under
  // the list: a keyboard skips the disabled options, and their reason.
  const unpickable = owners.filter(owner => !isPickableOwner(owner));
  const blockedOwners = unpickable.filter(owner => owner.blockedNamespace);
  const blockedNote =
    blockedOwners.length > 0 ? (
      <Text as="p" id={blockedNoteId} variant="body-small" color="secondary">
        {createAgentsBlockedIn(blockedOwners.map(owner => owner.label))}
      </Text>
    ) : null;

  const ownerField =
    owners.length > 1 ? (
      <Flex direction="column" gap="1">
        <Select
          label={OWNER_LABEL}
          description={description}
          {...heldBlockedError.selectProps}
          aria-describedby={
            heldBlockedError.selectProps['aria-describedby'] ??
            (blockedNote ? blockedNoteId : undefined)
          }
          isRequired
          searchable={searchableIf(owners)}
          options={owners.map(owner => ({
            id: owner.id,
            label: owner.label,
            // Shown, not picked: the reason is the option's description,
            // so it is read with it, not told by its colour alone.
            ...(isPickableOwner(owner)
              ? {}
              : {
                  disabled: true,
                  description: owner.blockedNamespace
                    ? CREATE_AGENTS_ROLE_REASON
                    : publicHeldReason(
                        owner.label,
                        owner.heldPublic?.models ?? 'none',
                      ),
                }),
          }))}
          selectedKey={held?.owner.id ?? null}
          onSelectionChange={key => {
            const owner = owners.find(choice => choice.id === key);
            if (owner) {
              pick(owner, visibilityOf(owner, chosenVisibility));
            }
          }}
        />
        {heldBlockedError.message ?? blockedNote}
      </Flex>
    ) : (
      <LabelledField label={OWNER_LABEL} description={description}>
        <Text as="p">
          <strong>{owners[0].label}</strong>
        </Text>
      </LabelledField>
    );

  const visibilityOwner = held?.owner ?? pickable[0];
  const heldPublic = visibilityOwner.heldPublic;
  const visibilityField = offersVisibility ? (
    <VisibilityField
      subject="agent"
      installation={installation}
      owner={visibilityOwner}
      offered={visibilitiesOf(visibilityOwner)}
      value={held?.visibility ?? visibilityOf(visibilityOwner, undefined)}
      onChange={visibility => {
        setChosenVisibility(visibility);
        pick(visibilityOwner, visibility);
      }}
      publicHeldReason={
        heldPublic
          ? publicHeldReason(visibilityOwner.label, heldPublic.models)
          : undefined
      }
      publicNote={
        heldPublic?.models === 'none' ? (
          <Text id={publicNoteId} variant="body-small" color="secondary">
            <AddPublicModelLink />
          </Text>
        ) : undefined
      }
    />
  ) : null;

  return {
    inMain: true,
    field: (
      <Flex direction="column" gap="4">
        {ownerField}
        {visibilityField}
      </Flex>
    ),
  };
}

/**
 * The way to New model, under Visibility where an organization's Public is
 * held back for want of a public model: its own component, so the field
 * resolves the route only where it shows it.
 */
function AddPublicModelLink() {
  const newModelLink = useRouteRef(newModelRouteRef);
  return newModelLink ? (
    <>
      <ExternalLink href={newModelLink()}>Add a public model</ExternalLink>{' '}
      first.
    </>
  ) : null;
}

/** A listed organization as the Public badge names it. */
function ownerOfListed(organization: ListedOrganization): PublicOwner {
  return {
    organization: organization.name,
    ...(organization.displayName
      ? { displayName: organization.displayName }
      : {}),
    member: organization.permissions.member,
  };
}

/** `text` with its first letter capitalized, as a sentence starts. */
function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

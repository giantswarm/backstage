import { useId, useMemo, type ReactNode } from 'react';
import { useRouteRef } from '@backstage/frontend-plugin-api';
import {
  Alert,
  Button,
  Flex,
  Radio,
  RadioGroup,
  Select,
  Text,
} from '@backstage/ui';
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
} from '../../../lib/organizations';
import {
  ACCESS_GRANT_HINT,
  OWNER_LABEL,
  ownerOf,
  TENANT_KIND_LABELS,
  tenantGroups,
  tenantKindOf,
  type TenantKind,
} from '../../../lib/tenants';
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

const DESCRIPTION = 'Who can use the agent, and whose editors can change it.';

/** The field when the owner is an organization's public namespace. */
const PUBLIC_DESCRIPTION =
  'A public agent of the organization: every person on the environment finds it and runs it as themselves, and its admins change it.';

/** The field where the choices are the person's organizations. */
const ORGANIZATION_LABEL = 'Organization';
const ORGANIZATION_DESCRIPTION =
  'Only the organizations you belong to. Its members use the agent, and its editors can change it.';

/**
 * Who can add a person to an organization, when agent-manager's answer does
 * not say it (`list_organizations`' `none`).
 */
const NO_ORGANIZATION_HINT =
  'An admin of an organization adds you, or someone with the agent-platform:organizations-admin role creates one with you as its first admin.';

/** What each kind means, after its label on the radio. */
const KIND_EXPLANATIONS: Record<TenantKind, string> = {
  platform: 'the platform’s agents, for everyone',
  organization: 'one organization’s agents, for its people',
  namespace: 'the agents of a namespace that is no organization',
};

/** The Public owner, beside Organization. */
const PUBLIC_KIND_LABEL = 'Public';

/** The two places an admin of an organization creates in, as radios. */
type OrganizationPlace = 'organization' | 'public';

/**
 * Why a public owner is held back, by its public namespace's models: only
 * one known to hold a model is picked.
 */
const PUBLIC_MODEL_REASONS: Record<
  Exclude<NamespaceModelState, 'ready'>,
  string
> = {
  none: 'No public model yet: public agents run on one. Add it first.',
  reading: 'Reading its public models…',
  failed: 'Could not read its public models.',
};

/** A public owner's option, disabled with its reason unless it is ready. */
function heldBackOf(state: NamespaceModelState): {
  disabled?: true;
  description?: string;
} {
  return state === 'ready'
    ? {}
    : { disabled: true, description: PUBLIC_MODEL_REASONS[state] };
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

/** No blocked organizations, one array for every render. */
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
 * Who a new agent belongs to, its owner: the platform, an organization, or
 * another namespace on the picked environment in which the person may create
 * agents, as agent-manager answers it for them (`get_info`'s
 * `namespaces.managed`, checked per namespace with a
 * `SelfSubjectAccessReview`). Never a namespace typed by hand.
 *
 * Where several kinds are offered, the person chooses one in a radio group,
 * Platform first and preselected: the platform is no organization, so the
 * either/or stays in sight. Organization (or Other namespace) then offers its
 * namespaces by plain name in a dropdown below, one always picked
 * (`selectTenantKind`). A single kind with several namespaces is the dropdown
 * alone, its first picked. The only place is picked and stated in a line,
 * for the page to put under More options. Renders nothing until an
 * environment is picked and agent-manager has answered, or while editing,
 * where the agent stays where it is.
 *
 * A hook rather than a component for the reason `useEnvironmentField` is
 * one: the page mounts it once, and places its field with Environment's.
 */
export function useOwnerField({
  errorFor = quiet,
}: OwnerFieldOptions = {}): OwnerField {
  const {
    state,
    edit,
    fieldErrors,
    selectTenant,
    selectTenantKind,
    setPublicAgent,
  } = useNewAgentForm();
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
  // names it: the Platform choice.
  const platform = platformNamespaceOf(state.installation ?? '');
  // Where agent-manager serves the organization tools, the choices are the
  // organizations the person belongs to (`useTenantChoicesSync`), and the
  // field is named for them.
  const byOrganization =
    info?.capabilities?.[ORGANIZATIONS_CAPABILITY] === true;
  const mine =
    byOrganization && installation ? organizationsOf(installation) : undefined;
  const label = byOrganization ? ORGANIZATION_LABEL : OWNER_LABEL;
  const description = byOrganization ? ORGANIZATION_DESCRIPTION : DESCRIPTION;
  // The public namespaces the person may create agents in, offered as the
  // Public owner beside Organization.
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
  const modelStateOf = (namespace: string): NamespaceModelState =>
    modelStates.get(namespace) ?? 'reading';
  const publicNoteId = useId();
  const readingNoteId = useId();
  // The places as the form holds them, so the field never shows a pick the
  // form does not hold.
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
      aria-label={label}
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

  // An agent of an organization's public namespace.
  const publicAgent =
    state.publicAgent?.installation === installation
      ? state.publicAgent
      : undefined;
  const offersPublic = publicOwners.length > 0;
  const targetOf = (
    organization: (typeof publicOwners)[number],
  ): PublicAgentTarget => ({
    installation,
    organization: organization.name,
    namespace: organization.publicNamespace,
  });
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
    (managed.length === 0 || !offersPublic || !isOffered(publicAgent))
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
        <LabelledField label={label} description={PUBLIC_DESCRIPTION}>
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
  // Organization or Public, for an admin of an organization with a public
  // namespace: the organizations as the field offers them otherwise, or the
  // public namespaces by their organization's name. One with no model yet
  // is shown, not picked, and the line under the list says where to add it;
  // one whose models are still being read is held back until they are.
  const publicOrOrganization = () => {
    const place: OrganizationPlace = publicAgent ? 'public' : 'organization';
    const ready = publicOwners.filter(
      organization => modelStateOf(organization.publicNamespace) === 'ready',
    );
    const held = publicOwners.filter(
      organization => modelStateOf(organization.publicNamespace) === 'none',
    );
    const reading = publicOwners.some(
      organization => modelStateOf(organization.publicNamespace) === 'reading',
    );
    const organizationChoices = publicAgent
      ? []
      : [...(managed ?? []), ...blocked];
    const heldNote =
      held.length > 0 ? (
        <Text id={publicNoteId} variant="body-small" color="secondary">
          {`${listOf(
            held.map(organization =>
              publicOwnerName(ownerOfListed(organization)),
            ),
          )} ${held.length === 1 ? 'has' : 'have'} no public model yet: public agents run on one.`}
          <AddPublicModelLink />
        </Text>
      ) : null;
    // Public waits for a public namespace known to hold a model, and says so
    // while their models are read.
    const readingNote =
      ready.length === 0 && reading && !publicAgent ? (
        <Text id={readingNoteId} variant="body-small" color="secondary">
          Reading the public models…
        </Text>
      ) : null;
    const publicNoteIds =
      [heldNote && publicNoteId, readingNote && readingNoteId]
        .filter(Boolean)
        .join(' ') || undefined;
    const organizationSelect =
      organizationChoices.length > 0 ? (
        <Select
          aria-label={TENANT_KIND_LABELS.organization}
          {...heldBlockedError.selectProps}
          aria-describedby={
            heldBlockedError.selectProps['aria-describedby'] ??
            (blocked.length > 0 ? blockedNoteId : undefined)
          }
          isRequired
          searchable={searchableIf(organizationChoices)}
          options={organizationChoices.map(namespace => ({
            id: namespace,
            label: ownerOf(namespace, directory, platform),
            ...(blocked.includes(namespace)
              ? { disabled: true, description: CREATE_AGENTS_ROLE_REASON }
              : {}),
          }))}
          selectedKey={
            state.tenant && organizationChoices.includes(state.tenant)
              ? state.tenant
              : null
          }
          onSelectionChange={key => {
            if (key) {
              selectTenant(String(key));
            }
          }}
        />
      ) : null;
    const blockedNote =
      !publicAgent && blocked.length > 0 ? (
        <Text as="p" id={blockedNoteId} variant="body-small" color="secondary">
          {createAgentsBlockedIn(
            blocked.map(namespace => ownerOf(namespace, directory, platform)),
          )}
        </Text>
      ) : null;
    const publicSelect = (
      <Select
        aria-label={PUBLIC_KIND_LABEL}
        aria-describedby={publicNoteIds}
        isRequired
        searchable={searchableIf(publicOwners)}
        options={publicOwners.map(organization => ({
          id: organization.publicNamespace,
          label: publicOwnerName(ownerOfListed(organization)),
          ...heldBackOf(modelStateOf(organization.publicNamespace)),
        }))}
        selectedKey={publicAgent?.namespace ?? null}
        onSelectionChange={key => {
          const picked = publicOwners.find(
            organization => organization.publicNamespace === key,
          );
          if (picked) {
            setPublicAgent(targetOf(picked));
          }
        }}
      />
    );
    return (
      <Flex direction="column" gap="2">
        <RadioGroup
          label={label}
          description={publicAgent ? PUBLIC_DESCRIPTION : description}
          isRequired
          value={place}
          onChange={value => {
            if (value === 'public') {
              if (ready[0]) {
                setPublicAgent(targetOf(ready[0]));
              }
            } else {
              setPublicAgent(undefined);
            }
          }}
        >
          <Radio value="organization">
            {TENANT_KIND_LABELS.organization} — {KIND_EXPLANATIONS.organization}
          </Radio>
          <Radio
            value="public"
            isDisabled={ready.length === 0 && !publicAgent}
            aria-describedby={publicNoteIds}
          >
            {PUBLIC_KIND_LABEL} — an organization’s agents, for everyone on{' '}
            {installation}
          </Radio>
        </RadioGroup>
        {publicAgent ? (
          publicSelect
        ) : (
          <Flex direction="column" gap="1">
            {organizationSelect ??
              // No organizations to pick from yet: a blocked Continue
              // focuses the group and reads why.
              (blockError.message && blockGroup(blockError.message, true))}
            {heldBlockedError.message ?? blockedNote}
          </Flex>
        )}
        {readingNote}
        {heldNote}
      </Flex>
    );
  };

  if (offersPublic) {
    return {
      inMain: true,
      field: publicOrOrganization(),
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
        <LabelledField label={label} description={description}>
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

  if (managed.length === 0) {
    let nowhere: ReactNode;
    if (blocked.length > 0) {
      // Organizations, but none to create agents in: no picker of disabled
      // options, a plain statement instead.
      nowhere = (
        <Alert
          status="warning"
          title={`You may not create agents in your organizations on ${installation}`}
          description={`You belong to ${listOf(
            blocked.map(namespace => ownerOf(namespace, directory, platform)),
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
        <LabelledField label={label} description={description}>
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

  if (managed.length === 1 && blocked.length === 0) {
    // Nothing to choose: a line says who owns it.
    return {
      inMain: false,
      sole: managed[0],
      field: (
        <Text as="p" variant="body-small" color="secondary">
          {label}: <strong>{ownerOf(managed[0], directory, platform)}</strong>,{' '}
          {byOrganization
            ? `the only organization you belong to on ${installation}.`
            : `the only one you may create agents for on ${installation}.`}
        </Text>
      ),
    };
  }

  // The kinds offered are those of the choices; the blocked organizations
  // only join the Organization dropdown, after the ones the person may pick.
  const { kinds, byKind } = tenantGroups(managed, directory, platform);
  const offersKind = kinds.length > 1;
  // One is always picked once there are choices (`setTenantChoices`).
  const pickedKind = state.tenant
    ? tenantKindOf(state.tenant, directory, platform)
    : kinds[0];
  // The kind whose dropdown shows: the one chosen, or the only one.
  const dropdownKind = offersKind ? pickedKind : kinds[0];
  const dropdownChoices =
    dropdownKind === 'organization'
      ? [...byKind.organization, ...blocked]
      : byKind[dropdownKind];
  const showsBlockedNote =
    dropdownKind === 'organization' && blocked.length > 0;

  const dropdown =
    dropdownKind === 'platform' ? null : (
      <Flex direction="column" gap="1">
        <Select
          // Labelled by the radio it belongs to, or as the field where it is
          // the field.
          {...(offersKind
            ? { 'aria-label': TENANT_KIND_LABELS[dropdownKind] }
            : { label, description })}
          {...heldBlockedError.selectProps}
          aria-describedby={
            heldBlockedError.selectProps['aria-describedby'] ??
            (showsBlockedNote ? blockedNoteId : undefined)
          }
          isRequired
          searchable={searchableIf(dropdownChoices)}
          options={dropdownChoices.map(namespace => {
            const isBlocked = blocked.includes(namespace);
            return {
              id: namespace,
              // Under Other namespace, the namespace's own name.
              label:
                dropdownKind === 'namespace'
                  ? namespace
                  : ownerOf(namespace, directory, platform),
              // Shown, not picked: the reason is the option's description,
              // so it is read with it, not told by its colour alone.
              ...(isBlocked
                ? { disabled: true, description: CREATE_AGENTS_ROLE_REASON }
                : {}),
            };
          })}
          selectedKey={
            state.tenant && dropdownChoices.includes(state.tenant)
              ? state.tenant
              : null
          }
          onSelectionChange={key => {
            if (key) {
              selectTenant(String(key));
            }
          }}
        />
        {heldBlockedError.message ??
          (showsBlockedNote ? (
            // In sight without opening the list: a keyboard skips the
            // disabled options, and their reason with them.
            <Text
              as="p"
              id={blockedNoteId}
              variant="body-small"
              color="secondary"
            >
              {createAgentsBlockedIn(
                blocked.map(namespace =>
                  ownerOf(namespace, directory, platform),
                ),
              )}
            </Text>
          ) : null)}
      </Flex>
    );

  if (!offersKind) {
    return { inMain: true, field: dropdown };
  }

  return {
    inMain: true,
    field: (
      <Flex direction="column" gap="2">
        <RadioGroup
          label={label}
          description={description}
          isRequired
          value={pickedKind}
          onChange={value => selectTenantKind(value as TenantKind)}
        >
          {kinds.map(kind => (
            <Radio key={kind} value={kind}>
              {TENANT_KIND_LABELS[kind]} — {KIND_EXPLANATIONS[kind]}
            </Radio>
          ))}
        </RadioGroup>
        {dropdown}
      </Flex>
    ),
  };
}

/**
 * The way to New model, after the line that holds a public owner back: its
 * own component, so the field resolves the route only where it shows it.
 */
function AddPublicModelLink() {
  const newModelLink = useRouteRef(newModelRouteRef);
  return newModelLink ? (
    <>
      {' '}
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

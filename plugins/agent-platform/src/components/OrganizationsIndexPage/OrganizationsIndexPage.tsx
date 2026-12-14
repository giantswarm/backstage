import { useCallback, useEffect, useState } from 'react';
import { useRouteRef } from '@backstage/frontend-plugin-api';
import { Alert, Button, Flex, Link, Text } from '@backstage/ui';
import {
  countNoun,
  EmptyStateCard,
  joinNames,
  ShellPage,
  ShellPageFactsSkeleton,
} from '@giantswarm/backstage-plugin-ui-react';
import { useConnectorLabel } from '@giantswarm/backstage-plugin-muster-react';
import { useSelfSubjectAccessReview } from '@giantswarm/backstage-plugin-kubernetes-react';

import { AGENT_MANAGER_SERVER } from '../../lib/agentManager';
import {
  isOrganizationReady,
  memberOrganizations,
} from '../../lib/organizations';
import { CreateOrganizationDialog } from '../CreateOrganizationDialog';
import { organizationDetailRouteRef } from '../../routes';
import {
  useOrganizationDirectory,
  type UncheckedInstallation,
} from '../OrganizationDirectoryProvider';
import {
  UncheckedInstallations,
  useConnectorsHref,
} from './UncheckedInstallations';
import {
  OrganizationsTable,
  type OrganizationRow,
} from '../OrganizationsTable';

/**
 * Who can add a person to an organization, when agent-manager's answer does
 * not say it (`list_organizations`' `none`).
 */
const NO_ORGANIZATION_HINT =
  'An admin of an organization adds you, or someone with the agent-platform:organizations-admin role creates one with you as its first admin.';

/** `text` with its first letter capitalized, as a sentence starts. */
function sentence(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * The organizations the signed-in person manages or belongs to, on every
 * installation whose agent-manager serves the organization tools, in one
 * table: the place everyone uses agents through. A person in none is told who can add them,
 * in agent-manager's words.
 */
export function OrganizationsIndexPage() {
  const {
    installations,
    listingError,
    uncheckedInstallations,
    noneChecked,
    turnedOffInstallations,
    organizationsOf,
    recheck,
    isLoading,
  } = useOrganizationDirectory();
  const detailRoute = useRouteRef(organizationDetailRouteRef);
  const frame = { documentTitle: 'Organizations' };
  const [creatable, setCreatable] = useState<Record<string, boolean>>({});
  const [creating, setCreating] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const onCreateAccess = useCallback(
    (installation: string, allowed: boolean) =>
      setCreatable(current =>
        current[installation] === allowed
          ? current
          : { ...current, [installation]: allowed },
      ),
    [],
  );

  // An installation whose check failed is shown once, in the disclosure:
  // never also as a section of its own, a stale answer included.
  const failed = new Set(
    uncheckedInstallations.map(entry => entry.installation),
  );
  const answered = installations.filter(
    installation =>
      !failed.has(installation) && Boolean(organizationsOf(installation)),
  );
  const nothingAnswered = answered.length === 0;
  const belongsNowhere =
    !isLoading &&
    !nothingAnswered &&
    answered.every(
      installation =>
        (organizationsOf(installation)?.organizations.length ?? 0) === 0,
    );
  const none = answered
    .map(installation => organizationsOf(installation)?.none)
    .find(Boolean);
  // By default, every organization but those agent-manager says the person
  // is not a member of (reached through cluster-wide rights), which one
  // switch shows. Access is the same either way. A person who is a member
  // of none sees the whole list.
  const listed = answered.map(installation => {
    const listing = organizationsOf(installation);
    const all = listing?.organizations ?? [];
    return {
      installation,
      all,
      own: listing ? memberOrganizations(listing) : all,
    };
  });
  const hidden = listed.reduce(
    (sum, entry) => sum + entry.all.length - entry.own.length,
    0,
  );
  const narrowed = hidden > 0 && listed.some(entry => entry.own.length > 0);
  const rows: OrganizationRow[] = listed.flatMap(
    ({ installation, all, own: mine }) =>
      (showAll || !narrowed ? all : mine).map(organization => ({
        id: `${installation}/${organization.name}`,
        installation,
        name: organization.name,
        label: organization.displayName || organization.name,
        href: detailRoute?.({ installation, name: organization.name }),
        notReady: !organization.deleting && !isOrganizationReady(organization),
        isAdmin: organization.permissions.updateOrganization,
      })),
  );
  // Where the person may create an `Organization`: only an installation
  // whose organizations could be read is offered.
  const createOn = answered.filter(installation => creatable[installation]);

  return (
    <ShellPage
      title="Organizations"
      {...frame}
      actions={
        createOn.length > 0 ? (
          <Button variant="primary" onPress={() => setCreating(true)}>
            Create organization
          </Button>
        ) : undefined
      }
    >
      {answered.map(installation => (
        <CreateAccessProbe
          key={installation}
          installation={installation}
          onAnswer={onCreateAccess}
        />
      ))}
      <CreateOrganizationDialog
        installations={createOn}
        isOpen={creating && createOn.length > 0}
        onOpenChange={setCreating}
      />
      {/* One tree for every state: the disclosure keeps whether it is open
          as installations answer. */}
      <Flex direction="column" gap="5">
        {listingError && (
          <Alert
            status="warning"
            title="Could not read the environments"
            description={listingError}
          />
        )}
        {!listingError && noneChecked && (
          <NoneCheckedAlert unchecked={uncheckedInstallations} />
        )}
        {/* The environments whose check failed sit behind one quiet,
            closed line above the organizations. */}
        <UncheckedInstallations
          unchecked={uncheckedInstallations}
          recheck={recheck}
        />
        {nothingAnswered && isLoading && <ShellPageFactsSkeleton />}
        {nothingAnswered &&
          !isLoading &&
          !listingError &&
          !noneChecked &&
          installations.length > 0 && (
            // An environment serves organizations, and the read of them
            // failed: not "not available". Where, and why, is in the list.
            <EmptyStateCard
              title="Your organizations could not be read"
              description="An environment serves organizations, but the portal could not read yours there. The list above says why, and what helps."
            />
          )}
        {nothingAnswered &&
          !isLoading &&
          !listingError &&
          !noneChecked &&
          installations.length === 0 && (
            <EmptyStateCard
              title="Organizations are not available here"
              description={[
                uncheckedInstallations.length === 0
                  ? "No environment's agent-manager serves organizations to this portal yet."
                  : 'No environment that answered serves organizations to this portal. The ones that could not be checked are listed above.',
                // Named nowhere: only that some are off, and where.
                turnedOffInstallations.length > 0 &&
                  'The environments you turned off in Profile and settings, Environments, are not checked.',
              ]
                .filter(Boolean)
                .join(' ')}
            />
          )}
        {belongsNowhere && (
          <EmptyStateCard
            title="You belong to no organization"
            description={sentence(none ?? NO_ORGANIZATION_HINT)}
          />
        )}
        {narrowed && (
          <Flex align="center" gap="2">
            <Text variant="body-small">
              {showAll
                ? `Including ${countNoun(hidden, 'organization')} you are not a member of.`
                : `${countNoun(hidden, 'organization')} you are not a member of ${hidden === 1 ? 'is' : 'are'} hidden.`}
            </Text>
            <Button variant="tertiary" onPress={() => setShowAll(!showAll)}>
              {showAll ? 'Show only yours' : 'Show all'}
            </Button>
          </Flex>
        )}
        {rows.length > 0 && <OrganizationsTable rows={rows} />}
      </Flex>
    </ShellPage>
  );
}

/**
 * Not one installation could be checked, so the page has nothing else to
 * show: one warning, saying where a sign-in would help when one would.
 */
function NoneCheckedAlert({
  unchecked,
}: {
  unchecked: UncheckedInstallation[];
}) {
  const connectorsHref = useConnectorsHref(
    unchecked.length === 1 ? unchecked[0].installation : undefined,
  );
  const musterSignIn = unchecked.some(entry => entry.reason === 'musterSignIn');
  const connectorSignIns = unchecked
    .filter(entry => entry.reason === 'connectorSignIn')
    .map(entry => entry.installation);
  // muster's own name for the connector, as the rows' sign-in says it.
  const connectorLabel = useConnectorLabel(
    connectorSignIns[0],
    AGENT_MANAGER_SERVER,
  );
  const where =
    unchecked.length === 1
      ? unchecked[0].installation
      : `any of ${countNoun(unchecked.length, 'environment')}`;
  return (
    <Alert
      status="warning"
      title="Could not check any environment for organizations"
      description={
        <Flex direction="column" gap="2">
          <Text variant="body-small">
            The portal could not check {where} for organizations.
            {musterSignIn &&
              ' Sign in to Muster for the environment you use on the Connectors page, then open the list below and check it again.'}
            {!musterSignIn &&
              connectorSignIns.length > 0 &&
              // Whether a sign-in to the connector helps, or a new sign-in
              // to the portal, is the row's to say: it knows how the
              // connector signs in.
              ` The portal has no valid sign-in to the ${connectorLabel} connector on ${joinNames(
                connectorSignIns,
              )}: open the list below to see what helps.`}
            {!musterSignIn &&
              connectorSignIns.length === 0 &&
              ' The list below says why for each one.'}
          </Text>
          {musterSignIn && connectorsHref && (
            <Link href={connectorsHref} variant="body-small">
              Open Connectors
            </Link>
          )}
        </Flex>
      }
    />
  );
}

/**
 * Asks, as the person, whether they may create an `Organization` on one
 * installation (`create`, cluster-wide: what `create_organization` checks
 * first), and passes the answer up: the page offers Create organization
 * only where it is yes. agent-manager still decides the create.
 */
function CreateAccessProbe({
  installation,
  onAnswer,
}: {
  installation: string;
  onAnswer: (installation: string, allowed: boolean) => void;
}) {
  const { allowed } = useSelfSubjectAccessReview(installation, {
    group: 'security.giantswarm.io',
    resource: 'organizations',
    verb: 'create',
  });
  useEffect(() => {
    onAnswer(installation, allowed);
  }, [installation, allowed, onAnswer]);
  return null;
}

import {
  fixturePublicNamespaceOf,
  OLDER_AGENT_MANAGER_INSTALLATION,
  type FixtureInstallation,
  type FixtureOrganization,
  type FixtureShows,
} from './builders';
import { FIXTURE_PLATFORM_NAMESPACE } from './modelBuilders';

/**
 * The network policies (kagent's EgressPolicies) agent-manager's fixture
 * lists with `list_egress_policies`: records only. Made from the
 * installations and organizations alone, drawn from no random number, so
 * adding them left every other list as it was.
 */

/** One origin of a policy, and the credential the egress gateway adds. */
export type FixtureEgressDestination = {
  origin: string;
  credentialHeader?: string;
  credentialSecret?: string;
  credentialKey?: string;
};

export type FixtureEgressPolicy = FixtureShows & {
  installation: string;
  namespace: string;
  /** The organization whose namespace (own or public) holds it, by name. */
  organization?: string;
  /** Its owner as the Network policies list names it, for the index. */
  ownerName: string;
  name: string;
  destinations: FixtureEgressDestination[];
};

/** A namespace whose `list_egress_policies` fails, and why it shows. */
export type FixtureEgressReadFailure = FixtureShows & {
  installation: string;
  namespace: string;
  organization: string;
  ownerName: string;
};

/**
 * The installation whose agent-manager does not announce the
 * `egressPolicies` capability: the older one, so its New agent form offers
 * no network policies and the Network policies list says it does not
 * support them.
 */
export const WITHOUT_EGRESS_POLICIES = OLDER_AGENT_MANAGER_INSTALLATION;

/** The policy every organization namespace has: the gateway adds a header. */
export const CREDENTIAL_EGRESS_POLICY = 'package-registry';

const REPLACEABLE_SHOWS =
  'An origin the egress gateway adds a credential to (adds Authorization), with Replace credential, as you are an admin of its organization.';
const NOT_REPLACEABLE_SHOWS =
  'An origin the egress gateway adds a credential to (adds Authorization), without Replace credential: only the admins of its organization replace it.';
const CHANGES_OFF_SHOWS =
  'Of an organization Pending erase or Erasing: no Replace credential, as nothing of it changes any more.';
const SEVERAL_ORIGINS_SHOWS =
  'Several origins, none with a credential: no Replace credential.';
const PUBLIC_SHOWS =
  'A public namespace policy with a credential an organization admin can replace.';
const PLATFORM_SHOWS =
  "The platform's: Platform under Owner, first in the Owner filter.";
const READ_FAILURE_SHOWS =
  'Its read fails: the list names the organization in a warning with Check again, and lists the rest.';

function credentialPolicy(
  organization: FixtureOrganization,
  namespace: string,
  shows: string,
): FixtureEgressPolicy {
  return {
    installation: organization.installation,
    namespace,
    organization: organization.name,
    ownerName: organization.displayName,
    name: CREDENTIAL_EGRESS_POLICY,
    destinations: [
      {
        origin: 'https://registry.example.com:443',
        credentialHeader: 'Authorization',
        credentialSecret: `tenant-credential-${CREDENTIAL_EGRESS_POLICY}`,
        credentialKey: 'token',
      },
    ],
    shows,
  };
}

/**
 * The organization whose read fails on an installation: its first one
 * missing from git.
 */
function failingOrganizationOf(
  organizations: readonly FixtureOrganization[],
  installation: string,
): FixtureOrganization | undefined {
  return organizations.find(
    organization =>
      organization.installation === installation &&
      organization.state === 'orphaned' &&
      organization.namespace,
  );
}

/**
 * The network policies of each installation whose agent-manager serves
 * them: one of the platform's where it has organizations; in each
 * organization namespace {@link CREDENTIAL_EGRESS_POLICY}, and a policy of
 * several origins in a ready one's; one in the public namespace of the
 * first ready organization the person is an admin of. The namespace of
 * {@link buildEgressReadFailures} has none.
 */
export function buildEgressPolicies(
  installations: readonly FixtureInstallation[],
  organizations: readonly FixtureOrganization[],
): FixtureEgressPolicy[] {
  return installations
    .filter(installation => installation.name !== WITHOUT_EGRESS_POLICIES)
    .flatMap(({ name: installation }) => {
      const own = organizations.filter(
        organization =>
          organization.installation === installation && organization.namespace,
      );
      if (own.length === 0) {
        return [];
      }
      const failing = failingOrganizationOf(organizations, installation);
      const admin = own.find(
        organization =>
          organization.state === 'ready' && organization.role === 'admin',
      );
      const platform: FixtureEgressPolicy = {
        installation,
        namespace: FIXTURE_PLATFORM_NAMESPACE,
        ownerName: 'Platform',
        name: 'model-providers',
        destinations: [
          { origin: 'https://models.example.com:443' },
          { origin: 'https://embeddings.example.com:443' },
        ],
        shows: PLATFORM_SHOWS,
      };
      return [
        platform,
        ...own
          .filter(organization => organization !== failing)
          .flatMap(organization => {
            const namespace = organization.namespace!;
            let shows = NOT_REPLACEABLE_SHOWS;
            if (
              organization.state === 'pendingErase' ||
              organization.state === 'deleting'
            ) {
              shows = CHANGES_OFF_SHOWS;
            } else if (organization.role === 'admin') {
              shows = REPLACEABLE_SHOWS;
            }
            return [
              credentialPolicy(organization, namespace, shows),
              ...(organization.state === 'ready'
                ? [
                    {
                      installation,
                      namespace,
                      organization: organization.name,
                      ownerName: organization.displayName,
                      name: 'docs-sites',
                      destinations: [
                        { origin: 'https://docs.example.com:443' },
                        { origin: 'https://status.example.com:443' },
                      ],
                      shows: SEVERAL_ORIGINS_SHOWS,
                    },
                  ]
                : []),
            ];
          }),
        ...(admin
          ? [
              {
                installation,
                namespace: fixturePublicNamespaceOf(admin.name),
                organization: admin.name,
                ownerName: admin.displayName,
                name: 'shared-docs',
                destinations: [
                  {
                    origin: 'https://handbook.example.com:443',
                    credentialHeader: 'Authorization',
                    credentialSecret: 'tenant-credential-shared-docs',
                    credentialKey: 'token',
                  },
                ],
                shows: PUBLIC_SHOWS,
              },
            ]
          : []),
      ];
    });
}

/**
 * The namespaces whose `list_egress_policies` fails: on each installation
 * whose agent-manager serves network policies, the namespace of its first
 * organization missing from git.
 */
export function buildEgressReadFailures(
  installations: readonly FixtureInstallation[],
  organizations: readonly FixtureOrganization[],
): FixtureEgressReadFailure[] {
  return installations
    .filter(installation => installation.name !== WITHOUT_EGRESS_POLICIES)
    .flatMap(({ name: installation }) => {
      const failing = failingOrganizationOf(organizations, installation);
      return failing
        ? [
            {
              installation,
              namespace: failing.namespace!,
              organization: failing.name,
              ownerName: failing.displayName,
              shows: READ_FAILURE_SHOWS,
            },
          ]
        : [];
    });
}

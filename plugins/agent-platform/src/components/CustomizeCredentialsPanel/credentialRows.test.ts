import { PLATFORM_OWNER_KEY } from '@giantswarm/backstage-plugin-gs-common';

import type {
  NetworkPolicyRow,
  NetworkPolicySource,
} from '../../hooks/useNetworkPolicies';
import type { OrganizationListing } from '../../lib/organizations';
import type { ModelRow } from '../ModelsTable';
import {
  type CredentialSources,
  credentialRowsOf,
  isOldStyleKeyName,
  searchCredentialRows,
} from './credentialRows';

const BRAMBLE = { namespace: 'agents-bramble', organization: 'bramble' };

function model(over: Partial<ModelRow> & { name: string }): ModelRow {
  return {
    id: `meadow/${over.namespace ?? BRAMBLE.namespace}/${over.name}`,
    installation: 'meadow',
    namespace: BRAMBLE.namespace,
    displayName: '',
    provider: 'OpenAI',
    model: 'gpt-4.1',
    endpoint: '',
    apiKeySecret: 'tenant-credential-modelconfig-default',
    apiKeySecretKey: 'OPENAI_API_KEY',
    readiness: 'accepted',
    resolvedRefs: { status: 'True' },
    ...over,
  } as ModelRow;
}

const BRAMBLE_SOURCE: NetworkPolicySource = {
  installation: 'meadow',
  namespace: BRAMBLE.namespace,
  kind: 'organization',
  owner: BRAMBLE.namespace,
  ownerName: 'Bramble Heather',
  organization: BRAMBLE,
};

function policy(name: string, secret: string): NetworkPolicyRow {
  return {
    id: `${BRAMBLE.namespace}/${name}`,
    name,
    namespace: BRAMBLE.namespace,
    installation: 'meadow',
    source: BRAMBLE_SOURCE,
    destinations: [
      {
        origin: 'https://registry.example.com:443',
        credentialHeader: 'Authorization',
        credentialSecret: secret,
        credentialKey: 'token',
      },
    ],
  };
}

function sources(over: Partial<CredentialSources> = {}): CredentialSources {
  const listing = {
    organizations: [
      {
        namespace: BRAMBLE.namespace,
        name: 'bramble',
        displayName: 'Bramble Heather',
        publicNamespace: 'public-agents-bramble',
        permissions: { member: true, manage: false },
      },
    ],
  } satisfies OrganizationListing;
  return {
    models: [],
    policies: [],
    organizationsOf: () => listing,
    platformNamespaceOf: () => 'kagent',
    changesOffOf: () => false,
    platformLabel: 'Platform',
    ...over,
  };
}

describe('credentialRowsOf', () => {
  it('lists a key two models of an organization read once, with both', () => {
    const rows = credentialRowsOf(
      sources({
        models: [
          model({ name: 'default', displayName: 'GPT' }),
          model({ name: 'gpt-mini', displayName: 'GPT mini' }),
        ],
      }),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      secret: 'tenant-credential-modelconfig-default',
      key: 'OPENAI_API_KEY',
      owner: BRAMBLE.namespace,
      ownerLabel: 'Bramble Heather',
      organization: { namespace: BRAMBLE.namespace, organization: 'bramble' },
      status: 'resolved',
    });
    expect(rows[0].uses.map(use => use.label)).toEqual(['GPT', 'GPT mini']);
  });

  it("keeps the same Secret name in an organization's two namespaces apart", () => {
    const rows = credentialRowsOf(
      sources({
        models: [
          model({ name: 'default' }),
          model({ name: 'default', namespace: 'public-agents-bramble' }),
        ],
      }),
    );
    expect(rows.map(row => row.namespace).sort()).toEqual([
      'agents-bramble',
      'public-agents-bramble',
    ]);
  });

  it("names the platform's key the platform's, with no organization to replace it", () => {
    const [row] = credentialRowsOf(
      sources({
        models: [
          model({
            name: 'platform-default',
            namespace: 'kagent',
            apiKeySecret: 'kagent-openai',
          }),
        ],
      }),
    );
    expect(row).toMatchObject({
      owner: PLATFORM_OWNER_KEY,
      ownerLabel: 'Platform',
    });
    expect(row.organization).toBeUndefined();
  });

  it("names a public namespace's key by its organization, for a public replacement", () => {
    const [row] = credentialRowsOf(
      sources({
        models: [
          model({ name: 'default', namespace: 'public-agents-bramble' }),
        ],
      }),
    );
    expect(row.ownerLabel).toBe('Bramble Heather · Public');
    expect(row.organization).toMatchObject({
      namespace: 'public-agents-bramble',
      organization: 'bramble',
      public: true,
    });
  });

  it("lists no key of another organization's public namespace or of a namespace of no organization", () => {
    expect(
      credentialRowsOf(
        sources({
          models: [
            model({ name: 'default', namespace: 'public-agents-quince' }),
            model({ name: 'default', namespace: 'team-x' }),
          ],
        }),
      ),
    ).toEqual([]);
  });

  it('reports the missing key when the controller names that reason', () => {
    const [row] = credentialRowsOf(
      sources({
        models: [
          model({ name: 'default' }),
          model({
            name: 'haiku',
            resolvedRefs: {
              status: 'False',
              reason: 'APIKeySecretKeyNotFound',
            },
          }),
        ],
      }),
    );
    expect(row.status).toBe('keyMissing');
  });

  it("lists a network policy's credential, unchecked, apart from a model key", () => {
    const rows = credentialRowsOf(
      sources({
        models: [model({ name: 'default' })],
        policies: [policy('package-registry', 'tenant-credential-registry')],
      }),
    );
    const registry = rows.find(
      row => row.secret === 'tenant-credential-registry',
    );
    expect(registry).toMatchObject({
      status: 'unknown',
      ownerLabel: 'Bramble Heather',
    });
    expect(registry?.uses).toEqual([
      {
        kind: 'egressPolicy',
        name: 'package-registry',
        label: 'package-registry',
      },
    ]);
  });

  it.each([
    { resolvedRefs: undefined },
    { isStale: true },
    { resolvedRefs: { status: 'False', reason: 'TLSSecretNotFound' } },
  ] satisfies Partial<ModelRow>[])(
    'leaves inconclusive status unconfirmed (%j)',
    over => {
      const [row] = credentialRowsOf(
        sources({
          models: [
            model({ name: 'default' }),
            model({ name: 'haiku', ...over }),
          ],
        }),
      );
      expect(row.status).toBe('unknown');
    },
  );

  it('requires membership on the installation that owns the reference', () => {
    const original = sources();
    const listing = original.organizationsOf('meadow')!;
    const manageOnly = {
      organizations: listing.organizations.map(organization => ({
        ...organization,
        permissions: { member: false, manage: true },
      })),
    };
    const listings: Record<string, OrganizationListing> = {
      meadow: listing,
      cedar: manageOnly,
    };
    const rows = credentialRowsOf(
      sources({
        models: [
          model({ name: 'default' }),
          model({ name: 'cedar', installation: 'cedar' }),
          model({ name: 'fennel', installation: 'fennel' }),
        ],
        policies: [
          { ...policy('another-organization', 'other'), installation: 'cedar' },
        ],
        organizationsOf: installation => listings[installation],
      }),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].uses.map(use => use.name)).toEqual(['default']);
    expect(
      credentialRowsOf(
        sources({
          models: [model({ name: 'default', installation: 'cedar' })],
          organizationsOf: () => manageOnly,
        }),
      ),
    ).toEqual([]);
  });

  it('skips a model without a key', () => {
    expect(
      credentialRowsOf(
        sources({
          models: [model({ name: 'chatgpt', apiKeySecret: undefined })],
        }),
      ),
    ).toEqual([]);
  });

  it('offers nothing to replace in an organization being erased', () => {
    const [row] = credentialRowsOf(
      sources({
        models: [model({ name: 'default' })],
        changesOffOf: () => true,
      }),
    );
    expect(row.changesOff).toBe(true);
  });
});

describe('searchCredentialRows', () => {
  it('finds a credential by what uses it', () => {
    const rows = credentialRowsOf(
      sources({
        models: [model({ name: 'default', displayName: 'GPT' })],
        policies: [policy('package-registry', 'tenant-credential-registry')],
      }),
    );
    expect(
      searchCredentialRows(rows, 'registry').map(row => row.secret),
    ).toEqual(['tenant-credential-registry']);
    expect(searchCredentialRows(rows, 'gpt').map(row => row.secret)).toEqual([
      'tenant-credential-modelconfig-default',
    ]);
  });
});

describe('isOldStyleKeyName', () => {
  it.each([
    'tenant-credential-model-gpt-x1',
    'tenant-credential-modelconfig-gpt-x1',
    'tenant-credential-egresspolicy-github-x1',
    'tenant-credential-connector-wiki-x1',
    'tenant-credential-remotemcpserver-wiki-x1',
  ])('reads %s as named after its kind', secret => {
    expect(isOldStyleKeyName(secret)).toBe(false);
  });

  it('reads a key named after its object only as old style', () => {
    expect(isOldStyleKeyName('tenant-credential-gpt')).toBe(true);
  });

  it("leaves the platform's keys alone", () => {
    expect(isOldStyleKeyName('kagent-openai')).toBe(false);
  });
});

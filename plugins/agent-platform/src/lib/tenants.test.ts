import { organizationDirectory } from './organizations';
import {
  creatorOf,
  defaultTenant,
  isOwnerPending,
  organizationOf,
  namespacesSharingAName,
  ownerDisplayOf,
  ownerOf,
  tenantAdminsOf,
  tenantGroups,
  tenantInSentence,
  tenantKindOf,
  tenantOf,
} from './tenants';

// The platform's namespace the installation's `get_info` names
// (`namespaces.default`) before the change-over to the platform public
// namespace.
const PLATFORM = 'kagent';

// Which namespace is which organization, as agent-manager's
// `list_organizations` answers it from the namespaces' labels. The
// namespace's name decides nothing: `org-legacy` is a Giant Swarm
// Organization's namespace that no answer names, so it is no Agent Platform
// organization, only named as the Giant Swarm one.
const directory = organizationDirectory([
  { namespace: 'agents-acme-x7k2q', organization: 'acme' },
  { namespace: 'agents-beta-p3m9z', organization: 'beta' },
  { namespace: 'agents-none-a1b2c', organization: 'none' },
  { namespace: 'agents-pf-d4e5f', organization: 'platform' },
]);

describe('creatorOf', () => {
  it.each([
    ['ana@example.com', 'organization', 'ana@example.com'],
    ['ana@example.com', 'platform', 'ana@example.com'],
    [undefined, 'platform', 'Platform'],
    [undefined, 'namespace', 'Platform'],
    ['', 'platform', 'Platform'],
    [undefined, 'organization', undefined],
    ['', 'organization', undefined],
  ] as const)(
    '%p in a %s namespace reads as %p',
    (createdBy, kind, expected) => {
      expect(creatorOf(createdBy, kind)).toBe(expected);
    },
  );

  it.each([
    ['ana@example.com', 'Ana Example', 'organization', 'Ana Example'],
    ['ana@example.com', 'Ana Example', 'platform', 'Ana Example'],
    ['ana@example.com', '', 'organization', 'ana@example.com'],
    ['ana@example.com', undefined, 'platform', 'ana@example.com'],
    [undefined, undefined, 'platform', 'Platform'],
    [undefined, undefined, 'organization', undefined],
  ] as const)(
    '%p named %p in a %s namespace reads as %p',
    (createdBy, createdByName, kind, expected) => {
      expect(creatorOf(createdBy, kind, createdByName)).toBe(expected);
    },
  );
});

describe('tenantOf', () => {
  it.each([
    ['kagent', 'None'],
    ['agents-acme-x7k2q', 'acme'],
    // Any other namespace reads as it is, with no `namespace` qualifier.
    ['team-a', 'team-a'],
    // A Giant Swarm organization's namespace reads as the organization.
    ['org-legacy', 'legacy'],
    ['org-agent-platform-test-b', 'agent-platform-test-b'],
    ['org-', 'org-'],
    // Nothing reads as the platform's None: an organization called none, a
    // namespace called none; a Giant Swarm organization called none keeps
    // its namespace.
    ['agents-none-a1b2c', 'organization none'],
    ['org-none', 'org-none'],
    ['none', 'namespace none'],
    ['NONE', 'namespace NONE'],
    ['agents-pf-d4e5f', 'platform'],
  ])('names namespace %s as %s', (namespace, tenant) => {
    expect(tenantOf(namespace, directory, PLATFORM)).toBe(tenant);
  });
});

describe('namespacesSharingAName', () => {
  it('finds the namespaces another one reads the same as', () => {
    expect(
      namespacesSharingAName(
        [
          'kagent',
          // The organization acme, and the Giant Swarm organization acme.
          'agents-acme-x7k2q',
          'org-acme',
          'org-team-x',
          'team-x',
          'org-marian',
          'TEAM-X',
        ],
        directory,
        PLATFORM,
      ),
    ).toEqual(
      new Set([
        'agents-acme-x7k2q',
        'org-acme',
        'org-team-x',
        'team-x',
        'TEAM-X',
      ]),
    );
  });
});

describe('ownerOf', () => {
  it.each([
    ['kagent', 'Platform'],
    ['agents-acme-x7k2q', 'acme'],
    ['team-a', 'namespace team-a'],
    ['org-legacy', 'namespace org-legacy'],
    // An organization called platform never reads as the platform.
    ['agents-pf-d4e5f', 'organization platform'],
    ['agents-none-a1b2c', 'none'],
  ])('names namespace %s as %s', (namespace, owner) => {
    expect(ownerOf(namespace, directory, PLATFORM)).toBe(owner);
  });
});

describe('ownerDisplayOf', () => {
  const named = organizationDirectory([
    {
      namespace: 'agents-default-x7k2q',
      organization: 'default',
      displayName: 'Lab',
    },
    {
      namespace: 'agents-acme-x7k2q',
      organization: 'acme',
    },
  ]);

  it.each([
    ['kagent', 'Platform'],
    ['agents-default-x7k2q', 'Lab'],
    ['agents-acme-x7k2q', 'acme'],
    ['team-a', 'namespace team-a'],
  ])('names namespace %s as %s', (namespace, owner) => {
    expect(ownerDisplayOf(namespace, named, PLATFORM)).toBe(owner);
  });
});

describe('tenantInSentence', () => {
  it.each([
    ['kagent', 'the platform'],
    ['agents-acme-x7k2q', 'the acme organization'],
    ['team-a', 'namespace team-a'],
    // As tenantOf names them: a Giant Swarm organization by its name, unless
    // that would read as the platform's None.
    ['org-legacy', 'the legacy organization'],
    ['org-none', 'namespace org-none'],
  ])('names namespace %s as %s in a sentence', (namespace, tenant) => {
    expect(tenantInSentence(namespace, directory, PLATFORM)).toBe(tenant);
  });
});

describe('organizationOf', () => {
  it.each([
    ['agents-acme-x7k2q', 'acme'],
    ['org-legacy', undefined],
    ['kagent', undefined],
    ['team-a', undefined],
  ])('reads namespace %s as organization %s', (namespace, organization) => {
    expect(organizationOf(namespace, directory)?.organization).toBe(
      organization,
    );
  });
});

describe('tenantGroups', () => {
  it('groups the platform, the organizations and the other namespaces, in that order', () => {
    expect(
      tenantGroups(
        [
          'team-a',
          'agents-acme-x7k2q',
          'kagent',
          'org-legacy',
          'agents-beta-p3m9z',
        ],
        directory,
        PLATFORM,
      ),
    ).toEqual({
      kinds: ['platform', 'organization', 'namespace'],
      byKind: {
        platform: ['kagent'],
        organization: ['agents-acme-x7k2q', 'agents-beta-p3m9z'],
        namespace: ['team-a', 'org-legacy'],
      },
    });
  });

  it('lists only the kinds present', () => {
    expect(
      tenantGroups(['kagent', 'team-a'], directory, PLATFORM).kinds,
    ).toEqual(['platform', 'namespace']);
  });
});

describe('defaultTenant', () => {
  it.each([
    [['agents-acme-x7k2q', 'kagent', 'team-a'], 'kagent'],
    [['team-a', 'agents-beta-p3m9z', 'agents-acme-x7k2q'], 'agents-beta-p3m9z'],
    [['team-b', 'team-a'], 'team-b'],
    [[], undefined],
  ])('picks the first offered of %j', (choices, expected) => {
    expect(defaultTenant(choices, directory, PLATFORM)).toBe(expected);
  });
});

describe("the platform's namespace", () => {
  // Each installation names its own in `get_info`: `kagent` before the
  // change-over, `public-agents` after it. The other one is then a
  // namespace like any other, and none is the platform's while `get_info`
  // has not named one.
  it.each([
    ['kagent', 'kagent', 'public-agents'],
    ['public-agents', 'public-agents', 'kagent'],
  ])(
    'with get_info naming %s, %s is the platform and %s a namespace',
    (platform, platformNamespace, other) => {
      expect(ownerOf(platformNamespace, directory, platform)).toBe('Platform');
      expect(tenantOf(platformNamespace, directory, platform)).toBe('None');
      expect(tenantKindOf(platformNamespace, directory, platform)).toBe(
        'platform',
      );
      expect(tenantInSentence(platformNamespace, directory, platform)).toBe(
        'the platform',
      );
      expect(tenantAdminsOf(platformNamespace, directory, platform)).toBe(
        'your platform team',
      );
      expect(
        defaultTenant(
          ['agents-acme-x7k2q', other, platformNamespace],
          directory,
          platform,
        ),
      ).toBe(platformNamespace);

      expect(ownerOf(other, directory, platform)).toBe(`namespace ${other}`);
      expect(tenantOf(other, directory, platform)).toBe(other);
      expect(tenantKindOf(other, directory, platform)).toBe('namespace');
      expect(tenantInSentence(other, directory, platform)).toBe(
        `namespace ${other}`,
      );
      expect(tenantAdminsOf(other, directory, platform)).toBe(
        'the namespace’s admins',
      );
    },
  );

  it.each(['kagent', 'public-agents'])(
    'is none while get_info has named none: %s is named as a namespace',
    namespace => {
      expect(ownerOf(namespace, directory, undefined)).toBe(
        `namespace ${namespace}`,
      );
      expect(tenantKindOf(namespace, directory, undefined)).toBe('namespace');
      expect(tenantOf(namespace, directory, undefined)).toBe(namespace);
    },
  );
});

describe('isOwnerPending', () => {
  it.each([
    // While the installation's answers are read, only a namespace the
    // directory already names as an organization has an owner.
    ['kagent', true, true],
    ['public-agents', true, true],
    ['agents-acme-x7k2q', true, false],
    // Once they are read, or could not be, every namespace has one.
    ['kagent', false, false],
    ['public-agents', false, false],
  ])('%s, pending %p: %p', (namespace, pending, expected) => {
    expect(isOwnerPending(namespace, directory, pending)).toBe(expected);
  });
});

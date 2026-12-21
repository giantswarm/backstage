import {
  agentOwnerChoices,
  heldOwnerOf,
  isPickableOwner,
  type PublicAgentPlace,
} from './agentOwners';
import { organizationDirectory } from './organizations';
import {
  namespaceOfOwner,
  visibilitiesOf,
  visibilityOf,
} from '@giantswarm/backstage-plugin-ui-react';

const PLATFORM = 'kagent';

const directory = organizationDirectory([
  { namespace: 'org-acme', organization: 'acme', displayName: 'Acme Corp' },
  { namespace: 'org-globex', organization: 'globex' },
  { namespace: 'org-initech', organization: 'initech' },
]);

const ACME_PUBLIC = 'public-acme';
const GLOBEX_PUBLIC = 'public-globex';

const acmePublic = (
  models: PublicAgentPlace['models'] = 'ready',
): PublicAgentPlace => ({
  organization: 'acme',
  label: 'Acme Corp',
  namespace: 'org-acme',
  publicNamespace: ACME_PUBLIC,
  models,
});

describe('agentOwnerChoices', () => {
  it('lists the platform, the organizations by display name and other namespaces, each once, its public namespace folded in', () => {
    const owners = agentOwnerChoices({
      choices: ['org-acme', 'team-a', PLATFORM, 'org-globex'],
      blocked: [],
      publicPlaces: [acmePublic()],
      directory,
      platform: PLATFORM,
    });

    expect(owners).toEqual([
      {
        id: PLATFORM,
        label: 'Platform',
        isOrganization: false,
        namespace: PLATFORM,
      },
      {
        id: 'org-acme',
        label: 'Acme Corp',
        name: 'acme',
        isOrganization: true,
        namespace: 'org-acme',
        organization: 'acme',
        publicNamespace: ACME_PUBLIC,
      },
      {
        id: 'org-globex',
        label: 'globex',
        name: 'globex',
        isOrganization: true,
        namespace: 'org-globex',
      },
      {
        id: 'team-a',
        label: 'namespace team-a',
        isOrganization: false,
        namespace: 'team-a',
      },
    ]);
  });

  it('lists an organization the person may not create agents in after the others, with nothing to pick', () => {
    const owners = agentOwnerChoices({
      choices: ['org-acme'],
      blocked: ['org-initech'],
      publicPlaces: [],
      directory,
      platform: PLATFORM,
    });

    expect(owners.map(owner => owner.label)).toEqual(['Acme Corp', 'initech']);
    expect(owners[1]).toMatchObject({ blockedNamespace: 'org-initech' });
    expect(owners[1].namespace).toBeUndefined();
    expect(isPickableOwner(owners[1])).toBe(false);
  });

  it('offers only Public for an organization the person may create public agents in alone', () => {
    const [owner] = agentOwnerChoices({
      choices: [],
      blocked: ['org-acme'],
      publicPlaces: [acmePublic()],
      directory,
      platform: PLATFORM,
    });

    expect(isPickableOwner(owner)).toBe(true);
    expect(visibilitiesOf(owner)).toEqual(['public']);
    expect(namespaceOfOwner(owner, undefined)).toBe(ACME_PUBLIC);
  });

  it('adds an organization whose public namespace alone is listed', () => {
    const owners = agentOwnerChoices({
      choices: ['org-acme'],
      blocked: [],
      publicPlaces: [
        {
          organization: 'globex',
          label: 'globex',
          publicNamespace: GLOBEX_PUBLIC,
          models: 'ready',
        },
      ],
      directory,
      platform: PLATFORM,
    });

    expect(owners[1]).toEqual({
      id: GLOBEX_PUBLIC,
      label: 'globex',
      name: 'globex',
      isOrganization: true,
      organization: 'globex',
      publicNamespace: GLOBEX_PUBLIC,
    });
  });

  it.each(['none', 'reading', 'failed'] as const)(
    'holds Public back while the public namespace’s models are %s',
    models => {
      const [owner] = agentOwnerChoices({
        choices: ['org-acme'],
        blocked: [],
        publicPlaces: [acmePublic(models)],
        directory,
        platform: PLATFORM,
      });

      expect(owner.publicNamespace).toBeUndefined();
      expect(owner.heldPublic).toEqual({ namespace: ACME_PUBLIC, models });
      expect(visibilitiesOf(owner)).toEqual(['organization']);
      // Public chosen goes nowhere it cannot: the organization's own.
      expect(visibilityOf(owner, 'public')).toBe('organization');
      expect(namespaceOfOwner(owner, 'public')).toBe('org-acme');
    },
  );

  it('keeps the public namespace the form holds while its models are read again', () => {
    const [owner] = agentOwnerChoices({
      choices: ['org-acme'],
      blocked: [],
      publicPlaces: [acmePublic('reading')],
      directory,
      platform: PLATFORM,
      keepPublic: ACME_PUBLIC,
    });

    expect(owner.publicNamespace).toBe(ACME_PUBLIC);
    expect(owner.heldPublic).toBeUndefined();
  });
});

describe('telling owners apart', () => {
  const named = organizationDirectory([
    { namespace: 'org-a', organization: 'alpha', displayName: 'Shared' },
    { namespace: 'org-b', organization: 'beta', displayName: 'Shared' },
    { namespace: 'org-p', organization: 'pilot', displayName: 'Platform' },
    { namespace: 'org-u', organization: 'unique', displayName: 'Unique' },
  ]);

  it('names an organization after its display name only where that alone does not tell it apart', () => {
    const owners = agentOwnerChoices({
      choices: [PLATFORM, 'org-a', 'org-b', 'org-p', 'org-u'],
      blocked: [],
      publicPlaces: [],
      directory: named,
      platform: PLATFORM,
    });

    expect(owners.map(owner => owner.label)).toEqual([
      'Platform',
      'Shared (alpha)',
      'Shared (beta)',
      'Platform (pilot)',
      'Unique',
    ]);
  });
});

describe('the owner and visibility the form holds, and its namespace', () => {
  const owners = agentOwnerChoices({
    choices: [PLATFORM, 'org-acme', 'org-globex'],
    blocked: [],
    publicPlaces: [acmePublic()],
    directory,
    platform: PLATFORM,
  });
  const [platform, acme, globex] = owners;

  it('sends the platform’s agent to its namespace, with no visibility', () => {
    expect(heldOwnerOf(owners, PLATFORM, undefined)).toEqual({
      owner: platform,
      visibility: undefined,
    });
    expect(visibilitiesOf(platform)).toEqual([]);
    expect(namespaceOfOwner(platform, 'public')).toBe(PLATFORM);
  });

  it.each([
    [undefined, 'organization', 'org-acme'],
    ['organization', 'organization', 'org-acme'],
    ['public', 'public', ACME_PUBLIC],
  ] as const)(
    "sends an organization's agent chosen %s to its %s namespace",
    (chosen, visibility, namespace) => {
      expect(visibilityOf(acme, chosen)).toBe(visibility);
      expect(namespaceOfOwner(acme, chosen)).toBe(namespace);
    },
  );

  it('reads Organization from the tenant, and Public from the public place', () => {
    expect(heldOwnerOf(owners, 'org-acme', undefined)).toEqual({
      owner: acme,
      visibility: 'organization',
    });
    expect(heldOwnerOf(owners, undefined, ACME_PUBLIC)).toEqual({
      owner: acme,
      visibility: 'public',
    });
    expect(heldOwnerOf(owners, 'org-globex', undefined)?.owner).toBe(globex);
    expect(heldOwnerOf(owners, 'elsewhere', undefined)).toBeUndefined();
  });
});

import { classifyAgentManagerError } from './agentManager';
import type { OrganizationListing } from './organizations';
import {
  contentNotKustomized,
  publicListingOf,
  publicOwnerOf,
  publicWriteRefusal,
} from './publicNamespaces';

describe('publicListingOf', () => {
  it('keeps an agent only in a public namespace the answer names for its organization', () => {
    const listing = publicListingOf({
      public: true,
      publicNamespaces: [{ namespace: 'share-3fa', organization: 'lumen' }],
      agents: [
        {
          name: 'guide',
          namespace: 'share-3fa',
          organization: 'lumen',
          public: true,
          ready: true,
        },
        // Named for another organization than the namespace's.
        {
          name: 'stray',
          namespace: 'share-3fa',
          organization: 'payments',
          public: true,
          ready: true,
        },
        // In a namespace the answer names as no public namespace.
        {
          name: 'private',
          namespace: 'agents-lumen',
          organization: 'lumen',
          public: true,
          ready: true,
        },
      ],
    });
    expect(listing.agents.map(agent => agent.name)).toEqual(['guide']);
    expect(listing.publicNamespaces).toEqual([
      { namespace: 'share-3fa', organization: 'lumen' },
    ]);
  });
});

describe('publicOwnerOf', () => {
  const listing: OrganizationListing = {
    organizations: [
      {
        name: 'payments',
        displayName: 'Payments',
        namespace: 'agents-payments',
        publicNamespace: 'share-91c',
        permissions: { updateOrganization: false, listAgents: true },
      },
      // Managed, not a member of.
      {
        name: 'lumen',
        displayName: 'Lumen',
        namespace: 'agents-lumen',
        permissions: { updateOrganization: true, listAgents: false },
      },
      // Reached through cluster-wide rights, bound to none of its roles.
      {
        name: 'oak',
        namespace: 'agents-oak',
        publicNamespace: 'share-0a1',
        member: false,
        permissions: { updateOrganization: true, listAgents: true },
      },
    ],
  };
  const publicListing = {
    agents: [],
    publicNamespaces: [
      { namespace: 'share-3fa', organization: 'lumen' },
      { namespace: 'share-c07', organization: 'quince' },
    ],
  };

  it.each([
    [
      "the person's organization's",
      'share-91c',
      listing,
      { organization: 'payments', displayName: 'Payments', member: true },
    ],
    [
      'a listed organization the person only manages',
      'share-3fa',
      listing,
      { organization: 'lumen', displayName: 'Lumen', member: false },
    ],
    [
      'an organization the person reaches through wider rights',
      'share-0a1',
      listing,
      { organization: 'oak', member: false },
    ],
    [
      'an organization the listing does not name',
      'share-c07',
      listing,
      { organization: 'quince', member: false },
    ],
    [
      'an organization while the listing is not answered',
      'share-c07',
      undefined,
      { organization: 'quince' },
    ],
  ])(
    'names the owner of %s public namespace',
    (_case, namespace, organizations, owner) => {
      expect(publicOwnerOf(namespace, organizations, publicListing)).toEqual(
        owner,
      );
    },
  );

  it('names no owner for an organization namespace or an unnamed one', () => {
    expect(
      publicOwnerOf('agents-payments', listing, publicListing),
    ).toBeUndefined();
    expect(publicOwnerOf('share-ffe', listing, publicListing)).toBeUndefined();
  });
});

describe('contentNotKustomized', () => {
  // agent-manager's exact answer over MCP (internal/agents/commit.go
  // ContentNotKustomized, wrapped by internal/api/mcp.go errResult) as of
  // giantswarm/agent-manager@af553db. The portal recognises this refusal only
  // by its wording: when agent-manager rewords it, this test is where to
  // update the pattern, and the page falls back to agent-manager's words.
  const WIRE =
    "conflict: the content path organizations/acme in giantswarm/gazelle-configs has no kustomization file (kustomization.yaml, kustomization.yml, Kustomization): Flux then generates its kustomization from every file and subdirectory, so the organization's own Kustomization would apply the public path organizations/acme/public into the organization namespace too. Add a kustomization.yaml to organizations/acme that lists its files and directories and not public/, then call again; nothing was written";

  it("says plainly what agent-manager's refusal asks for, with the folder and the repository", () => {
    const error = classifyAgentManagerError(new Error(WIRE));
    expect(publicWriteRefusal(error)).toBe(
      "Nothing was written. The organization's folder organizations/acme in giantswarm/gazelle-configs has no kustomization.yaml, so a pull request cannot add anything public to it yet. Someone who can change giantswarm/gazelle-configs adds a kustomization.yaml to organizations/acme that lists its files and folders but not public/. Then try again.",
    );
  });

  it("keeps any other refusal in agent-manager's words", () => {
    const message = WIRE.replace(/^conflict: /, '');
    expect(
      contentNotKustomized({ code: 'invalid_request', message }),
    ).toBeUndefined();
    const other = classifyAgentManagerError(
      new Error('conflict: a HelmRelease named triage already exists'),
    );
    expect(publicWriteRefusal(other)).toBe(
      'a HelmRelease named triage already exists',
    );
  });
});

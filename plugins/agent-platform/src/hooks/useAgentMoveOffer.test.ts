import { renderHook } from '@testing-library/react';

import type { ListedOrganization } from '../lib/organizations';
import type { PublicNamespaceAccess } from './useOrganizationAccess';
import { useAgentMoveOffer } from './useAgentMoveOffer';

const ORGANIZATION: ListedOrganization = {
  name: 'bramble',
  displayName: 'Bramble Heather',
  namespace: 'agents-bramble',
  publicNamespace: 'share-bramble',
  permissions: { updateOrganization: true, listAgents: true },
};

let mockOrganizations: ListedOrganization[] = [ORGANIZATION];
jest.mock('../components/OrganizationDirectoryProvider', () => ({
  useOrganizationDirectory: () => ({
    organizationsOf: () => ({ organizations: mockOrganizations }),
  }),
}));

const ADMIN: PublicNamespaceAccess = {
  createAgents: true,
  moveToPublic: true,
  moveToPrivate: true,
  isLoading: false,
};
const MEMBER: PublicNamespaceAccess = {
  createAgents: false,
  moveToPublic: false,
  moveToPrivate: false,
  isLoading: false,
};
let mockAccess = ADMIN;
const mockAccessOf = jest.fn();
jest.mock('./useOrganizationAccess', () => ({
  usePublicNamespaceAccess: (...args: unknown[]) => {
    mockAccessOf(...args);
    return mockAccess;
  },
}));

const offerFor = (
  namespace: string,
  options: {
    managed?: string | undefined;
    writeMode?: 'apply' | 'commit' | undefined;
    deleting?: boolean;
  } = {},
) => {
  // An explicit `undefined`: agent-manager has not answered `get_agent`.
  const managed = 'managed' in options ? options.managed : 'helmrelease';
  // An explicit `undefined`: the agent has no write.
  const writeMode = 'writeMode' in options ? options.writeMode : 'apply';
  return renderHook(() =>
    useAgentMoveOffer({
      installation: 'meadow',
      namespace,
      managed,
      writeMode,
      deleting: options.deleting,
    }),
  ).result.current;
};

beforeEach(() => {
  mockOrganizations = [ORGANIZATION];
  mockAccess = ADMIN;
  mockAccessOf.mockClear();
});

describe('useAgentMoveOffer', () => {
  it("offers an admin the move of an organization's agent to public", () => {
    expect(offerFor('agents-bramble')).toEqual({
      to: 'public',
      organization: 'bramble',
      organizationLabel: 'Bramble Heather',
    });
    // Both namespaces' access reviews, as the organization names them.
    expect(mockAccessOf).toHaveBeenCalledWith(
      'meadow',
      'agents-bramble',
      'share-bramble',
    );
  });

  it('offers an admin the move of a public agent back to its organization', () => {
    expect(offerFor('share-bramble')).toEqual({
      to: 'private',
      organization: 'bramble',
      organizationLabel: 'Bramble Heather',
    });
  });

  it('offers a person who may not write both namespaces no move', () => {
    mockAccess = MEMBER;
    expect(offerFor('agents-bramble')).toBeUndefined();
    expect(offerFor('share-bramble')).toBeUndefined();
  });

  it('offers each direction only where the person may make it', () => {
    mockAccess = { ...ADMIN, moveToPrivate: false };
    expect(offerFor('agents-bramble')?.to).toBe('public');
    expect(offerFor('share-bramble')).toBeUndefined();
  });

  it("offers no move for an agent of no organization's namespaces", () => {
    expect(offerFor('kagent')).toBeUndefined();
  });

  it('offers no move while the agent has no write, or for the platform’s own', () => {
    expect(
      offerFor('agents-bramble', { writeMode: undefined }),
    ).toBeUndefined();
    expect(offerFor('agents-bramble', { managed: 'platform' })).toBeUndefined();
    expect(offerFor('agents-bramble', { managed: 'none' })).toBeUndefined();
  });

  it('moves an agent applied from git by pull request, where agent-manager can commit', () => {
    expect(
      offerFor('agents-bramble', { managed: 'gitops', writeMode: 'commit' }),
    ).toEqual(expect.objectContaining({ to: 'public', mode: 'commit' }));
  });

  it("offers no move while the organization's changes are off", () => {
    mockOrganizations = [{ ...ORGANIZATION, deleting: true }];
    expect(offerFor('agents-bramble')).toBeUndefined();
  });

  it('offers no move for an agent being removed', () => {
    expect(offerFor('agents-bramble', { deleting: true })).toBeUndefined();
    expect(offerFor('share-bramble', { deleting: true })).toBeUndefined();
  });

  it('offers no move while agent-manager has not said who owns the agent', () => {
    expect(offerFor('agents-bramble', { managed: undefined })).toBeUndefined();
  });
});

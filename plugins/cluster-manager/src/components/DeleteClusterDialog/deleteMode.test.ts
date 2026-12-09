import { deleteModeOf } from './deleteMode';

const TARGET = {
  repository: 'acme/fleet',
  branch: 'main',
  path: 'management-clusters/inst-1/organizations/acme/workload-clusters',
  kustomization: 'flux-giantswarm/fleet',
  prune: true,
};

describe('deleteModeOf', () => {
  it('deletes a cluster no Kustomization applies directly', () => {
    expect(deleteModeOf({ commitTarget: null }, true)).toEqual({
      mode: 'apply',
    });
  });

  it('deletes a cluster list_clusters no longer lists directly: only leftovers are left', () => {
    expect(deleteModeOf(undefined, true)).toEqual({ mode: 'apply' });
  });

  it('removes a cluster in git by a pull request in its repository', () => {
    expect(deleteModeOf({ commitTarget: TARGET }, true)).toEqual({
      mode: 'commit',
      repository: 'acme/fleet',
    });
  });

  it('says why where cluster-manager opens no pull requests', () => {
    const decided = deleteModeOf({ commitTarget: TARGET }, false);
    expect(decided.mode).toBeUndefined();
    expect(decided).toHaveProperty(
      'reason',
      expect.stringContaining('managed through GitOps in acme/fleet'),
    );
  });

  it("gives cluster-manager's note where it cannot read the cluster's provenance", () => {
    expect(
      deleteModeOf(
        { commitTarget: { repository: '', path: '', note: 'source gone' } },
        true,
      ),
    ).toEqual({
      reason:
        'cluster-manager cannot tell whether the cluster is managed through GitOps: source gone',
    });
  });
});

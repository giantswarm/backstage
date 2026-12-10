import {
  FIXTURE_CLUSTER_UNINSTALL_MS,
  fixtureDataSet,
  setFixtureScenarioForTests,
} from '@giantswarm/backstage-plugin-gs-common/fixtures';

import { ClusterDeletionFixtureState } from './clusterDeletionFixtureState';
import { modelHostingFixtureState } from './modelHostingFixtureState';

const data = fixtureDataSet();

/** The GPU clusters create_cluster made: one committed to git, one deployed directly. */
function clusters() {
  const record = (inGit: boolean) => {
    const cluster = data.gpuClusters.find(
      c => Boolean(c.gitOpsRepository) === inGit,
    )!;
    return {
      ...cluster,
      args: { organization: cluster.organization, name: cluster.name },
    };
  };
  return { inGit: record(true), direct: record(false) };
}

/** `list_clusters`' entry of a cluster in the fixture. */
function listed(installation: string, name: string) {
  const { clusters: all } = modelHostingFixtureState().listClusters(
    installation,
  ) as { clusters: { name: string; commitTarget: unknown }[] };
  return all.find(c => c.name === name)!;
}

describe('ClusterDeletionFixtureState', () => {
  beforeEach(() => setFixtureScenarioForTests(undefined));
  afterEach(() => jest.restoreAllMocks());

  it('removes a cluster in git by a pull request, and refuses to delete it live', () => {
    const { inGit } = clusters();
    const state = new ClusterDeletionFixtureState(data);

    expect(listed(inGit.installation, inGit.name).commitTarget).toEqual(
      expect.objectContaining({
        repository: `example/${inGit.gitOpsRepository}`,
      }),
    );
    expect(() =>
      state.deleteCluster(inGit.installation, {
        ...inGit.args,
        mode: 'apply',
        dryRun: true,
      }),
    ).toThrow(/is in git: Flux Kustomization .* applies it/);

    const committed = state.deleteCluster(inGit.installation, {
      ...inGit.args,
      mode: 'commit',
    });
    expect(committed.commit?.repository).toBe(
      `example/${inGit.gitOpsRepository}`,
    );
    expect(committed.commit?.number).toBeGreaterThan(0);
    // Taken as merged: the live step deletes what the merge left.
    expect(
      state.deleteCluster(inGit.installation, {
        ...inGit.args,
        mode: 'apply',
        dryRun: true,
      }).objects.length,
    ).toBeGreaterThan(0);
  });

  it('deletes a cluster deployed directly, and refuses a pull request for it', () => {
    const { direct } = clusters();
    const state = new ClusterDeletionFixtureState(data);

    expect(listed(direct.installation, direct.name).commitTarget).toBeNull();
    expect(() =>
      state.deleteCluster(direct.installation, {
        ...direct.args,
        mode: 'commit',
        dryRun: true,
      }),
    ).toThrow(/it was landed in mode apply — remove it with mode apply/);
    expect(
      state
        .deleteCluster(direct.installation, {
          ...direct.args,
          mode: 'apply',
          dryRun: true,
        })
        .objects.map(o => o.kind),
    ).toEqual(expect.arrayContaining(['HelmRelease', 'OCIRepository']));
  });

  it('stops naming a commit target once the removal pull request counts as merged, so the live step deletes', () => {
    const { inGit } = clusters();
    const state = new ClusterDeletionFixtureState(data);
    state.deleteCluster(inGit.installation, { ...inGit.args, mode: 'commit' });

    expect(listed(inGit.installation, inGit.name).commitTarget).toBeNull();
    expect(
      state
        .deleteCluster(inGit.installation, {
          ...inGit.args,
          mode: 'apply',
          dryRun: true,
        })
        .objects.map(o => o.kind),
    ).toContain('HelmRelease');
  });

  it("leaves a default app after the uninstall, which the second pass removes; another owner's release stays, named in the warnings", () => {
    const { direct } = clusters();
    let now = Date.parse('2026-12-01T10:00:00Z');
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    const state = new ClusterDeletionFixtureState(data, undefined, () => now);
    const apply = (dryRun: boolean) =>
      state.deleteCluster(direct.installation, {
        ...direct.args,
        mode: 'apply',
        dryRun,
      });
    // The first pass names no warning: cluster-manager's only one is for
    // another owner's leftover.
    expect(apply(true).warnings).toBeUndefined();
    apply(false);

    now += FIXTURE_CLUSTER_UNINSTALL_MS;
    // Gone from what cluster-manager lists.
    expect(listed(direct.installation, direct.name)).toBeUndefined();
    const warning = `HelmRelease org-${direct.args.organization}/${direct.name}-log-shipper was not created by cluster-manager and is left: remove it by the means that created it`;
    expect(apply(true)).toEqual(
      expect.objectContaining({
        objects: [
          expect.objectContaining({
            kind: 'HelmRelease',
            name: `${direct.name}-security-bundle`,
            action: 'would-delete',
          }),
        ],
        warnings: [warning],
      }),
    );
    expect(apply(false).objects[0].action).toBe('delete');
    expect(apply(true)).toEqual(
      expect.objectContaining({ objects: [], warnings: [warning] }),
    );
  });

  it('leaves nothing of a cluster in git once its removal pull request is merged and the leftover removed', () => {
    const { inGit } = clusters();
    let now = Date.parse('2026-12-01T10:00:00Z');
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    const state = new ClusterDeletionFixtureState(data, undefined, () => now);
    const call = (mode: 'apply' | 'commit', dryRun: boolean) =>
      state.deleteCluster(inGit.installation, { ...inGit.args, mode, dryRun });
    call('commit', false);
    call('apply', false);

    now += FIXTURE_CLUSTER_UNINSTALL_MS;
    expect(call('apply', true).warnings).toBeUndefined();
    call('apply', false);
    expect(() => call('apply', true)).toThrow(/nothing of it is left/);
  });

  it('deletes a cluster in git whose Kustomization is gone directly, naming the note in list_clusters', () => {
    setFixtureScenarioForTests('many');
    const many = fixtureDataSet();
    const cluster = many.gpuClusters.find(c => c.kustomizationGone)!;
    const args = { organization: cluster.organization, name: cluster.name };
    const state = new ClusterDeletionFixtureState(many);

    expect(listed(cluster.installation, cluster.name).commitTarget).toEqual(
      expect.objectContaining({ note: expect.stringContaining('not found') }),
    );
    expect(() =>
      state.deleteCluster(cluster.installation, {
        ...args,
        mode: 'commit',
        dryRun: true,
      }),
    ).toThrow(/commit mode writes into the repository that owns the cluster/);
    expect(
      state.deleteCluster(cluster.installation, {
        ...args,
        mode: 'apply',
        dryRun: true,
      }).objects.length,
    ).toBeGreaterThan(0);
  });
});

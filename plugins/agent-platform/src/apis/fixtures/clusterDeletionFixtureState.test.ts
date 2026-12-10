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

  it('leaves a default app after the uninstall, which the second pass removes, then nothing', () => {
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
    apply(false);

    now += FIXTURE_CLUSTER_UNINSTALL_MS;
    // Gone from what cluster-manager lists.
    expect(listed(direct.installation, direct.name)).toBeUndefined();
    expect(apply(true).objects).toEqual([
      expect.objectContaining({
        kind: 'HelmRelease',
        name: `${direct.name}-security-bundle`,
        action: 'would-delete',
      }),
    ]);
    expect(apply(false).objects[0].action).toBe('delete');
    expect(() => apply(true)).toThrow(/nothing of it is left/);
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

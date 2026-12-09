import { fixtureDataSet } from '@giantswarm/backstage-plugin-gs-common/fixtures';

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
});

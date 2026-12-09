import { load } from 'js-yaml';
import {
  fixtureDataSet,
  setFixtureScenarioForTests,
} from '@giantswarm/backstage-plugin-gs-common/fixtures';

import {
  AWS_ONLY_INSTALLATION,
  ClusterCreationFixtureState,
  clusterCreationFixtureState,
} from './clusterCreationFixtureState';

const data = fixtureDataSet();

/** An organization with a GitOps-managed workload cluster, and one without. */
function organizations() {
  const withRepository = data.clusters.find(
    c => c.kind === 'workload' && c.gitOpsRepository,
  )!;
  const withoutRepository = data.organizations.find(
    o =>
      !data.clusters.some(
        c =>
          c.installation === o.installation &&
          c.organization === o.name &&
          c.kind === 'workload' &&
          c.gitOpsRepository,
      ),
  )!;
  return {
    gitOps: {
      installation: withRepository.installation,
      organization: withRepository.organization,
    },
    byHand: {
      installation: withoutRepository.installation,
      organization: withoutRepository.name,
    },
  };
}

describe('ClusterCreationFixtureState', () => {
  it('lists the provider lines and their releases, offering the active ones only', () => {
    const { providers, releases } = new ClusterCreationFixtureState(
      data,
    ).listReleases('meadow');
    expect(providers).toEqual(['aws', 'azure']);
    expect(
      releases.filter(r => r.offered).every(r => r.state === 'active'),
    ).toBe(true);
    expect(releases.find(r => r.state === 'preview')?.note).toMatch(
      /creates only active releases/,
    );
  });

  it('names the azure line without an offered release where the installation creates aws only', () => {
    const state = new ClusterCreationFixtureState(data);
    const { providers, releases } = state.listReleases(AWS_ONLY_INSTALLATION);
    expect(providers).toEqual(['aws', 'azure']);
    const azure = releases.filter(r => r.provider === 'azure');
    expect(azure).not.toHaveLength(0);
    expect(
      azure.every(r => !r.offered && /aws clusters only/.test(r.note!)),
    ).toBe(true);
    expect(releases.some(r => r.provider === 'aws' && r.offered)).toBe(true);
  });

  it('dry-runs an apply without taking the name, then applies it', () => {
    const state = new ClusterCreationFixtureState(data);
    const { gitOps } = organizations();
    const args = {
      organization: gitOps.organization,
      name: 'fixture1',
      provider: 'aws',
      release: '33.1.0',
      mode: 'apply',
    };

    const dryRun = state.createCluster(gitOps.installation, {
      ...args,
      dryRun: true,
    });
    expect(dryRun.namespace).toBe(`org-${gitOps.organization}`);
    expect(dryRun.objects.map(o => `${o.kind}:${o.action}`)).toEqual([
      'ConfigMap:would-create',
      'HelmRelease:would-create',
    ]);

    const applied = state.createCluster(gitOps.installation, args);
    expect(applied.dryRun).toBe(false);
    expect(applied.objects.every(o => o.action === 'created')).toBe(true);
    expect(() => state.createCluster(gitOps.installation, args)).toThrow(
      /already exists/,
    );
  });

  it('serves an applied cluster’s objects to the Kubernetes fixture, not a dry run’s or a commit’s', () => {
    const state = new ClusterCreationFixtureState(data);
    const { gitOps } = organizations();
    const before = state.kubernetesObjectsOf(gitOps.installation);
    const args = {
      organization: gitOps.organization,
      provider: 'aws',
    };
    state.createCluster(gitOps.installation, {
      ...args,
      name: 'fixture5',
      mode: 'apply',
      dryRun: true,
    });
    state.createCluster(gitOps.installation, {
      ...args,
      name: 'fixture6',
      mode: 'commit',
    });
    expect(state.kubernetesObjectsOf(gitOps.installation)).toBe(before);

    state.createCluster(gitOps.installation, {
      ...args,
      name: 'fixture7',
      mode: 'apply',
    });
    const objects = state.kubernetesObjectsOf(gitOps.installation);
    expect(objects).not.toBe(before);
    expect(objects.map(o => `${o.kind}:${o.metadata.name}`)).toEqual([
      'ConfigMap:fixture7-userconfig',
      'HelmRelease:fixture7',
    ]);
    expect(state.kubernetesObjectsOf(gitOps.installation)).toBe(objects);
  });

  it('serves the HelmRelease of a cluster named fail… as failed to install, of any other as reconciling', () => {
    const state = new ClusterCreationFixtureState(data);
    const { gitOps } = organizations();
    const args = {
      organization: gitOps.organization,
      provider: 'aws',
      mode: 'apply',
    };
    state.createCluster(gitOps.installation, { ...args, name: 'fail1' });
    state.createCluster(gitOps.installation, { ...args, name: 'fixture8' });
    const ready = (name: string) =>
      (
        state
          .kubernetesObjectsOf(gitOps.installation)
          .find(o => o.kind === 'HelmRelease' && o.metadata.name === name) as {
          status: { conditions: { type: string; status: string }[] };
        }
      ).status.conditions.find(c => c.type === 'Ready')?.status;
    expect(ready('fail1')).toBe('False');
    expect(ready('fixture8')).toBe('Unknown');
  });

  it('commits to the organization’s GitOps repository, with a pull request', () => {
    const state = new ClusterCreationFixtureState(data);
    const { gitOps } = organizations();
    const args = {
      organization: gitOps.organization,
      name: 'fixture2',
      provider: 'aws',
      mode: 'commit',
    };
    expect(
      state.createCluster(gitOps.installation, { ...args, dryRun: true }).commit
        ?.pullRequest,
    ).toBeUndefined();
    const committed = state.createCluster(gitOps.installation, args);
    expect(committed.commit?.repository).toBe(
      `example/${gitOps.organization}-gitops`,
    );
    expect(committed.commit?.pullRequest).toMatch(/\/pull\/\d+$/);
  });

  it('refuses a commit where no GitOps repository owns the organization', () => {
    const { byHand } = organizations();
    expect(() =>
      new ClusterCreationFixtureState(data).createCluster(byHand.installation, {
        organization: byHand.organization,
        name: 'fixture3',
        provider: 'aws',
        mode: 'commit',
        dryRun: true,
      }),
    ).toThrow(/no Flux Kustomization reconciles it/);
  });

  it('refuses values the release chart’s schema does not take, in both modes', () => {
    const state = new ClusterCreationFixtureState(data);
    const { gitOps } = organizations();
    for (const mode of ['apply', 'commit']) {
      expect(() =>
        state.createCluster(gitOps.installation, {
          organization: gitOps.organization,
          name: 'fixture4',
          provider: 'aws',
          values: { controlPlane: { replicas: 3 } },
          mode,
          dryRun: true,
        }),
      ).toThrow(/additional property controlPlane is not allowed/);
    }
  });

  it('refuses a name taken anywhere on the installation, naming its namespace', () => {
    const state = new ClusterCreationFixtureState(data);
    const { gitOps } = organizations();
    const other = data.organizations.find(
      o =>
        o.installation === gitOps.installation &&
        o.name !== gitOps.organization,
    )!;
    state.createCluster(gitOps.installation, {
      organization: gitOps.organization,
      name: 'fixture8',
      provider: 'aws',
      mode: 'apply',
    });
    expect(() =>
      state.createCluster(gitOps.installation, {
        organization: other.name,
        name: 'fixture8',
        provider: 'aws',
        mode: 'apply',
        dryRun: true,
      }),
    ).toThrow(`cluster fixture8 already exists in org-${gitOps.organization}`);
  });

  it('keeps the composed name, organization and release under values.global', () => {
    const { gitOps } = organizations();
    const result = new ClusterCreationFixtureState(data).createCluster(
      gitOps.installation,
      {
        organization: gitOps.organization,
        name: 'fixture9',
        provider: 'aws',
        release: '33.1.0',
        values: {
          global: {
            metadata: { name: 'other', labels: { team: 'a' } },
            release: { version: '1.0.0' },
          },
        },
        mode: 'apply',
        dryRun: true,
      },
    );
    const configMap = result.manifests!.find(m => m.kind === 'ConfigMap')!;
    expect(load((configMap.data as { values: string }).values)).toMatchObject({
      global: {
        metadata: {
          name: 'fixture9',
          organization: gitOps.organization,
          labels: { team: 'a' },
        },
        release: { version: '33.1.0' },
      },
    });
  });

  it('starts over when the fixture scenario changes', () => {
    const before = clusterCreationFixtureState();
    setFixtureScenarioForTests('many');
    try {
      expect(clusterCreationFixtureState()).not.toBe(before);
    } finally {
      setFixtureScenarioForTests(undefined);
    }
  });
});

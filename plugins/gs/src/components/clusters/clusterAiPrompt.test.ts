import type { Cluster } from '@giantswarm/backstage-plugin-kubernetes-react';
import { clusterAiPrompt } from './utils';

function cluster({
  initialized,
  deleting = false,
}: {
  initialized: boolean;
  deleting?: boolean;
}): Cluster {
  return {
    getName: () => 'thyme-juniper',
    getNamespace: () => 'org-bramble-heather',
    jsonData: {
      metadata: deleting ? { deletionTimestamp: '2026-01-01T00:00:00Z' } : {},
    },
    findControlPlaneInitializedCondition: () => ({
      status: initialized ? 'True' : 'False',
    }),
  } as unknown as Cluster;
}

describe('clusterAiPrompt', () => {
  it('asks for the basic details of a ready cluster', () => {
    expect(clusterAiPrompt(cluster({ initialized: true }), 'meadow')).toEqual({
      troubleshoot: false,
      message:
        "Please read the cluster resource named 'thyme-juniper' in namespace 'org-bramble-heather' on management cluster 'meadow', and show me basic details, so that I can ask further questions about it.",
      title: 'Cluster thyme-juniper',
    });
  });

  it('asks to troubleshoot a cluster that is not ready', () => {
    const prompt = clusterAiPrompt(cluster({ initialized: false }), 'meadow');
    expect(prompt.troubleshoot).toBe(true);
    expect(prompt.message).toBe(
      "Please read the cluster resource named 'thyme-juniper' in namespace 'org-bramble-heather' on management cluster 'meadow' and help me troubleshoot it.",
    );
  });
});

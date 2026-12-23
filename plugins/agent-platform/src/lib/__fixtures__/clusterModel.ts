import type { ModelConfigInterface } from '@giantswarm/backstage-plugin-kubernetes-react';

/** A model of a namespace, by the fields a test cares about. */
export type ListedModel = {
  name: string;
  namespace?: string;
  provider?: string;
  model?: string;
  accepted?: boolean;
  resolvedRefs?: boolean;
  credentialSecret?: string;
  credentialKey?: string;
};

/** The ModelConfig the cluster lists for `model`. */
export function clusterModel(model: ListedModel): ModelConfigInterface {
  return {
    apiVersion: 'api.kagent.dev/v1alpha3',
    kind: 'ModelConfig',
    metadata: { name: model.name, namespace: model.namespace },
    spec: {
      provider: model.provider,
      model: model.model,
      apiKeySecret: model.credentialSecret,
      apiKeySecretKey: model.credentialKey,
    },
    status: {
      conditions: [
        { type: 'Accepted', met: model.accepted },
        { type: 'ResolvedRefs', met: model.resolvedRefs },
      ]
        .filter(({ met }) => met !== undefined)
        .map(({ type, met }) => ({ type, status: met ? 'True' : 'False' })),
    },
  } as ModelConfigInterface;
}

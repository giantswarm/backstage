import type { ModelConfigInterface } from './kagentApi';
import {
  deriveModelConfigReadiness,
  ModelConfig,
  ModelConfigCondition,
  PERSONAL_CHATGPT_MODEL_LABEL,
} from './ModelConfig';

const AT = '2026-07-31T10:00:00Z';

function condition(
  type: string,
  status: 'True' | 'False' | 'Unknown',
  message = '',
): ModelConfigCondition {
  return { type, status, reason: type, message, lastTransitionTime: AT };
}

function makeModelConfig(
  conditions?: ModelConfigCondition[],
  { generation = 1, observedGeneration = 1 as number | undefined } = {},
): ModelConfig {
  return new ModelConfig(
    {
      apiVersion: 'api.kagent.dev/v1alpha3',
      kind: 'ModelConfig',
      metadata: { name: 'opus', namespace: 'kagent', generation },
      spec: { provider: 'Anthropic', model: 'claude-opus-4-7' },
      status: conditions ? { conditions, observedGeneration } : undefined,
    } as ModelConfigInterface,
    'gazelle',
  );
}

describe('ModelConfig', () => {
  describe("a person's own ChatGPT login", () => {
    const chatgpt = (
      spec: Record<string, unknown>,
      annotations?: Record<string, string>,
    ) =>
      new ModelConfig(
        {
          apiVersion: 'api.kagent.dev/v1alpha3',
          kind: 'ModelConfig',
          metadata: { name: 'codex', namespace: 'kagent', annotations },
          spec: { provider: 'OpenAI', model: 'gpt-5.5', ...spec },
        } as unknown as ModelConfigInterface,
        'gazelle',
      );

    it.each([
      'https://chatgpt.com/backend-api/codex',
      'https://chatgpt.com/backend-api/codex/',
    ])('is a keyless model on the ChatGPT Codex backend %s', baseUrl => {
      const config = chatgpt({ openAI: { baseUrl } });
      expect(config.isPersonalChatGptLogin()).toBe(true);
      expect(config.isSubscription()).toBe(true);
      expect(config.getDisplayName()).toBe(PERSONAL_CHATGPT_MODEL_LABEL);
    });

    it('is no model on another base URL', () => {
      const config = chatgpt({
        openAI: { baseUrl: 'https://api.openai.com/v1' },
      });
      expect(config.isPersonalChatGptLogin()).toBe(false);
      expect(config.isSubscription()).toBe(false);
    });

    it('is a chatgptOAuth model without a Secret, named for the person', () => {
      const config = chatgpt({ openAI: { credentialType: 'chatgptOAuth' } });
      expect(config.isPersonalChatGptLogin()).toBe(true);
      expect(config.isSubscription()).toBe(true);
      expect(config.getDisplayName()).toBe(PERSONAL_CHATGPT_MODEL_LABEL);
      expect(PERSONAL_CHATGPT_MODEL_LABEL).toBe('ChatGPT (your subscription)');
    });

    it('keeps that name over an annotation', () => {
      const config = chatgpt(
        { openAI: { credentialType: 'chatgptOAuth' } },
        { 'ui.giantswarm.io/display-name': 'Codex login' },
      );
      expect(config.getDisplayName()).toBe(PERSONAL_CHATGPT_MODEL_LABEL);
    });

    it("is not the installation's login, which names a Secret", () => {
      const config = chatgpt({
        openAI: { credentialType: 'chatgptOAuth' },
        apiKeySecret: 'kagent-chatgpt-login',
      });
      expect(config.isPersonalChatGptLogin()).toBe(false);
      expect(config.isSubscription()).toBe(true);
      expect(config.getDisplayName()).toBe('codex');
    });

    it('is not an API-key model', () => {
      const config = chatgpt({ apiKeySecret: 'openai-key' });
      expect(config.isPersonalChatGptLogin()).toBe(false);
      expect(config.isSubscription()).toBe(false);
      expect(config.getOpenAICredentialType()).toBeUndefined();
    });
  });

  describe('display name', () => {
    const withAnnotation = (value?: string) =>
      new ModelConfig(
        {
          apiVersion: 'api.kagent.dev/v1alpha3',
          kind: 'ModelConfig',
          metadata: {
            name: 'opus',
            namespace: 'kagent',
            ...(value === undefined
              ? {}
              : { annotations: { 'ui.giantswarm.io/display-name': value } }),
          },
          spec: { provider: 'Anthropic', model: 'claude-opus-4-7' },
        } as ModelConfigInterface,
        'gazelle',
      );

    it('prefers the annotation', () => {
      const config = withAnnotation('Claude Opus 4.7');
      expect(config.getDisplayNameAnnotation()).toBe('Claude Opus 4.7');
      expect(config.getDisplayName()).toBe('Claude Opus 4.7');
    });

    it.each([[undefined], [''], ['  ']])(
      'falls back to the resource name when the annotation is %p',
      value => {
        const config = withAnnotation(value);
        expect(config.getDisplayNameAnnotation()).toBeUndefined();
        expect(config.getDisplayName()).toBe('opus');
      },
    );
  });

  it('is the v1alpha3 ModelConfig, single version', () => {
    expect(ModelConfig.group).toBe('api.kagent.dev');
    expect(ModelConfig.plural).toBe('modelconfigs');
    expect(ModelConfig.supportedVersions).toEqual(['v1alpha3']);
  });

  describe('readiness message', () => {
    it('explains Not accepted by the condition that failed, not one still Unknown', () => {
      const modelConfig = makeModelConfig([
        condition('Accepted', 'Unknown', 'waiting for the controller'),
        condition('ResolvedRefs', 'False', 'Secret kagent/key not found'),
      ]);
      expect(modelConfig.getReadiness()).toBe('notAccepted');
      expect(modelConfig.getReadinessMessage()).toBe(
        'Secret kagent/key not found',
      );
    });

    it('explains Pending by the condition still Unknown', () => {
      const modelConfig = makeModelConfig([
        condition('Accepted', 'True'),
        condition('ResolvedRefs', 'Unknown', 'resolving the Secret'),
      ]);
      expect(modelConfig.getReadinessMessage()).toBe('resolving the Secret');
    });
  });

  describe('failed condition', () => {
    it('is ResolvedRefs when only the references fail and Accepted holds', () => {
      const modelConfig = makeModelConfig([
        condition('Accepted', 'True'),
        condition('ResolvedRefs', 'False', 'secret kagent/key not found'),
      ]);
      expect(modelConfig.getReadiness()).toBe('notAccepted');
      expect(modelConfig.getFailedCondition()?.type).toBe('ResolvedRefs');
    });

    it('is Accepted first when both fail, whatever order they were written in', () => {
      const modelConfig = makeModelConfig([
        condition('ResolvedRefs', 'False'),
        condition('Accepted', 'False'),
      ]);
      expect(modelConfig.getFailedCondition()?.type).toBe('Accepted');
    });

    it('falls back to a condition the controller may add later', () => {
      const modelConfig = makeModelConfig([
        condition('Accepted', 'True'),
        condition('ResolvedRefs', 'True'),
        condition('Reachable', 'False'),
      ]);
      expect(modelConfig.getFailedCondition()?.type).toBe('Reachable');
    });

    it('is none while nothing failed, or the conditions describe an older spec', () => {
      expect(
        makeModelConfig([
          condition('Accepted', 'True'),
          condition('ResolvedRefs', 'Unknown'),
        ]).getFailedCondition(),
      ).toBeUndefined();
      expect(
        makeModelConfig([condition('ResolvedRefs', 'False')], {
          generation: 2,
          observedGeneration: 1,
        }).getFailedCondition(),
      ).toBeUndefined();
    });
  });

  describe('conditions', () => {
    it('lists the conditions as the controller wrote them', () => {
      const conditions = [
        condition('ResolvedRefs', 'False', 'Secret kagent/key not found'),
        condition('Accepted', 'True'),
      ];
      expect(makeModelConfig(conditions).getConditions()).toEqual(conditions);
      expect(makeModelConfig().getConditions()).toEqual([]);
    });

    it('is stale only when the reconciled generation is known and behind', () => {
      const accepted = [condition('Accepted', 'True')];
      expect(
        makeModelConfig(accepted, {
          generation: 2,
          observedGeneration: 1,
        }).isStale(),
      ).toBe(true);
      expect(makeModelConfig(accepted).isStale()).toBe(false);
      // No recorded generation (a default parameter would fill `undefined`).
      const unrecorded = makeModelConfig(accepted, { generation: 2 });
      delete unrecorded.jsonData.status!.observedGeneration;
      expect(unrecorded.isStale()).toBe(false);
    });
  });

  describe('readiness', () => {
    it('is accepted when both Accepted and ResolvedRefs are True', () => {
      const modelConfig = makeModelConfig([
        condition('Accepted', 'True'),
        condition('ResolvedRefs', 'True'),
      ]);

      expect(modelConfig.getReadiness()).toBe('accepted');
      expect(modelConfig.getReadinessMessage()).toBeUndefined();
    });

    it('is notAccepted when the spec is rejected, and says why', () => {
      const modelConfig = makeModelConfig([
        condition('Accepted', 'False', 'unknown provider Foo'),
        condition('ResolvedRefs', 'True'),
      ]);

      expect(modelConfig.getReadiness()).toBe('notAccepted');
      expect(modelConfig.getReadinessMessage()).toBe('unknown provider Foo');
    });

    // The two verdicts are written separately: a valid spec whose Secret is
    // missing is rejected by ResolvedRefs alone.
    it('is notAccepted when a reference does not resolve, and says which', () => {
      const modelConfig = makeModelConfig([
        condition('Accepted', 'True'),
        condition('ResolvedRefs', 'False', 'secrets "kagent-opus" not found'),
      ]);

      expect(modelConfig.getReadiness()).toBe('notAccepted');
      expect(modelConfig.getReadinessMessage()).toBe(
        'secrets "kagent-opus" not found',
      );
    });

    it('is pending until both verdicts are written', () => {
      expect(makeModelConfig().getReadiness()).toBe('pending');
      expect(makeModelConfig([]).getReadiness()).toBe('pending');
      expect(
        makeModelConfig([condition('Accepted', 'True')]).getReadiness(),
      ).toBe('pending');
      expect(
        makeModelConfig([
          condition('Accepted', 'True'),
          condition('ResolvedRefs', 'Unknown'),
        ]).getReadiness(),
      ).toBe('pending');
    });

    it('is pending when the status lags the current generation', () => {
      expect(
        deriveModelConfigReadiness(
          makeModelConfig(
            [condition('Accepted', 'True'), condition('ResolvedRefs', 'True')],
            { generation: 3, observedGeneration: 2 },
          ).jsonData,
        ),
      ).toBe('pending');
    });

    it('does not report pending when observedGeneration is absent', () => {
      expect(
        makeModelConfig(
          [condition('Accepted', 'True'), condition('ResolvedRefs', 'True')],
          { observedGeneration: undefined },
        ).getReadiness(),
      ).toBe('accepted');
    });
  });
});

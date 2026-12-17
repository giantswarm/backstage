import { Harness } from '@giantswarm/backstage-plugin-kubernetes-react';
import {
  harnessChoicesOf,
  harnessTitle,
  imageNameOf,
  platformEgressRuntimeOf,
  runtimeLabel,
} from './harnesses';

function harness(
  name: string,
  spec: Record<string, unknown>,
  { namespace = 'kagent' }: { namespace?: string } = {},
): Harness {
  return new Harness(
    {
      apiVersion: 'api.kagent.dev/v1alpha3',
      kind: 'Harness',
      metadata: { name, namespace },
      spec: {
        workload: {
          image: `gsoci.azurecr.io/giantswarm/kagent/${name}-harness@sha256:0123`,
        },
        substrate: {
          workerPoolRef: { name: 'kagent' },
          snapshotPolicy: { location: `s3://snapshots/${name}` },
        },
        ...spec,
      },
    } as never,
    'gazelle',
  );
}

describe('harnessChoicesOf', () => {
  const lab = [
    harness('go', { claude: {} }),
    harness('kagent', { kagent: {} }),
    harness('claude', { claude: {} }),
    harness('elsewhere', { claude: {} }, { namespace: 'demo' }),
  ];

  it('offers every Harness of the namespace, the platform one first', () => {
    expect(harnessChoicesOf(lab, 'kagent', 'kagent')).toEqual([
      { name: 'kagent', runtime: 'kagent', imageName: 'kagent-harness' },
      { name: 'claude', runtime: 'claude', imageName: 'claude-harness' },
      { name: 'go', runtime: 'claude', imageName: 'go-harness' },
    ]);
  });

  it('carries the display name an admin set', () => {
    const annotated = new Harness(
      {
        apiVersion: 'api.kagent.dev/v1alpha3',
        kind: 'Harness',
        metadata: {
          name: 'go',
          namespace: 'kagent',
          annotations: {
            'ui.giantswarm.io/display-name': 'Claude Code with Go',
          },
        },
        spec: { claude: {}, workload: { image: 'img@sha256:0' } },
      } as never,
      'gazelle',
    );
    expect(harnessChoicesOf([annotated], 'kagent', 'kagent')).toEqual([
      expect.objectContaining({
        name: 'go',
        displayName: 'Claude Code with Go',
      }),
    ]);
  });
});

describe('imageNameOf', () => {
  it('keeps the repository name only', () => {
    expect(
      imageNameOf(
        'localhost:5001/giantswarm/klaus-toolchains/harness-go@sha256:3030',
      ),
    ).toBe('harness-go');
    expect(imageNameOf('ghcr.io/org/runtime:1.2.3')).toBe('runtime');
    expect(imageNameOf(undefined)).toBeUndefined();
  });
});

describe('runtimeLabel', () => {
  it('names each runtime family', () => {
    expect(runtimeLabel('kagent')).toBe('Declarative (Go ADK)');
    expect(runtimeLabel('claude')).toBe('Claude Code');
    expect(runtimeLabel(undefined)).toBe('Unknown runtime');
  });
});

describe('harnessTitle', () => {
  it('prefers the display name, then the runtime family', () => {
    expect(
      harnessTitle({
        name: 'go',
        runtime: 'claude',
        displayName: 'Claude Code with Go',
      }),
    ).toBe('Claude Code with Go');
    expect(harnessTitle({ name: 'go', runtime: 'claude' })).toBe('Claude Code');
  });
});

describe('platformEgressRuntimeOf', () => {
  const naming = (name?: string, inline?: 'kagent' | 'claude') => ({
    getHarnessName: () => name,
    getInlineHarnessRuntime: () => inline,
  });

  it('names the coding Harness the agent runs on, by its title', () => {
    expect(
      platformEgressRuntimeOf(
        naming('claude'),
        harness('claude', { claude: {} }),
        false,
      ),
    ).toBe('Claude Code');
  });

  it('is null for the kagent runtime, and for a Harness that could not be read', () => {
    expect(
      platformEgressRuntimeOf(
        naming('kagent'),
        harness('kagent', { kagent: {} }),
        false,
      ),
    ).toBeNull();
    expect(platformEgressRuntimeOf(naming('claude'), undefined, false)).toBe(
      null,
    );
  });

  it('is not known while the Harness is read', () => {
    expect(
      platformEgressRuntimeOf(naming('claude'), undefined, true),
    ).toBeUndefined();
  });

  it('reads an inline Harness’s runtime', () => {
    expect(
      platformEgressRuntimeOf(naming(undefined, 'claude'), undefined, false),
    ).toBe('Claude Code');
    expect(
      platformEgressRuntimeOf(naming(undefined, 'kagent'), undefined, false),
    ).toBeNull();
  });
});

import {
  MCPServer,
  MusterWorkflow,
} from '@giantswarm/backstage-plugin-muster-react';
import {
  gitOpsManagerDescription,
  isChartRendered,
  isFluxReconciled,
  qualifiedName,
  resourceKind,
  toManifestYaml,
  toMcpServerDefinition,
  toWorkflowDefinition,
} from './gitops';

function makeWorkflow(
  overrides: Record<string, unknown> = {},
  cluster = 'gazelle',
): MusterWorkflow {
  return new MusterWorkflow(
    {
      apiVersion: 'muster.giantswarm.io/v1alpha1',
      kind: 'Workflow',
      metadata: {
        name: 'deploy',
        namespace: 'agent-platform',
        ...(overrides.metadata as object),
      },
      spec: (overrides.spec as object) ?? {
        description: 'Deploys things',
        args: { cluster: { type: 'string', required: true } },
        steps: [{ id: 's1', tool: 'core_service_list', args: {} }],
      },
    } as never,
    cluster,
  );
}

function makeMcpServer(spec: Record<string, unknown>): MCPServer {
  return new MCPServer(
    {
      apiVersion: 'muster.giantswarm.io/v1alpha1',
      kind: 'MCPServer',
      metadata: { name: 'aws-root', namespace: 'agent-platform' },
      spec,
    } as never,
    'gazelle',
  );
}

describe('MCP server definitions (gitops.ts)', () => {
  // The ad-hoc edit dialog seeds itself from this and saves the result, so a
  // field missing here is a field silently dropped from an existing server.
  it('carries the sigv4 block and request metadata through a round trip', () => {
    const spec = {
      type: 'streamable-http',
      url: 'https://aws-mcp.eu-central-1.api.aws/mcp',
      autoStart: true,
      timeout: 120,
      auth: {
        type: 'sigv4',
        sigv4: {
          region: 'eu-central-1',
          roleArn: 'arn:aws:iam::123456789012:role/muster-mcp',
        },
      },
      requestMeta: { AWS_REGION: 'eu-central-1' },
    };

    expect(toMcpServerDefinition(makeMcpServer(spec))).toEqual({
      name: 'aws-root',
      ...spec,
    });
  });

  // A server stored before the rename keeps the former name: a muster without
  // requestMeta takes only that one, and a newer one reads it too.
  it('carries request metadata stored under its former name as it is', () => {
    const spec = {
      type: 'streamable-http',
      url: 'https://mcp.example.com/mcp',
      meta: { 'com.example/tenant-id': 'giantswarm' },
    };

    expect(toMcpServerDefinition(makeMcpServer(spec))).toEqual({
      name: 'aws-root',
      ...spec,
    });
  });
});

// Provenance detection itself is tested where it lives, in
// kubernetes-react's `provenance.test.ts`.
describe('workflow definitions (gitops.ts)', () => {
  it('flattens the spec into the core_workflow_* argument shape', () => {
    const def = toWorkflowDefinition(makeWorkflow());
    expect(def).toEqual({
      name: 'deploy',
      description: 'Deploys things',
      args: { cluster: { type: 'string', required: true } },
      steps: [{ id: 's1', tool: 'core_service_list', args: {} }],
    });
  });

  it('renders a Workflow manifest (kind/apiVersion from the object)', () => {
    const yaml = toManifestYaml(makeWorkflow());
    expect(yaml).toContain('kind: Workflow');
    expect(yaml).toContain('apiVersion: muster.giantswarm.io/v1alpha1');
    expect(yaml).toContain('name: deploy');
    expect(yaml).not.toContain('annotations');
  });

  it('carries the tags annotation, and no other', () => {
    const yaml = toManifestYaml(
      makeWorkflow({
        metadata: {
          annotations: {
            'ui.giantswarm.io/tags': 'oncall, Alerts',
            'kustomize.toolkit.fluxcd.io/checksum': 'abc',
          },
        },
      }),
    );
    expect(yaml).toContain(
      '  annotations:\n    ui.giantswarm.io/tags: "oncall,alerts"',
    );
    expect(yaml).not.toContain('checksum');
  });
});

describe('GitOps display helpers', () => {
  it("falls back to the class's kind for an item listed without one", () => {
    const workflow = new MusterWorkflow(
      {
        apiVersion: 'muster.giantswarm.io/v1alpha1',
        metadata: { name: 'deploy', namespace: 'agent-platform' },
        spec: { steps: [] },
      } as never,
      'gazelle',
    );
    expect(resourceKind(workflow)).toBe('Workflow');
    expect(resourceKind(makeMcpServer({}))).toBe('MCPServer');
    expect(toManifestYaml(workflow)).toContain('kind: Workflow');
  });

  it('tells a Flux-reconciled object from one installed by hand with Helm', () => {
    expect(isFluxReconciled({ fluxKustomization: 'flux-extras' })).toBe(true);
    expect(isFluxReconciled({ fluxHelmRelease: 'agent-platform' })).toBe(true);
    expect(
      isFluxReconciled({ managedBy: 'Helm', helmRelease: 'agent-platform' }),
    ).toBe(false);
  });

  it('qualifies a name with its namespace, if any', () => {
    expect(qualifiedName('flux-extras', 'flux-giantswarm')).toBe(
      'flux-giantswarm/flux-extras',
    );
    expect(qualifiedName('flux-extras')).toBe('flux-extras');
  });

  it('tells a chart-rendered object from one applied as a manifest', () => {
    expect(isChartRendered({ fluxHelmRelease: 'agent-platform-mcps' })).toBe(
      true,
    );
    expect(isChartRendered({ helmRelease: 'agent-platform' })).toBe(true);
    expect(isChartRendered({ managedBy: 'Helm' })).toBe(true);
    expect(isChartRendered({ fluxKustomization: 'flux-extras' })).toBe(false);
  });

  it('names the managing object by its kind', () => {
    expect(
      gitOpsManagerDescription({
        fluxHelmRelease: 'agent-platform-mcps',
        fluxHelmNamespace: 'agent-platform',
      }),
    ).toEqual({
      kind: 'HelmRelease',
      id: 'agent-platform/agent-platform-mcps',
      name: 'agent-platform-mcps',
      namespace: 'agent-platform',
    });
    expect(
      gitOpsManagerDescription({
        fluxKustomization: 'flux-extras',
        fluxKustomizationNamespace: 'flux-giantswarm',
      }),
    ).toEqual({
      kind: 'Kustomization',
      id: 'flux-giantswarm/flux-extras',
      name: 'flux-extras',
      namespace: 'flux-giantswarm',
    });
    expect(gitOpsManagerDescription({ managedBy: 'flux' })).toBeUndefined();
  });
});

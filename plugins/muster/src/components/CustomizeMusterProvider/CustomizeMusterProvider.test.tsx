import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { renderHook } from '@testing-library/react';
import {
  MCPServer,
  MusterWorkflow,
  TOOL_GROUP_LABEL,
} from '@giantswarm/backstage-plugin-muster-react';
import { makeTestMusterInstance } from '../MusterInstanceProvider/testInstance';
import { useMusterCustomizeCounts } from './CustomizeMusterProvider';

let mockInstance = makeTestMusterInstance();
jest.mock('../MusterInstanceProvider', () => ({
  useMusterInstance: () => mockInstance,
}));

function server(name: string, family?: string, toolGroup?: string) {
  return new MCPServer(
    {
      apiVersion: 'muster.giantswarm.io/v1alpha1',
      kind: 'MCPServer',
      metadata: {
        name,
        ...(toolGroup ? { labels: { [TOOL_GROUP_LABEL]: toolGroup } } : {}),
      },
      spec: {
        type: 'streamable-http',
        url: 'https://x.test/mcp',
        ...(family
          ? { family: { name: family, instanceArg: 'management_cluster' } }
          : {}),
      },
    } as never,
    'gazelle',
  );
}

/** Renders the hook at `address` (`?platform=show` shows the platform's). */
function renderCounts(address = '/customize/connectors') {
  return renderHook(() => useMusterCustomizeCounts(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <MemoryRouter initialEntries={[address]}>{children}</MemoryRouter>
    ),
  });
}

describe('useMusterCustomizeCounts', () => {
  it('counts a family once and the workflows, muster itself not', () => {
    mockInstance = makeTestMusterInstance({
      mcpServers: [
        server('a-kubernetes', 'kubernetes'),
        server('b-kubernetes', 'kubernetes'),
        server('github'),
      ],
      workflows: [
        new MusterWorkflow(
          {
            apiVersion: 'muster.giantswarm.io/v1alpha1',
            kind: 'Workflow',
            metadata: { name: 'wf' },
            spec: { steps: [] },
          } as never,
          'gazelle',
        ),
      ],
    });
    const { result } = renderCounts();
    expect(result.current).toEqual({
      connectors: 2,
      workflows: 1,
    });
  });

  it('holds the workflows count while their own read is pending, the servers counted', () => {
    mockInstance = makeTestMusterInstance({
      mcpServers: [server('github')],
      isLoadingWorkflows: true,
    });
    const { result } = renderCounts();
    expect(result.current).toEqual({
      connectors: 1,
      workflows: 'loading',
    });
  });

  it('leaves out what the Connectors tab hides at first: muster and the platform tool group', () => {
    mockInstance = makeTestMusterInstance({
      mcpServers: [
        server('agent-manager', undefined, 'agent-platform'),
        server('kagent', undefined, 'agent-platform'),
        server('a-kubernetes', 'kubernetes', 'infrastructure'),
        server('github'),
      ],
    });
    const { result } = renderCounts();
    // The kubernetes family and github; the list shows the others only from
    // its menu.
    expect(result.current).toEqual({ connectors: 2, workflows: 0 });
  });

  it('counts muster and the platform tool group while the list shows them', () => {
    mockInstance = makeTestMusterInstance({
      mcpServers: [
        server('agent-manager', undefined, 'agent-platform'),
        server('a-kubernetes', 'kubernetes', 'infrastructure'),
        server('github'),
      ],
    });
    const { result } = renderCounts('/customize/connectors?platform=show');
    // muster, agent-manager, the kubernetes family and github.
    expect(result.current).toEqual({ connectors: 4, workflows: 0 });
  });

  it('counts nothing where no installation runs muster', () => {
    mockInstance = makeTestMusterInstance({
      activeInstallation: undefined,
      mcpServers: [],
    });
    const { result } = renderCounts();
    expect(result.current).toEqual({
      connectors: 0,
      workflows: 0,
    });
  });

  it('says every count is still loading while muster is read', () => {
    mockInstance = makeTestMusterInstance({ isLoading: true });
    const { result } = renderCounts();
    expect(result.current).toEqual({
      connectors: 'loading',
      workflows: 'loading',
    });
  });
});

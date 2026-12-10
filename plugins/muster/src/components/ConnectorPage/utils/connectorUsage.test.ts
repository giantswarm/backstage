import { MCPServer } from '@giantswarm/backstage-plugin-muster-react';
import { usageServerNames } from './connectorUsage';

const gazelleWiki = new MCPServer(
  {
    apiVersion: 'muster.giantswarm.io/v1alpha1',
    kind: 'MCPServer',
    metadata: { name: 'wiki', namespace: 'org-gazelle' },
    spec: { type: 'streamable-http', url: 'https://wiki.example.test' },
  } as never,
  'gazelle',
);

describe('usageServerNames', () => {
  it("reads an organization's connector's usage by its own key", () => {
    expect(usageServerNames({ kind: 'server', server: gazelleWiki })).toEqual([
      'org-gazelle/wiki',
    ]);
  });
});

import type { Entity } from '@backstage/catalog-model';
import {
  catalogEntityAiPrompt,
  catalogEntityTabsOf,
  displayNameOf,
  linksOf,
  processingErrorsOf,
  refLabel,
  sourceUrlOf,
} from './catalogEntityView';

function entity(
  kind: string,
  spec: Record<string, unknown> = {},
  extra: Partial<Entity> & { status?: unknown } = {},
): Entity {
  return {
    apiVersion: 'backstage.io/v1alpha1',
    kind,
    metadata: { name: 'thing', namespace: 'default' },
    spec,
    ...extra,
  } as Entity;
}

const tabs = (e: Entity, options = { definition: true, graph: true }) =>
  catalogEntityTabsOf(e, options).map(tab => tab.title);

describe('catalogEntityTabsOf', () => {
  it('gives each kind its tabs', () => {
    expect(tabs(entity('Component', { type: 'service' }))).toEqual([
      'Overview',
      'Dependencies',
    ]);
    expect(tabs(entity('API'))).toEqual(['Overview', 'Definition']);
    expect(tabs(entity('System'))).toEqual(['Overview', 'Graph']);
    for (const kind of ['Domain', 'Resource', 'Group', 'User', 'Template']) {
      expect(tabs(entity(kind))).toEqual(['Overview']);
    }
  });

  it('gives no Dependencies to a component of type customer or template', () => {
    expect(tabs(entity('Component', { type: 'customer' }))).toEqual([
      'Overview',
    ]);
    expect(tabs(entity('Component', { type: 'template' }))).toEqual([
      'Overview',
    ]);
  });

  it('leaves out a tab the app cannot draw', () => {
    const none = { definition: false, graph: false };
    expect(tabs(entity('API'), none)).toEqual(['Overview']);
    expect(tabs(entity('System'), none)).toEqual(['Overview']);
  });
});

describe('the entity helpers', () => {
  it('names a person by their display name, anything else by its title', () => {
    expect(
      displayNameOf(
        entity('User', { profile: { displayName: 'Fern Example' } }),
      ),
    ).toBe('Fern Example');
    expect(
      displayNameOf({
        ...entity('Component'),
        metadata: { name: 'thing', title: 'The thing' },
      }),
    ).toBe('The thing');
    expect(displayNameOf(entity('Component'))).toBe('thing');
  });

  it('labels a reference by its name, its namespace where not default', () => {
    expect(refLabel('component:default/orders')).toBe('orders');
    expect(refLabel('component:platform/orders')).toBe('platform/orders');
    expect(refLabel('resource:default/db', { withKind: true })).toBe(
      'resource:db',
    );
  });

  it('reads the source URL, and only a url location', () => {
    const at = (location: string) =>
      sourceUrlOf({
        ...entity('Component'),
        metadata: {
          name: 'thing',
          annotations: { 'backstage.io/source-location': location },
        },
      });
    expect(at('url:https://github.com/example/thing/tree/main/')).toBe(
      'https://github.com/example/thing/tree/main/',
    );
    expect(at('file:/tmp/catalog-info.yaml')).toBeUndefined();
  });

  it('keeps the links with a URL, titled by their URL where untitled', () => {
    expect(
      linksOf({
        ...entity('Component'),
        metadata: {
          name: 'thing',
          links: [
            { url: 'https://example.com/a', title: 'A' },
            { url: 'https://example.com/b' },
            { url: '' },
          ],
        },
      }),
    ).toEqual([
      { url: 'https://example.com/a', title: 'A', icon: undefined },
      {
        url: 'https://example.com/b',
        title: 'https://example.com/b',
        icon: undefined,
      },
    ]);
  });

  it('reads the errors, not the warnings, of the processing status', () => {
    expect(
      processingErrorsOf(
        entity(
          'Component',
          {},
          {
            status: {
              items: [
                { level: 'error', message: 'Broken' },
                { level: 'warning', message: 'Odd' },
                { level: 'error', error: { message: 'Also broken' } },
              ],
            },
          },
        ),
      ),
    ).toEqual(['Broken', 'Also broken']);
  });
});

describe('catalogEntityAiPrompt', () => {
  it('asks for an overview of an entity the catalog reads without error', () => {
    const prompt = catalogEntityAiPrompt(
      entity(
        'API',
        { type: 'openapi', owner: 'team-a' },
        {
          relations: [{ type: 'ownedBy', targetRef: 'group:default/team-a' }],
        },
      ),
    );
    expect(prompt.troubleshoot).toBe(false);
    expect(prompt.message).toContain(
      "There is an API 'api:default/thing' in the software catalog. Its type is 'openapi'. It is owned by 'group:default/team-a'.",
    );
    expect(prompt.message).toContain('Please give me an overview');
  });

  it('asks to troubleshoot an entity the catalog reports errors for', () => {
    const prompt = catalogEntityAiPrompt(
      entity(
        'Component',
        {},
        { status: { items: [{ level: 'error', message: 'Broken' }] } },
      ),
    );
    expect(prompt.troubleshoot).toBe(true);
    expect(prompt.message).toContain(
      'The catalog reports an error for it:\n- Broken',
    );
    expect(prompt.message).toContain('Please help me troubleshoot it.');
  });
});

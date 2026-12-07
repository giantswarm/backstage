import { organizationDirectory } from '../../lib/organizations';
import type { ModelRow } from '../ModelsTable';
import { toModelListRow } from './modelListRows';

const directory = organizationDirectory([
  { namespace: 'org-acme', organization: 'acme', displayName: 'Acme' },
]);

function model(namespace: string): ModelRow {
  return {
    id: `graveler/${namespace}/sonnet`,
    installation: 'graveler',
    name: 'sonnet',
    namespace,
    displayName: 'Sonnet',
    provider: 'Anthropic',
    model: 'claude-sonnet',
    endpoint: '',
    readiness: 'accepted',
  };
}

describe('toModelListRow', () => {
  // The installation's get_info names its platform namespace: `kagent`
  // before the change-over, `public-agents` after it.
  it.each([
    ['kagent', 'public-agents'],
    ['public-agents', 'kagent'],
  ])(
    'names a model in %s, the platform namespace, Platform, and one in %s by its namespace',
    (platform, other) => {
      expect(toModelListRow(model(platform), directory, 0, platform)).toEqual(
        expect.objectContaining({ owner: 'Platform', ownerIsNamespace: false }),
      );
      expect(toModelListRow(model(other), directory, 0, platform)).toEqual(
        expect.objectContaining({ owner: other, ownerIsNamespace: true }),
      );
    },
  );

  it('names no owner while the installation is read, but an organization it knows', () => {
    expect(
      toModelListRow(model('kagent'), directory, 0, undefined, true),
    ).toEqual(expect.objectContaining({ owner: '', ownerIsNamespace: false }));
    expect(
      toModelListRow(model('org-acme'), directory, 0, undefined, true).owner,
    ).toBe('Acme');
  });
});

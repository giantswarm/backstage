import {
  FIXTURE_INDEX_PAGES,
  fixtureDataSet,
} from '@giantswarm/backstage-plugin-gs-common/fixtures';
import { musterKubernetesObjectsOf } from '.';

describe('the index of seeded states', () => {
  it('opens a workflow muster serves at every workflow path', () => {
    const page = FIXTURE_INDEX_PAGES.find(p => p.title === 'Workflow')!;
    const rows = page.rows(fixtureDataSet());
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      const [installation, name] = row.path
        .replace(/^\/customize\/workflows\//, '')
        .split('/');
      const workflow = musterKubernetesObjectsOf(installation).find(
        o => o.kind === 'Workflow' && o.metadata.name === name,
      );
      expect(workflow).toBeDefined();
      expect(row.name).toBe(name);
    }
  });
});

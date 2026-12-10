import { render, screen, within } from '@testing-library/react';

import { ObjectActionList } from './ObjectActionList';

const object = (kind: string, action: string) => ({
  apiVersion: 'v1',
  kind,
  name: 'demo1',
  namespace: 'org-acme',
  action,
});

describe('ObjectActionList', () => {
  it('lists each object on a row of its own, marked by what happens to it', () => {
    render(
      <ObjectActionList
        objects={[
          object('ConfigMap', 'would-create'),
          object('HelmRelease', 'would-update'),
          object('Secret', 'would-delete'),
          object('OCIRepository', 'refused'),
        ]}
      />,
    );
    const rows = within(
      screen.getByRole('list', { name: 'Objects' }),
    ).getAllByRole('listitem');
    expect(rows.map(row => row.textContent)).toEqual([
      'Would be createdConfigMap org-acme/demo1',
      'Would be updatedHelmRelease org-acme/demo1',
      'Would be deletedSecret org-acme/demo1',
      'refusedOCIRepository org-acme/demo1',
    ]);
    expect(
      within(rows[0]).getByRole('img', { name: 'Would be created' }),
    ).toBeInTheDocument();
    expect(
      within(rows[3]).getByRole('img', { name: 'refused' }),
    ).toBeInTheDocument();
  });
});

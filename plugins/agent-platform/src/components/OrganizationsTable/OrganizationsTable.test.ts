import {
  sortOrganizationsBy,
  type OrganizationRow,
} from './OrganizationsTable';

function row(
  installation: string,
  name: string,
  displayName?: string,
): OrganizationRow {
  return {
    id: `${installation}/${name}`,
    installation,
    name,
    label: displayName ?? name,
    notReady: false,
    isAdmin: false,
  };
}

describe('sortOrganizationsBy', () => {
  it('breaks ties by the label shown, then the name, then the environment, ascending', () => {
    const rows = [
      row('meadow', 'zeta', 'Billing'),
      row('fennel', 'payments'),
      row('meadow', 'alpha', 'Billing'),
      row('fennel', 'alpha', 'Billing'),
    ];

    expect(
      sortOrganizationsBy(rows, {
        column: 'installation',
        direction: 'descending',
      }).map(r => r.id),
    ).toEqual([
      'meadow/alpha',
      'meadow/zeta',
      'fennel/alpha',
      'fennel/payments',
    ]);
  });

  it('sorts by the label shown, not the name', () => {
    const rows = [
      row('fennel', 'a-name', 'Zebra'),
      row('fennel', 'z-name', 'Apple'),
    ];

    expect(
      sortOrganizationsBy(rows, { column: 'name', direction: 'ascending' }).map(
        r => r.label,
      ),
    ).toEqual(['Apple', 'Zebra']);
  });
});

import { screen } from '@testing-library/react';
import { renderInTestApp } from '@backstage/test-utils';

import {
  NoRepositoryListAlert,
  REPOSITORY_LISTS_URL,
} from './NoRepositoryListAlert';

const solutions = {
  team: 'solutions',
  path: 'repositories/team-solutions.yaml',
};
const sales = { team: 'sales', path: 'repositories/team-sales.yaml' };

/** bui's Alert carries no role: its status is a data attribute. */
const alertTitled = (title: string) =>
  screen.getByText(title).closest('[data-status]') as HTMLElement;

describe('NoRepositoryListAlert', () => {
  it("is a note when the person's other teams answered, and says they are not affected", async () => {
    await renderInTestApp(
      <NoRepositoryListAlert
        missing={[solutions]}
        ownTeams={['falcon', 'solutions']}
        othersAnswered
      />,
    );

    const alert = alertTitled('No repository list for solutions');
    expect(alert).toHaveAttribute('data-status', 'info');
    expect(alert).toHaveTextContent(
      "You're in the GitHub team team-solutions, but giantswarm/github has no repositories/team-solutions.yaml, so marge doesn't sweep it. Your other teams are not affected: Classify now, Preview sweep and Approve and merge work for them.",
    );
    expect(
      screen.getByRole('link', {
        name: /repositories\/ of giantswarm\/github/,
      }),
    ).toHaveAttribute('href', REPOSITORY_LISTS_URL);
  });

  it('is a warning when no team in view answered', async () => {
    await renderInTestApp(
      <NoRepositoryListAlert
        missing={[solutions]}
        ownTeams={['solutions']}
        othersAnswered={false}
      />,
    );

    const alert = alertTitled('No repository list for solutions');
    expect(alert).toHaveAttribute('data-status', 'warning');
    expect(alert).toHaveTextContent(
      "You're in the GitHub team team-solutions, but giantswarm/github has no repositories/team-solutions.yaml, so marge doesn't sweep it.",
    );
    expect(alert).not.toHaveTextContent('not affected');
  });

  it('lists several teams, and does not place the person in a team they are not in', async () => {
    await renderInTestApp(
      <NoRepositoryListAlert
        missing={[solutions, sales]}
        ownTeams={['falcon']}
        othersAnswered
      />,
    );

    const alert = alertTitled('No repository list for solutions and sales');
    expect(alert).toHaveAttribute('data-status', 'info');
    expect(alert).toHaveTextContent(
      "giantswarm/github has no repositories/team-solutions.yaml or repositories/team-sales.yaml, so marge doesn't sweep the GitHub teams team-solutions and team-sales. The other teams in view are not affected",
    );
    expect(alert).not.toHaveTextContent("You're in");
  });
});

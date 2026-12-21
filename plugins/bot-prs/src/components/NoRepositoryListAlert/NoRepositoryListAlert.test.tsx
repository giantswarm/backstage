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
        answeredTeams={['falcon']}
      />,
    );

    const alert = alertTitled('No repository list for solutions');
    expect(alert).toHaveAttribute('data-status', 'info');
    expect(alert).toHaveTextContent(
      "You're in the GitHub team team-solutions, but giantswarm/github has no repositories/team-solutions.yaml, or marge can't read it, so marge doesn't sweep the team. Your other teams are not affected: Classify now, Preview sweep and Approve and merge work for them.",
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
        answeredTeams={[]}
      />,
    );

    const alert = alertTitled('No repository list for solutions');
    expect(alert).toHaveAttribute('data-status', 'warning');
    expect(alert).toHaveTextContent(
      "You're in the GitHub team team-solutions, but giantswarm/github has no repositories/team-solutions.yaml, or marge can't read it, so marge doesn't sweep the team.",
    );
    expect(alert).not.toHaveTextContent('not affected');
  });

  it('lists several teams, and does not place the person in a team they are not in', async () => {
    await renderInTestApp(
      <NoRepositoryListAlert
        missing={[solutions, sales]}
        ownTeams={['falcon']}
        answeredTeams={['bumblebee']}
      />,
    );

    const alert = alertTitled('No repository list for solutions and sales');
    expect(alert).toHaveAttribute('data-status', 'info');
    expect(alert).toHaveTextContent(
      "giantswarm/github has no repositories/team-solutions.yaml or repositories/team-sales.yaml, or marge can't read them, so marge doesn't sweep the GitHub teams team-solutions and team-sales. The other teams in view are not affected",
    );
    expect(alert).not.toHaveTextContent("You're in");
  });

  it("does not speak of the person's other teams when only other people's teams answered", async () => {
    // All teams, for someone whose only team has no repository list.
    await renderInTestApp(
      <NoRepositoryListAlert
        missing={[solutions]}
        ownTeams={['solutions']}
        answeredTeams={['bumblebee', 'falcon']}
      />,
    );

    const alert = alertTitled('No repository list for solutions');
    expect(alert).toHaveAttribute('data-status', 'info');
    expect(alert).toHaveTextContent(
      'The other teams in view are not affected: Classify now, Preview sweep and Approve and merge work for them.',
    );
    expect(alert).not.toHaveTextContent('Your other teams');
  });
});

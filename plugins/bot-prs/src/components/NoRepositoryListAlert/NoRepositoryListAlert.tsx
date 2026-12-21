import { Alert } from '@backstage/ui';
import { ExternalLink } from '@giantswarm/backstage-plugin-ui-react';

/** Where giantswarm/github keeps the teams' repository lists. */
export const REPOSITORY_LISTS_URL =
  'https://github.com/giantswarm/github/tree/main/repositories';

export type MissingRepositoryList = {
  /** The team as the page names it, without `team-`. */
  team: string;
  /** The file marge looked for, as its refusal names it. */
  path: string;
};

/** "a", "a and b", "a, b and c". */
function listed(names: string[], conjunction: 'and' | 'or'): string {
  if (names.length <= 1) {
    return names.join('');
  }
  return `${names.slice(0, -1).join(', ')} ${conjunction} ${names[names.length - 1]}`;
}

/**
 * The teams in view that marge does not sweep, because giantswarm/github has
 * no repository list for them, or marge cannot read it: a GitHub team the
 * catalog carries as a team and that owns no repositories there. It says
 * which file is missing, and that the other teams' PRs can still be
 * classified and swept: an info note when another team answered, a warning
 * when none did.
 */
export function NoRepositoryListAlert({
  missing,
  ownTeams,
  answeredTeams,
}: {
  missing: MissingRepositoryList[];
  /** The teams the person is a member of. */
  ownTeams: string[];
  /** The teams in view that answered with their queue. */
  answeredTeams: string[];
}) {
  const several = missing.length > 1;
  const githubTeams = `GitHub team${several ? 's' : ''} ${listed(
    missing.map(entry => `team-${entry.team}`),
    'and',
  )}`;
  const paths = listed(
    missing.map(entry => entry.path),
    'or',
  );
  const it = several ? 'them' : 'it';
  const isOwn = missing.every(entry => ownTeams.includes(entry.team));
  // "Your other teams" only when the person has another team that answered:
  // on All teams their only team may be the one without a list.
  const ownAnswered = answeredTeams.some(team => ownTeams.includes(team));
  const othersAnswered = answeredTeams.length > 0;

  const unread = `giantswarm/github has no ${paths}, or marge can't read ${it}`;
  const gap = isOwn
    ? `You're in the ${githubTeams}, but ${unread}, so marge doesn't sweep ${
        several ? 'these teams' : 'the team'
      }.`
    : `${unread}, so marge doesn't sweep the ${githubTeams}.`;
  let others = '';
  if (ownAnswered) {
    others =
      ' Your other teams are not affected: Classify now, Preview sweep and Approve and merge work for them.';
  } else if (othersAnswered) {
    others =
      ' The other teams in view are not affected: Classify now, Preview sweep and Approve and merge work for them.';
  }

  return (
    <Alert
      status={othersAnswered ? 'info' : 'warning'}
      icon
      title={`No repository list for ${listed(
        missing.map(entry => entry.team),
        'and',
      )}`}
      description={
        <>
          {gap}
          {others} A team&apos;s repository list is its file in{' '}
          <ExternalLink href={REPOSITORY_LISTS_URL} display="inline">
            repositories/ of giantswarm/github
          </ExternalLink>
          .
        </>
      }
    />
  );
}

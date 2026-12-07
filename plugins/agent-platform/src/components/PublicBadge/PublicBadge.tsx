import { Badge } from '@backstage/ui';
import { InfoHint } from '@giantswarm/backstage-plugin-ui-react';

import {
  PUBLIC_BADGE,
  publicBadgeDescription,
  type PublicBadgeNoun,
  type PublicOwner,
} from '../../lib/publicNamespaces';

export type PublicBadgeProps = {
  /** The organization whose public namespace shares it. */
  owner: PublicOwner;
  /**
   * What it is: an agent, a connector, the model public agents run on, or
   * the spend of the public agents.
   */
  noun?: PublicBadgeNoun;
};

/**
 * The Public badge of an agent or a connector of an organization's public
 * namespace, with an info icon that says what it means: who shares it with
 * everyone, and that it may use the organization's credentials. The icon is
 * a button (`InfoHint`): its tooltip shows on hover and keyboard focus, and a
 * press opens the same text. Where the badge sits under a link's hit area,
 * which no tooltip of its own reaches, the row says the meaning instead.
 */
export function PublicBadge({ owner, noun = 'agent' }: PublicBadgeProps) {
  return (
    <>
      <Badge size="small">{PUBLIC_BADGE}</Badge>{' '}
      <InfoHint label="What Public means" size="medium">
        {publicBadgeDescription(owner, noun)}
      </InfoHint>
    </>
  );
}

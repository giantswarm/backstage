import { useQueryClient } from '@tanstack/react-query';
import { useTrackedMutation } from '@giantswarm/backstage-plugin-analytics-react';
import { MusterInputNotAcceptedError } from '@giantswarm/backstage-plugin-muster-react';

import type { SkillManagerListing } from '../lib/skillManager';
import { skillManagerListingQueryKey } from './useSkillCatalog';
import { useSkillSource } from './useSkillSource';

export type ConnectSkillSources = {
  connect: () => void;
  isConnecting: boolean;
  /** Why it failed; undefined when the person cancelled. */
  error?: Error;
};

/**
 * Connects the Git host whose private skill repositories the catalog of
 * `installation` leaves out, as the person, and puts the answer in the
 * catalog's place. For a catalog skill-manager answered. A release that does
 * not know `connect` lists as before and asks nothing, which is an error here:
 * the click would otherwise change nothing without a word.
 */
export function useConnectSkillSources(
  installation?: string,
): ConnectSkillSources {
  const source = useSkillSource(installation);
  const queryClient = useQueryClient();
  const client = source.kind === 'skill-manager' ? source.client : undefined;
  const { mutate, isPending, error } = useTrackedMutation({
    mutationFn: async () => {
      if (!client) {
        return undefined;
      }
      const asked = queryClient.getQueryData<SkillManagerListing>(
        skillManagerListingQueryKey(client.installation),
      )?.grantRequired?.app;
      const listing = await client.connectAndListSkills();
      if (asked && listing.grantRequired?.app === asked) {
        throw new Error(
          `The skill-manager of ${client.installation} did not ask for the sign-in: it needs a newer release.`,
        );
      }
      return listing;
    },
    onSuccess: listing => {
      if (client && listing) {
        queryClient.setQueryData(
          skillManagerListingQueryKey(client.installation),
          listing,
        );
      }
    },
    event: null,
    untrackedReason: 'An authentication step, not a portal action.',
  });
  return {
    connect: () => mutate(),
    isConnecting: isPending,
    ...(error && !(error instanceof MusterInputNotAcceptedError)
      ? { error }
      : {}),
  };
}

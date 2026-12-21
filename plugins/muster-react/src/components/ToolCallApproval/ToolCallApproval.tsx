import { useState } from 'react';
import { Alert, Button, Flex, Text } from '@backstage/ui';
import {
  FactList,
  InfoCard,
  TechnicalDetailsFoldOut,
} from '@giantswarm/backstage-plugin-ui-react';
import type { MusterElicitationAction } from '@giantswarm/backstage-plugin-gs-common';

import type { PendingToolCallApproval } from '../../hooks/useToolCallApproval';
import { useMusterPluginApi } from '../../hooks/useMusterPluginApi';

export type ToolCallApprovalProps = {
  pending: PendingToolCallApproval;
  /**
   * The person decided the request at `url` (`accept` once approved), or
   * gave up (`cancel`).
   */
  onSettled: (action: MusterElicitationAction, url: string) => void;
  /** What the call does, in the page's words, e.g. "Deploy hello-world to demo01". */
  summary?: string;
};

/**
 * The approval muster asks for before a call the person started, decided
 * where they started it: the request as muster's page shows it (its
 * arguments under Technical details, write-only ones hidden by muster), and
 * Approve or Decline, which decide it as the person with the digest of the
 * view shown. A decision muster refuses is shown in its words, with Cancel.
 * Each request starts afresh: the next one in a queue never shows the one
 * before's refusal.
 */
export function ToolCallApproval(props: ToolCallApprovalProps) {
  return <ApprovalCard key={props.pending.url} {...props} />;
}

function ApprovalCard({ pending, onSettled, summary }: ToolCallApprovalProps) {
  const musterApi = useMusterPluginApi();
  const [deciding, setDeciding] = useState<'approve' | 'decline'>();
  const [refusal, setRefusal] = useState<string>();
  const { view } = pending;

  const decide = async (decision: 'approve' | 'decline') => {
    if (!musterApi) {
      return;
    }
    setDeciding(decision);
    setRefusal(undefined);
    try {
      const result = await musterApi.decideApproval(
        pending.url,
        decision,
        view.digest,
        pending.installation,
      );
      if ('refusal' in result) {
        setRefusal(result.refusal.message);
        return;
      }
      onSettled(
        result.status === 'approved' ? 'accept' : 'decline',
        pending.url,
      );
    } catch (error) {
      setRefusal((error as Error).message);
    } finally {
      setDeciding(undefined);
    }
  };

  return (
    <InfoCard
      title="Approve this action"
      titleAs="h3"
      dividers
      data-testid="tool-call-approval"
      footerActions={
        <Flex gap="2">
          {refusal ? (
            <Button
              variant="secondary"
              onPress={() => onSettled('cancel', pending.url)}
            >
              Cancel
            </Button>
          ) : (
            <>
              <Button
                variant="secondary"
                onPress={() => void decide('decline')}
                isDisabled={Boolean(deciding)}
              >
                {deciding === 'decline' ? 'Declining…' : 'Decline'}
              </Button>
              <Button
                variant="primary"
                onPress={() => void decide('approve')}
                isDisabled={Boolean(deciding)}
              >
                {deciding === 'approve' ? 'Approving…' : 'Approve'}
              </Button>
            </>
          )}
        </Flex>
      }
    >
      <Flex direction="column" gap="3">
        <Text as="p" variant="body-medium">
          {summary ?? view.message}
        </Text>
        <Text as="p" variant="body-small" color="secondary">
          {view.connector?.displayName ?? view.tool.name} asks a person before{' '}
          {view.tool.title} runs. Nothing is written until you approve.
        </Text>
        {refusal && (
          <Alert
            status="danger"
            title="muster did not take the decision"
            description={refusal}
          />
        )}
        {view.arguments.length > 0 && (
          <TechnicalDetailsFoldOut
            title="What muster shows for approval"
            defaultExpanded={false}
          >
            <FactList
              facts={view.arguments.map(argument => ({
                label: argument.label,
                value: argument.value,
              }))}
              preserveWhitespace
              maxWidth={null}
            />
          </TechnicalDetailsFoldOut>
        )}
      </Flex>
    </InfoCard>
  );
}

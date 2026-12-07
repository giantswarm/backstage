import { Alert } from '@backstage/ui';

/**
 * Why a write dialog offers only Close now: a fresh read took every write of
 * the agent away while the dialog was open (its ownership turned uncertain,
 * say), so it writes nothing, live or by pull request. `reason` is the page's
 * sentence for it (`agentManagerAbsenceReason`).
 */
export function AgentWritesWithdrawnAlert({ reason }: { reason: string }) {
  return (
    <Alert
      status="info"
      icon
      title="You can no longer change this agent"
      description={reason}
    />
  );
}

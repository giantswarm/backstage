import { Alert } from '@backstage/ui';

export function PendingConnectorsNotice({
  names,
}: {
  names: readonly string[];
}) {
  if (names.length === 0) {
    return null;
  }
  return (
    <Alert
      status="info"
      title="Connectors pending"
      description={`${names.join(', ')}: connecting for your session. Tools refresh automatically.`}
    />
  );
}

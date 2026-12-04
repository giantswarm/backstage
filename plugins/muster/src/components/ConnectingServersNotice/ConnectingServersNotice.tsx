import { Alert } from '@backstage/ui';

export function ConnectingServersNotice({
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
      title="Connecting to connectors"
      description={`${names.join(', ')}: connecting for your session. Tools refresh automatically.`}
    />
  );
}

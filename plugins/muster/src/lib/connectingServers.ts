import type { PollingQuery } from '@giantswarm/backstage-plugin-ui-react';
import { connectorAuthName } from './connectorKey';
import type { ServerPageRow } from './serverGrouping';
import type { MCPServer } from './k8s';

export function connectingServersRefetchInterval(
  query: PollingQuery<{ connecting?: string[] }>,
): number | false {
  if (query.state.status === 'error') {
    return false;
  }
  return query.state.data?.connecting?.length ? 3_000 : false;
}

export function connectingServersForRow(
  row: ServerPageRow,
  connecting: readonly string[] = [],
): string[] {
  let servers: MCPServer[] = [];
  if (row.kind === 'server') {
    servers = [row.server];
  } else if (row.kind === 'family') {
    servers = row.servers;
  }
  const names = new Set(servers.map(connectorAuthName));
  return connecting.filter(name => names.has(name));
}

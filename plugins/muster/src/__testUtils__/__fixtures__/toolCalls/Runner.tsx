import { type MusterApi } from '@giantswarm/backstage-plugin-muster-react';

function Runner({ api, tool }: { api: MusterApi; tool: string }) {
  api.callTool(tool, {});
  return null;
}

export function Page({ api }: { api: MusterApi }) {
  return <Runner api={api} tool="core_from_jsx" />;
}

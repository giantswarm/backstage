import { lazy, Suspense, useEffect, useState } from 'react';
import { configApiRef, useApi } from '@backstage/core-plugin-api';

// A constant condition, so a production build drops the import and the chunk.
const LazyAgentation =
  process.env.NODE_ENV === 'development'
    ? lazy(() =>
        // A devDependency: development builds only.
        // eslint-disable-next-line @backstage/no-undeclared-imports
        import('agentation').then(m => ({ default: m.Agentation })),
      )
    : null;

// The agentation MCP server's default address.
const MCP_ENDPOINT = 'http://localhost:4747';

/**
 * The agentation toolbar (https://www.agentation.com/) for annotating the
 * page for a coding agent: in fixture mode of a development build only.
 */
export const AgentationToolbar = () => {
  const configApi = useApi(configApiRef);
  const enabled =
    LazyAgentation !== null &&
    Boolean(configApi.getOptionalBoolean('gs.fixtures'));
  const [container, setContainer] = useState<HTMLElement | null>(null);
  // undefined while checking, null when no server answers.
  const [endpoint, setEndpoint] = useState<string | null | undefined>();

  // react-aria makes everything outside an open modal inert, except elements
  // marked as its top layer, as its toasts are.
  useEffect(() => {
    if (!enabled) return undefined;
    const element = document.createElement('div');
    element.setAttribute('data-react-aria-top-layer', 'true');
    // Not part of the portal's layout: the layout check leaves it out.
    element.setAttribute('data-layout-check', 'ignore');
    document.body.appendChild(element);
    setContainer(element);
    return () => element.remove();
  }, [enabled]);

  // Given an endpoint, the toolbar checks it every 10 seconds, so it gets one
  // only when the server runs as the page loads.
  useEffect(() => {
    if (!enabled) return undefined;
    let active = true;
    // As long as agentation-mcp's own `doctor` waits.
    fetch(`${MCP_ENDPOINT}/health`, { signal: AbortSignal.timeout(2000) })
      .then(response => response.ok)
      .catch(() => false)
      .then(ok => {
        if (active) setEndpoint(ok ? MCP_ENDPOINT : null);
      });
    return () => {
      active = false;
    };
  }, [enabled]);

  if (!LazyAgentation || !container || endpoint === undefined) {
    return null;
  }
  return (
    <Suspense fallback={null}>
      <LazyAgentation
        portalContainer={container}
        endpoint={endpoint ?? undefined}
      />
    </Suspense>
  );
};

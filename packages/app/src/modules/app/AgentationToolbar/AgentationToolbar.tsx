import { lazy, Suspense, useEffect, useState } from 'react';
import { configApiRef, useApi } from '@backstage/core-plugin-api';

// A constant condition, so a production build drops the import and the chunk.
const LazyAgentation =
  process.env.NODE_ENV === 'development'
    ? lazy(() => import('agentation').then(m => ({ default: m.Agentation })))
    : null;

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

  // react-aria makes everything outside an open modal inert, except elements
  // marked as its top layer, as its toasts are.
  useEffect(() => {
    if (!enabled) return undefined;
    const element = document.createElement('div');
    element.setAttribute('data-react-aria-top-layer', 'true');
    document.body.appendChild(element);
    setContainer(element);
    return () => element.remove();
  }, [enabled]);

  if (!LazyAgentation || !container) {
    return null;
  }
  return (
    <Suspense fallback={null}>
      <LazyAgentation portalContainer={container} />
    </Suspense>
  );
};

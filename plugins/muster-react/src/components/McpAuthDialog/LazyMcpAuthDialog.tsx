import { lazy } from 'react';

/**
 * `McpAuthDialog`, loaded on its first render: for a component mounted on
 * every page, such as muster's `McpSignInProvider`, where the dialog (and its
 * per-server sign-in) is rarely opened. Render it under `<Suspense>`.
 */
export const LazyMcpAuthDialog = lazy(() =>
  import('./McpAuthDialog').then(m => ({
    default: m.McpAuthDialog,
  })),
);

# gs-react

Web library shared by the Giant Swarm frontend plugins: the signed-in config, the ID token's lifetime, the Usage screen's time window, and the blueprints with which other plugins attach to the gs plugin's pages.

## The signed-in config

The Dev Portal ships two tiers of configuration to the browser:

- The **public config** in the unauthenticated `index.html`: every path a
  `config.d.ts` marks `@visibility frontend`. Anyone who can reach the portal
  reads it, signed in or not, so it holds only what the sign-in page needs
  (`app.baseUrl`, `backend.baseUrl`, `auth.*`, `gs.authProvider`, the sign-in
  cards, the app shell).
- The **signed-in config** served by the authenticated `GET /api/gs/config`:
  the allowlisted paths of the gs-backend plugin's `SIGNED_IN_CONFIG_PATHS`,
  in app-config shape. Everything else a Giant Swarm plugin reads in the
  browser comes from here, after the main sign-in.

This package is the frontend side of the second tier: a module-level source
the gs plugin's `SignedInConfigLoader` publishes into once after sign-in, read
by React components through `useSignedInConfig()` and by the utility APIs
built at app boot through `getSignedInConfig()`.

```tsx
import { useSignedInConfig } from '@giantswarm/backstage-plugin-gs-react';

function FriendlyLabels() {
  const { config, isLoading } = useSignedInConfig();
  const labels = config?.getOptionalConfigArray('gs.friendlyLabels');
  // ...
}
```

```ts
import { getSignedInConfig } from '@giantswarm/backstage-plugin-gs-react';

// In a utility API constructed before sign-in: resolves once the config
// has loaded, so call it only on paths that run after sign-in.
const config = await getSignedInConfig();
```

To read a new key in the browser: leave its `config.d.ts` entry at the
default (backend) visibility, add the path to `SIGNED_IN_CONFIG_PATHS` and read
it through this package. `@visibility frontend` is reserved for what the
sign-in page itself needs.

## The Usage screen's time window

`usageWindow` holds the time window the Usage pages show (the last N days or
a calendar month), its URL parameter (`USAGE_WINDOW_PARAM`, parsed and
written by `parseUsageWindowParam` and `formatUsageWindowParam`), the options
offered and the labels for them, for every plugin that shows or links to
usage.

## Columns on the Installations page

The gs plugin's Installations page (`page:gs/installations`) takes columns
from other plugins through its `columns` input. A plugin attaches them with
`InstallationColumnsBlueprint`, whose `useColumns` hook returns
`InstallationColumns`: the columns (`TableColumn<InstallationRow>[]`),
appended after the page's own, and an optional `notice` shown above the
table. `InstallationRow` has the shape of `CatalogTableRow` of
`@backstage/plugin-catalog`; `UseInstallationColumns` is the hook's type and
`installationColumnsDataRef` the extension data the page reads.

```tsx
import { InstallationColumnsBlueprint } from '@giantswarm/backstage-plugin-gs-react';

const capabilityColumns = InstallationColumnsBlueprint.make({
  name: 'capabilities',
  params: { useColumns: useInstallationCapabilityColumns },
});
```

The page calls every attached hook on each render; the set of extensions is
fixed when the app starts, so the hooks always run in the same order. A
deployment without the contributing plugin shows the table without its
columns. The platform-capabilities plugin attaches its capability columns
this way.

import '@backstage/cli/asset-types';
import ReactDOM from 'react-dom/client';
import { fixtureScenarioOfPage } from '@giantswarm/backstage-plugin-gs-common';
import { captureInstallPrompt } from '@giantswarm/backstage-plugin-ui-react';
import app from './App';
import { registerServiceWorker } from './pwa/registerServiceWorker';
import { dropEdgeToEdgeOnAndroid } from './pwa/viewportFit';
import '@backstage/ui/css/styles.css';
// Local bui fixes; must load after the bui stylesheet above.
import './bui-overrides.css';

// Fixture mode's scenario (docs/fixtures.md), read before the app renders, so
// a redirect that drops the `fixtures` parameter cannot lose it.
if (process.env.NODE_ENV !== 'production') {
  fixtureScenarioOfPage();
}

// Installable as an app (manifest.json, public/sw.js). The browser's install
// prompt fires early and only once per load, so it is caught before the app
// renders; the Agent Platform home offers it on phones.
captureInstallPrompt();
registerServiceWorker();

// Edge-to-edge (index.html's viewport-fit=cover) on iOS only: on Android the
// page can run under the navigation buttons with no inset to clear them.
dropEdgeToEdgeOnAndroid();

// In new frontend system, app is a React element, not a component
ReactDOM.createRoot(document.getElementById('root')!).render(app);

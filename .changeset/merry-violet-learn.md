---
'@giantswarm/backstage-plugin-gs-react': minor
'@giantswarm/backstage-plugin-gs': patch
'@giantswarm/backstage-plugin-platform-capabilities': minor
'@giantswarm/backstage-plugin-muster-backend': patch
---

The Installations page (`page:gs/installations`) takes the columns of other plugins through its `columns` input, and platform-capabilities attaches its capability columns there instead of being imported by gs. `gs-react` adds `InstallationColumnsBlueprint`, `installationColumnsDataRef` and the types `InstallationColumns`, `InstallationRow` and `UseInstallationColumns`. BREAKING (`@giantswarm/backstage-plugin-platform-capabilities`): `useInstallationCapabilityColumns` and `InstallationCapabilityColumns` are no longer exported; the plugin's `installation-columns:platform-capabilities/capabilities` extension provides the columns. gs no longer declares a dependency on the flux plugin, and muster-backend declares its dependency on gs-common.

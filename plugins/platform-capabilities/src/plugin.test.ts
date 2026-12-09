import { createExtensionTester } from '@backstage/frontend-test-utils';
import { InstallationColumnsBlueprint } from '@giantswarm/backstage-plugin-gs-react';
import { useInstallationCapabilityColumns } from './components/columns';
import { platformCapabilitiesPlugin } from './plugin';

describe('installation-columns:platform-capabilities/capabilities', () => {
  // The plugin's type does not carry its extension ids.
  const extension = platformCapabilitiesPlugin.getExtension(
    'installation-columns:platform-capabilities/capabilities' as never,
  ) as unknown as ReturnType<typeof InstallationColumnsBlueprint.make>;

  it('attaches the capability columns to the Installations page', () => {
    expect(String(extension)).toContain(
      'attachTo=page:gs/installations@columns',
    );
    expect(
      createExtensionTester(extension).get(
        InstallationColumnsBlueprint.dataRefs.hook,
      ),
    ).toBe(useInstallationCapabilityColumns);
  });

  it('is enabled: the columns follow the api, which is disabled by default', () => {
    expect(String(extension)).not.toContain('disabled=true');
  });
});

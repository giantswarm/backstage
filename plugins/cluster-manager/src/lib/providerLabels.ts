/**
 * How the provider lines of `list_releases` read in the portal, by the id
 * cluster-manager names them with (the Release CRs' prefix).
 */
const PROVIDER_LABELS: Record<string, string> = {
  aws: 'AWS',
  eks: 'EKS',
  azure: 'Azure',
  vsphere: 'vSphere',
  'cloud-director': 'VMware Cloud Director',
  gcp: 'Google Cloud',
};

/** A provider line's label: the known ones by name, any other by its id. */
export function providerLabel(id: string): string {
  return PROVIDER_LABELS[id] ?? id;
}

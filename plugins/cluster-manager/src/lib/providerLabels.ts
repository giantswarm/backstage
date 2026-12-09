/**
 * How the provider lines of `list_releases` read in the portal, by the id
 * cluster-manager names them with (the Release CRs' prefix).
 */
const PROVIDER_LABELS: Record<string, string> = {
  aws: 'AWS',
  eks: 'EKS',
  azure: 'Azure',
  aks: 'AKS',
  proxmox: 'Proxmox',
  vsphere: 'vSphere',
  'cloud-director': 'VMware Cloud Director',
  gcp: 'Google Cloud',
};

/** A provider line's label: the known ones by name, any other by its id. */
export function providerLabel(id: string): string {
  return PROVIDER_LABELS[id] ?? id;
}

/** Where Giant Swarm keeps each cluster release's notes, one directory per provider. */
const RELEASES_TREE = 'https://github.com/giantswarm/releases/tree/master';

/**
 * The providers whose directory in giantswarm/releases is not named by their
 * id. The repository's provider directories are aks, azure, capa,
 * cloud-director, eks, proxmox and vsphere: only aws differs.
 */
const RELEASES_DIRECTORIES: Record<string, string> = {
  aws: 'capa',
};

/** The release notes of a provider's release: its directory in giantswarm/releases. */
export function releaseNotesUrl(provider: string, version: string): string {
  const directory = RELEASES_DIRECTORIES[provider] ?? provider;
  return `${RELEASES_TREE}/${directory}/v${version.replace(/^v/, '')}`;
}

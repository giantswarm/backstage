import type {
  AgentManagerAgent,
  AgentManagerInfo,
  AgentPluginEntry,
  AgentSkillEntry,
  SkillsGitHost,
} from './agentManager';
import { listOf } from './listOf';
import { canonicalRepoUrl, normalizedRepoUrl, repoSlug } from './skills';

/** The host `skillsGitAuthSecretName` is for; `skillsGitHosts` has the others. */
const INSTALLATION_GIT_HOST = 'github.com';

/** A private repository, by its display name and its Git host. */
export type PrivateSource = { name: string; host: string };

/** The host of a repository URL, with its port unless that is the default. */
function gitHostOf(repoUrl: string): string {
  try {
    return new URL(repoUrl).host;
  } catch {
    return '';
  }
}

/**
 * The private repositories among the git sources of an agent's skills and
 * plugins, in first-seen order, each once. A repository is private when the
 * skill catalog read it so (`useSkillCatalog`'s `privateRepositories`,
 * canonical URLs).
 */
export function privateSourcesOf(
  sources: { skills?: AgentSkillEntry[]; plugins?: AgentPluginEntry[] },
  privateRepositories: ReadonlySet<string>,
): PrivateSource[] {
  const urls = [
    ...(sources.skills ?? []).map(entry =>
      'git' in entry ? entry.git.url : undefined,
    ),
    ...(sources.plugins ?? []).map(entry => entry.git?.url),
  ];
  const found = new Map<string, PrivateSource>();
  for (const url of urls) {
    const key = url && canonicalRepoUrl(url);
    if (key && privateRepositories.has(key) && !found.has(key)) {
      const name = repoSlug(normalizedRepoUrl(url));
      found.set(key, { name, host: gitHostOf(key) });
    }
  }
  return [...found.values()];
}

/**
 * An agent's skills credential for a Git host, from the chart values
 * agent-manager reports back: `skillsGitAuthSecretRef` where all its sources
 * are on one host, else the host's entry of `skillsGitAuthSecretRefs`;
 * undefined when it has none.
 */
export function agentSkillsSecretOf(
  agent: Pick<AgentManagerAgent, 'values'> | undefined,
  host: string = INSTALLATION_GIT_HOST,
): string | undefined {
  const refs = agent?.values?.skillsGitAuthSecretRefs;
  const ref = Array.isArray(refs)
    ? refs.find(entry => entry?.host === host)
    : agent?.values?.skillsGitAuthSecretRef;
  if (ref && typeof ref === 'object' && 'name' in ref) {
    const name = (ref as { name?: unknown }).name;
    return typeof name === 'string' && name ? name : undefined;
  }
  return undefined;
}

/**
 * How an agent on the installation fetches its private GitHub skills, as
 * agent-manager's `get_info` reports it: with the installation's credential
 * Secret (agent-manager composes it for every agent with a git skill that
 * names none of its own), whose minted token may have failed to refresh, or
 * with nothing — an anonymous fetch a private repository refuses.
 */
export type SkillsCredential =
  | { kind: 'none' }
  | { kind: 'agent'; secretName: string }
  | { kind: 'installation'; secretName: string; refreshError?: string };

/**
 * `agentSecretName` is an edited agent's own credential
 * (`skillsGitAuthSecretRef.name` in its values): an update keeps it.
 */
export function skillsCredentialOf(
  info: Pick<AgentManagerInfo, 'skillsGitAuthSecretName' | 'skillsGitAuthMint'>,
  agentSecretName?: string,
): SkillsCredential {
  const secretName = info.skillsGitAuthSecretName;
  if (agentSecretName && agentSecretName !== secretName) {
    return { kind: 'agent', secretName: agentSecretName };
  }
  if (!secretName) {
    return { kind: 'none' };
  }
  const refreshError = info.skillsGitAuthMint?.error || undefined;
  return { kind: 'installation', secretName, refreshError };
}

/** What the wizard says about the credential for the picked private skills. */
export type PrivateSkillsNote = {
  status: 'info' | 'warning';
  title: string;
  description: string;
};

/** "a and b are private". */
function arePrivate(sources: PrivateSource[]): string {
  return `${listOf(sources.map(source => source.name))} ${
    sources.length === 1 ? 'is a private repository' : 'are private'
  }`;
}

/**
 * One note per Git host the picked private skills are on: the agent fetches
 * them with its own credential for the host, else with the installation's.
 */
export function privateSkillsNotesOf(options: {
  privateSources: PrivateSource[];
  info: Parameters<typeof skillsCredentialOf>[0] &
    Pick<AgentManagerInfo, 'skillsGitHosts'>;
  /** The agent being edited. */
  agent?: Pick<AgentManagerAgent, 'values'>;
  /** The agent's namespace: a host credential is per namespace. */
  namespace?: string;
  installation: string;
}): PrivateSkillsNote[] {
  const { privateSources, info, agent, namespace, installation } = options;
  const hosts = [...new Set(privateSources.map(source => source.host))];
  return hosts.map(host => {
    const onHost = privateSources.filter(source => source.host === host);
    const own = agentSkillsSecretOf(agent, host);
    if (host === INSTALLATION_GIT_HOST) {
      return installationNoteOf(
        onHost,
        skillsCredentialOf(info, own),
        installation,
      );
    }
    const shared = info.skillsGitHosts?.find(
      entry => entry.host === host && entry.namespace === namespace,
    );
    if (own && own !== shared?.secretName) {
      return ownCredentialNote(onHost, own);
    }
    return shared
      ? hostCredentialNote(onHost, shared)
      : noCredentialNote(onHost, host);
  });
}

function ownCredentialNote(
  sources: PrivateSource[],
  secretName: string,
): PrivateSkillsNote {
  return {
    status: 'info',
    title: 'Private skills',
    description: `${arePrivate(sources)}. The agent fetches them with its own credential Secret ${secretName}, which saving keeps.`,
  };
}

function noCredentialNote(
  sources: PrivateSource[],
  host: string,
): PrivateSkillsNote {
  return {
    status: 'warning',
    title: `The agent needs its own credential for ${host}`,
    description: `${arePrivate(sources)}, and the installation has no credential for that host here. Without its own the agent will not start. It is a Secret in the agent's namespace with a read token of ${host}, which agent-manager's tools take as gitAuthSecretName and gitAuthHost; this form cannot set it.`,
  };
}

function hostCredentialNote(
  sources: PrivateSource[],
  credential: SkillsGitHost,
): PrivateSkillsNote {
  const { host, secretName, state, message } = credential;
  if (state === 'ok' || state === 'unknown') {
    return installationCredentialNote(sources, secretName);
  }
  return {
    status: 'warning',
    title: `The credential for ${host} does not work`,
    description: `${arePrivate(sources)}. The agent fetches them with the installation's credential Secret ${secretName}. ${message ?? 'Its token is not accepted.'} Until a platform admin fixes that, the agent cannot be saved with these skills.`,
  };
}

function installationCredentialNote(
  sources: PrivateSource[],
  secretName: string,
): PrivateSkillsNote {
  return {
    status: 'info',
    title: 'Private skills',
    description: `${arePrivate(sources)}. The agent fetches them with the installation's credential Secret ${secretName}; there is nothing to set up.`,
  };
}

function installationNoteOf(
  privateSources: PrivateSource[],
  credential: SkillsCredential,
  installation: string,
): PrivateSkillsNote {
  const repositories = arePrivate(privateSources);
  if (credential.kind === 'none') {
    return {
      status: 'warning',
      title: 'No credential for private skills',
      description: `${repositories}, and agent-manager on ${installation} has no credential to fetch private skills with. The agent can be created, but it will not start until a platform admin sets agent-manager's skills credential: a Secret with the key token in the agent's namespace.`,
    };
  }
  if (credential.kind === 'agent') {
    return ownCredentialNote(privateSources, credential.secretName);
  }
  if (credential.refreshError) {
    return {
      status: 'warning',
      title: 'The credential for private skills is failing',
      description: `${repositories}. The agent fetches them with the installation's credential Secret ${credential.secretName}, whose token agent-manager could not refresh: ${credential.refreshError}. Until a refresh succeeds, the agent may not start.`,
    };
  }
  return installationCredentialNote(privateSources, credential.secretName);
}

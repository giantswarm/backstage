import {
  AgentManagerError,
  AgentManagerNotConnectedError,
  agentManagerToolName,
  awaitsDefaultModel,
  classifyAgentManagerError,
  helmInstallCommand,
  isOwnershipUncertain,
  isSettledVerdict,
  isStaleWriteConflict,
  UNVERSIONED_WRITE,
  codingEgressRefusal,
  missingGitHubAuthorization,
  missingReleaseFile,
  supportsTags,
} from './agentManager';
import {
  MusterUnauthorizedError,
  PORTAL_SESSION_ENDED_MESSAGE,
  PortalSessionEndedError,
} from '@giantswarm/backstage-plugin-muster-react';
import { looksNotConnected } from '@giantswarm/backstage-plugin-gs-common';

describe('agentManagerToolName', () => {
  it('addresses the tool the way muster exposes an aggregated server', () => {
    expect(agentManagerToolName('create_agent')).toBe(
      'x_agent-manager_create_agent',
    );
  });
});

describe('classifyAgentManagerError', () => {
  it("reads muster-backend's provider App 401 as muster's sign-in, as before", () => {
    // `auth_required: …` alone is agent-manager's own refusal; muster's 401
    // is told apart by its reason, which the App grant keeps.
    const message =
      "auth_required: server 'agent-manager' requires authentication: it needs your grant of a provider App (github) for this call.";
    expect(looksNotConnected(message)).toBe(true);
    const error = classifyAgentManagerError(
      new MusterUnauthorizedError(
        message,
        'server_sign_in_required',
        'agent-manager',
        'gazelle',
        'MusterUnauthorizedError',
        [{ app: 'github' }],
      ),
    );
    expect(error).toBeInstanceOf(AgentManagerNotConnectedError);
    expect((error as AgentManagerNotConnectedError).signInRequired).toBe(true);
  });

  it("reads agent-manager's code prefix and keeps its message", () => {
    const error = classifyAgentManagerError(
      new Error(
        'forbidden: helmreleases.helm.toolkit.fluxcd.io is forbidden: User "oidc:viewer@lab.local" cannot create resource "helmreleases"',
      ),
    );
    expect(error).toBeInstanceOf(AgentManagerError);
    expect((error as AgentManagerError).code).toBe('forbidden');
    expect(error.message).toMatch(/^helmreleases.*cannot create/);
  });

  it('classifies a conflict for an existing name', () => {
    const error = classifyAgentManagerError(
      new Error('conflict: agent kagent/pr-reviewer already exists'),
    );
    expect((error as AgentManagerError).code).toBe('conflict');
  });

  it("recognises muster's not-connected answers", () => {
    const error = classifyAgentManagerError(
      new Error(
        'failed to connect to server agent-manager: user not authenticated to server agent-manager',
      ),
    );
    expect(error).toBeInstanceOf(AgentManagerNotConnectedError);
  });

  // muster's 401 for a person who has not signed in to agent-manager reads
  // like agent-manager's own `auth_required` refusal: it is the sign-in the
  // session start and the wizard offer, not a refusal in muster's words.
  it("takes muster's sign-in request for not connected, not for agent-manager's auth_required", () => {
    const original = new MusterUnauthorizedError(
      "auth_required: server 'agent-manager' requires authentication; sign in to it to use its tools.",
      'server_sign_in_required',
      'agent-manager',
      'gazelle',
    );
    const error = classifyAgentManagerError(original);
    expect(error).toBeInstanceOf(AgentManagerNotConnectedError);
    expect(error.cause).toBe(original);
  });

  it("keeps agent-manager's own auth_required a refusal", () => {
    const error = classifyAgentManagerError(
      new Error(
        'auth_required: commit mode needs the person to sign in to GitHub: the commit is made with your GitHub authorization, and this call carries none',
      ),
    );
    expect(error).toBeInstanceOf(AgentManagerError);
    expect((error as AgentManagerError).code).toBe('auth_required');
  });

  it('passes an unrelated error through', () => {
    const original = new Error('Muster request failed with status 502');
    expect(classifyAgentManagerError(original)).toBe(original);
  });

  it('does not mistake a colon in prose for a code', () => {
    const error = classifyAgentManagerError(
      new Error('Note: the request failed'),
    );
    expect(error).not.toBeInstanceOf(AgentManagerError);
  });
});

describe('missingReleaseFile', () => {
  // agent-manager's exact answer over MCP (internal/agents/commit.go
  // requireReleaseFile, wrapped by internal/api/mcp.go errResult) as of
  // giantswarm/agent-manager@334d94f. The portal recognises this refusal only
  // by its wording: when agent-manager rewords it, this test is where to update
  // the pattern, and the dialog falls back to showing the raw conflict.
  const WIRE =
    "conflict: conflict: HelmRelease flux-giantswarm/cluster-manager-agent is not in agent-manager's directory management-clusters/gazelle/extras/agent-manager of giantswarm/giantswarm-management-clusters (no management-clusters/gazelle/extras/agent-manager/cluster-manager-agent.yaml there): change it in the file that defines it";

  it("reads the release, directory, repository and checked path from agent-manager's answer", () => {
    const error = classifyAgentManagerError(new Error(WIRE));
    expect(error).toBeInstanceOf(AgentManagerError);
    expect(
      missingReleaseFile({
        code: (error as AgentManagerError).code,
        message: error.message,
      }),
    ).toEqual({
      release: 'flux-giantswarm/cluster-manager-agent',
      directory: 'management-clusters/gazelle/extras/agent-manager',
      repository: 'giantswarm/giantswarm-management-clusters',
      path: 'management-clusters/gazelle/extras/agent-manager/cluster-manager-agent.yaml',
    });
  });

  it('is undefined for any other refusal', () => {
    const message = WIRE.replace(/^conflict: /, '');
    expect(missingReleaseFile(undefined)).toBeUndefined();
    expect(
      missingReleaseFile({ code: 'invalid_request', message }),
    ).toBeUndefined();
    expect(
      missingReleaseFile({
        code: 'conflict',
        message: 'HelmRelease kagent/x is suspended',
      }),
    ).toBeUndefined();
  });
});

describe('isStaleWriteConflict', () => {
  it.each([
    'agent kagent/pr-reviewer changed since it was read (generation 8 now, expectedGeneration 7): read it again with get_agent and apply the change to what it holds now',
    'Operation cannot be fulfilled on helmreleases.helm.toolkit.fluxcd.io "pr-reviewer": the object has been modified; please apply your changes to the latest version and try again',
    UNVERSIONED_WRITE,
  ])('reads a stale-write refusal: %s', message => {
    expect(isStaleWriteConflict({ code: 'conflict', message })).toBe(true);
  });

  it('does not take a missing release file for an agent named etag-reader as stale', () => {
    const failure = {
      code: 'conflict' as const,
      message:
        "conflict: HelmRelease flux-giantswarm/etag-reader is not in agent-manager's directory management-clusters/gazelle/extras/agent-manager of giantswarm/giantswarm-management-clusters (no management-clusters/gazelle/extras/agent-manager/etag-reader.yaml there): change it in the file that defines it",
    };
    expect(isStaleWriteConflict(failure)).toBe(false);
    expect(missingReleaseFile(failure)?.release).toBe(
      'flux-giantswarm/etag-reader',
    );
  });

  it('does not take a conflict naming a generation-bot agent as stale', () => {
    expect(
      isStaleWriteConflict({
        code: 'conflict',
        message: 'agent kagent/generation-bot already exists',
      }),
    ).toBe(false);
  });
});

describe('isSettledVerdict', () => {
  it('settles on ready and failed only', () => {
    expect(isSettledVerdict('ready')).toBe(true);
    expect(isSettledVerdict('failed')).toBe(true);
    expect(isSettledVerdict('progressing')).toBe(false);
    expect(isSettledVerdict('unknown')).toBe(false);
  });
});

describe('helmInstallCommand', () => {
  const spec = { name: 'pr-reviewer', namespace: 'kagent' };
  const chart = {
    ociUrl: 'oci://gsoci.azurecr.io/charts/giantswarm/agent',
    semver: '1.x',
  };

  it('installs the resolved latest version from the values file', () => {
    expect(helmInstallCommand(spec, { ...chart, latestVersion: '1.0.0' }))
      .toBe(`helm install pr-reviewer \\
  oci://gsoci.azurecr.io/charts/giantswarm/agent \\
  --version 1.0.0 \\
  --namespace kagent \\
  --values pr-reviewer-values.yaml`);
  });

  it('falls back to the range when the registry did not answer', () => {
    expect(helmInstallCommand(spec, chart)).toContain('--version 1.x');
  });
});

describe('codingEgressRefusal', () => {
  // agent-manager's exact violation (internal/agents/harness_guard.go
  // guardCoding, through invalidf). The portal recognises this refusal only
  // by its wording until violations carry codes
  // (giantswarm/agent-manager#144); a rewording falls back to the generic lead.
  const refusal =
    'invalid request: egress origin "https://registry.npmjs.org" is not one of Harness claude\'s origins (https://github.com, https://api.github.com, https://codeload.github.com, https://*.githubusercontent.com): a coding agent reaches its Harness\'s origins only, which the platform sets';

  it('reads the origin and the Harness', () => {
    expect(codingEgressRefusal(refusal)).toEqual({
      origin: 'https://registry.npmjs.org',
      harness: 'claude',
    });
  });

  it('reads it without the error class too, and an empty list', () => {
    expect(
      codingEgressRefusal(
        'egress origin "https://proxy.golang.org:8443" is not one of Harness codex-dev\'s origins (none): a coding agent reaches its Harness\'s origins only, which the platform sets',
      ),
    ).toEqual({
      origin: 'https://proxy.golang.org:8443',
      harness: 'codex-dev',
    });
  });

  it('is undefined for any other violation', () => {
    expect(
      codingEgressRefusal('skills[0].git.commit: must be a full commit id'),
    ).toBeUndefined();
    expect(
      codingEgressRefusal(
        'Harness claude runs Claude Code but agent-manager has no egress entry for it',
      ),
    ).toBeUndefined();
  });
});

describe('missingGitHubAuthorization', () => {
  // agent-manager's two `auth_required` answers to a commit over MCP
  // (internal/agents/commit.go), as of giantswarm/agent-manager@334d94f. Only
  // the first is fixed by a sign-in; a rewording there turns it back into a
  // refusal the write shows, nothing worse.
  const NO_TOKEN =
    'auth_required: commit mode opens the pull request with your GitHub authorization, and this call carries none: connect agent-manager in muster (core_auth_login server=agent-manager), then call again';
  const TOKEN_REFUSED =
    'auth_required: GitHub refused your token on get contents (status 404): reconnect agent-manager in muster (core_auth_login server=agent-manager); the App must be installed on the repository and your account allowed to push to it';

  const failureOf = (wire: string) => {
    const error = classifyAgentManagerError(new Error(wire));
    return {
      code: (error as AgentManagerError).code,
      message: error.message,
    };
  };

  it('recognises a call that carried no GitHub authorization', () => {
    expect(missingGitHubAuthorization(failureOf(NO_TOKEN))).toBe(true);
  });

  it('leaves out a token GitHub refused, and every other refusal', () => {
    expect(missingGitHubAuthorization(failureOf(TOKEN_REFUSED))).toBe(false);
    expect(missingGitHubAuthorization(undefined)).toBe(false);
    expect(
      missingGitHubAuthorization({
        code: 'conflict',
        message: failureOf(NO_TOKEN).message,
      }),
    ).toBe(false);
  });
});

describe('supportsTags', () => {
  it("reads agent-manager's tags capability", () => {
    expect(supportsTags({ capabilities: { tags: true } })).toBe(true);
    expect(supportsTags({ capabilities: {} })).toBe(false);
    expect(supportsTags(undefined)).toBe(false);
  });
});

describe('awaitsDefaultModel', () => {
  const agent = {
    default: true,
    managed: 'platform' as const,
    ready: false,
  };

  it('holds for the platform default agent without a model, not ready', () => {
    expect(awaitsDefaultModel(agent)).toBe(true);
  });

  it.each([
    ['with a model', { modelConfig: 'claude' }],
    ['not the default', { default: false }],
    ['not platform-owned', { managed: 'helmrelease' as const }],
    ['ready', { ready: true }],
  ])('does not hold %s', (_, change) => {
    expect(awaitsDefaultModel({ ...agent, ...change })).toBe(false);
  });

  it('does not hold before agent-manager has answered', () => {
    expect(awaitsDefaultModel(undefined)).toBe(false);
  });
});

describe('isOwnershipUncertain', () => {
  // The one allowlist every write surface reads: a value it does not name
  // gets no write path, live or by pull request.
  it.each([
    ['unconfirmed', true],
    // A newer agent-manager's value: read-only, never written on a guess.
    ['flux-maybe', true],
    ['helmrelease', false],
    ['gitops', false],
    ['platform', false],
    ['none', false],
    ['unknown', false],
    // Not read, or no answer: the writes stay offered, as before.
    [undefined, false],
  ])('%s: %s', (managed, unconfirmed) => {
    expect(isOwnershipUncertain(managed)).toBe(unconfirmed);
  });
});

describe('classifyAgentManagerError on a refused session token', () => {
  it('says the session ended, in plain words, keeping the refusal as its cause', () => {
    const refusal = new MusterUnauthorizedError(
      'Failed user token verification',
      undefined,
      undefined,
      'gazelle',
      'AuthenticationError',
    );

    const error = classifyAgentManagerError(refusal);

    expect(error).toBeInstanceOf(PortalSessionEndedError);
    expect(error.message).toBe(PORTAL_SESSION_ENDED_MESSAGE);
    expect(error.message).not.toMatch(/token verification/);
    expect(error.cause).toBe(refusal);
  });
});

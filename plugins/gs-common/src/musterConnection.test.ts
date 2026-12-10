import { looksNotConnected, MUSTER_AUTH_HEADER } from './musterConnection';

describe('MUSTER_AUTH_HEADER', () => {
  it('is the header muster-backend and the other backends read', () => {
    expect(MUSTER_AUTH_HEADER).toBe('backstage-muster-authorization');
  });
});

describe('looksNotConnected', () => {
  it.each([
    'tool not found: x_github_list_pull_requests',
    'tool not found: x_agent-manager_create_agent',
    'Unknown tool: x_pro_list_issues',
    'unknown tool x_agent-manager_get_info',
    'Tool execution failed: failed to connect to server github: user not authenticated to server github',
    'Authentication required for github.',
    'authorization required',
    'server pro requires authentication',
    'session is not connected to server pro',
    'server agent-manager not connected',
    "auth_required: server 'agent-manager' requires authentication: it needs your grant of a provider App (github) for this call.",
  ])('recognises muster answering %j', message => {
    expect(looksNotConnected(message)).toBe(true);
    expect(looksNotConnected(new Error(message))).toBe(true);
  });

  it.each([
    'GitHub responded with 500',
    'Tool execution failed: 403 Resource not accessible',
    'forbidden: cannot create',
    // marge's own refusals are bot-prs's to read, not muster's answers.
    'not signed in',
    'server returned 401 Unauthorized',
  ])('leaves %j alone', message => {
    expect(looksNotConnected(message)).toBe(false);
    expect(looksNotConnected(new Error(message))).toBe(false);
  });

  it('reads a non-Error throwable as its text', () => {
    expect(looksNotConnected({ code: 500 })).toBe(false);
    expect(looksNotConnected(undefined)).toBe(false);
  });
});

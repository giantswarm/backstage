import { looksNotConnected } from './notConnected';

describe('looksNotConnected', () => {
  it.each([
    'tool not found: x_agent-manager_create_agent',
    'unknown tool x_agent-manager_get_info',
    'server agent-manager not connected',
    'authentication required',
  ])('matches %s', message => {
    expect(looksNotConnected(message)).toBe(true);
  });

  it('does not match a refusal', () => {
    expect(looksNotConnected('forbidden: cannot create')).toBe(false);
  });
});

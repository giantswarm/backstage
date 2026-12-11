import { platformToolsStatus } from './platformTools';
import type { DeclaredToolset } from './toolset';

const declared = (selectors: string[]): DeclaredToolset => ({
  state: 'declared',
  selectors,
  carrier: 'agent',
});
const platform = (selector: string) =>
  ['server:agent-manager', 'tool:x_agent-manager_create_agent'].includes(
    selector,
  );

describe('platformToolsStatus', () => {
  it('is on where the preset is composed in without a Block', () => {
    expect(
      platformToolsStatus(
        declared(['server:github', 'preset:agent-platform']),
        ['server:github'],
        platform,
      ).status,
    ).toBe('on');
  });

  it('is on with an Ask on the preset', () => {
    expect(
      platformToolsStatus(
        declared(['preset:agent-platform']),
        [{ 'preset:agent-platform': 'Ask' }],
        platform,
      ).status,
    ).toBe('on');
  });

  it('is off where the preset is Blocked and nothing more specific selects one', () => {
    expect(
      platformToolsStatus(
        declared(['server:github', 'preset:agent-platform']),
        ['server:github', { 'preset:agent-platform': 'Block' }],
        platform,
      ),
    ).toEqual({ status: 'off', exceptions: [] });
  });

  it('is partial where a more specific platform entry wins over the Block', () => {
    expect(
      platformToolsStatus(
        declared(['preset:agent-platform', 'server:agent-manager']),
        [
          { 'preset:agent-platform': 'Block' },
          { 'server:agent-manager': 'Ask' },
        ],
        platform,
      ),
    ).toEqual({ status: 'partial', exceptions: ['server:agent-manager'] });
  });

  it('is partial without the preset where a platform server is selected', () => {
    expect(
      platformToolsStatus(
        declared(['tool:x_agent-manager_create_agent']),
        undefined,
        platform,
      ).status,
    ).toBe('partial');
  });

  it('is off for an older chart that composes nothing', () => {
    expect(
      platformToolsStatus(declared(['server:github']), undefined, platform)
        .status,
    ).toBe('off');
  });

  it('says full for preset:full and implicit full access', () => {
    expect(
      platformToolsStatus(declared(['preset:full']), undefined, platform)
        .status,
    ).toBe('full');
    expect(
      platformToolsStatus(
        { state: 'implicit-full', carrier: 'agent' } as DeclaredToolset,
        undefined,
        platform,
      ).status,
    ).toBe('full');
  });

  it('says chat-only without a gateway, unknown while unread', () => {
    expect(
      platformToolsStatus(
        { state: 'no-gateway' } as DeclaredToolset,
        undefined,
        platform,
      ).status,
    ).toBe('chat-only');
    expect(
      platformToolsStatus(
        { state: 'unresolved' } as DeclaredToolset,
        undefined,
        platform,
      ).status,
    ).toBe('unknown');
  });
});

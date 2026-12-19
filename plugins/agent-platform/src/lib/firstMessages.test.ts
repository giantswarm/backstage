import { claimFirstMessage, newFirstMessage } from './firstMessages';

describe('claimFirstMessage', () => {
  it('claims each message once', () => {
    const message = newFirstMessage('hello');
    expect(claimFirstMessage(message)).toBe(true);
    expect(claimFirstMessage(message)).toBe(false);
    expect(claimFirstMessage({ ...message })).toBe(false);
  });

  it('tells apart two clicks with the same text', () => {
    expect(claimFirstMessage(newFirstMessage('same'))).toBe(true);
    expect(claimFirstMessage(newFirstMessage('same'))).toBe(true);
  });
});

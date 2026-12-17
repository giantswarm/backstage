import { AgentSessionPanel } from './AgentSessionPanel';

describe('AgentSessionPanel', () => {
  it('reports interest while anything is subscribed', () => {
    const panel = new AgentSessionPanel();
    const onInterest = jest.fn();
    panel.subscribeInterest(onInterest);
    expect(panel.hasInterest()).toBe(false);

    const first = panel.subscribe(() => {});
    const second = panel.subscribe(() => {});
    expect(panel.hasInterest()).toBe(true);
    expect(onInterest).toHaveBeenCalledTimes(1);

    first();
    expect(panel.hasInterest()).toBe(true);
    second();
    expect(panel.hasInterest()).toBe(false);
    expect(onInterest).toHaveBeenCalledTimes(2);
  });

  it('tells subscribers when the availability changes, and only then', () => {
    const panel = new AgentSessionPanel();
    const listener = jest.fn();
    panel.subscribe(listener);
    expect(panel.getAvailability()).toBe('unknown');

    panel.setAvailability('available');
    panel.setAvailability('available');
    expect(panel.getAvailability()).toBe('available');
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('hands a request made before the panel registered to it when it does', () => {
    const panel = new AgentSessionPanel();
    panel.open({ prompt: 'early' });
    const opener = jest.fn();
    panel.registerOpener(opener);
    expect(opener).toHaveBeenCalledWith({ prompt: 'early' });

    panel.open({ prompt: 'later', title: 'Later' });
    expect(opener).toHaveBeenLastCalledWith({
      prompt: 'later',
      title: 'Later',
    });
  });

  it('forgets an opener once it unregisters', () => {
    const panel = new AgentSessionPanel();
    const opener = jest.fn();
    const unregister = panel.registerOpener(opener);
    unregister();
    panel.open({ prompt: 'after' });
    expect(opener).not.toHaveBeenCalled();
  });
});

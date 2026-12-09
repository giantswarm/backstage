import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';

import { useOwnersOfInstallation } from './useOwnerFilterAddress';

function render(
  initial: { installation: string; keeps?: (owner: string) => boolean },
  path = '/customize/netpolicies?owner=-,agents-bramble,agents-juniper',
) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={[path]}>{children}</MemoryRouter>
  );
  return renderHook(
    ({ installation, keeps }) => {
      useOwnersOfInstallation(installation, keeps);
      return { location: useLocation(), navigate: useNavigate() };
    },
    { wrapper, initialProps: initial },
  );
}

/** Switches the scope as the Environment control does: a new address. */
function switchTo(
  hook: ReturnType<typeof render>,
  installation: string,
  keeps?: (owner: string) => boolean,
) {
  act(() =>
    hook.result.current.navigate(
      `/customize/netpolicies?installation=${installation}&owner=-,agents-bramble,agents-juniper`,
    ),
  );
  hook.rerender({ installation, keeps });
}

const ownersOf = (hook: ReturnType<typeof render>) =>
  new URLSearchParams(hook.result.current.location.search).get('owner');

describe('useOwnersOfInstallation', () => {
  it('drops every owner but the platform on a switch, by default', () => {
    const hook = render({ installation: 'meadow' });
    switchTo(hook, 'fennel');
    expect(ownersOf(hook)).toBe('-');
  });

  it('keeps the owners its keep says are there', () => {
    const hook = render({ installation: 'all' });
    switchTo(hook, 'meadow', owner => owner !== 'agents-juniper');
    expect(ownersOf(hook)).toBe('-,agents-bramble');
  });

  it('keeps them all where its keep keeps all', () => {
    const hook = render({ installation: 'meadow' });
    switchTo(hook, 'all', () => true);
    expect(ownersOf(hook)).toBe('-,agents-bramble,agents-juniper');
  });

  it('leaves an address Back restores as it was', () => {
    const { result, rerender } = render({ installation: 'meadow' });
    act(() => result.current.navigate('/customize/netpolicies?owner=-'));
    act(() => result.current.navigate(-1));
    rerender({ installation: 'fennel' });
    expect(result.current.location.search).toBe(
      '?owner=-,agents-bramble,agents-juniper',
    );
  });
});

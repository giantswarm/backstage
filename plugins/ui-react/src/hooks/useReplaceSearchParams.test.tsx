import { act, render, screen } from '@testing-library/react';
import {
  BrowserRouter,
  MemoryRouter,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { useReplaceSearchParams } from './useReplaceSearchParams';

let replaceSearchParams: ReturnType<typeof useReplaceSearchParams>;
let navigate: ReturnType<typeof useNavigate>;

function Probe() {
  const { search, state } = useLocation();
  replaceSearchParams = useReplaceSearchParams();
  navigate = useNavigate();
  return (
    <>
      <div data-testid="search">{search}</div>
      <div data-testid="state">{JSON.stringify(state)}</div>
    </>
  );
}

const setTeam = () =>
  replaceSearchParams(previous => {
    const next = new URLSearchParams(previous);
    next.set('team', 'bumblebee');
    return next;
  });

describe('useReplaceSearchParams', () => {
  afterEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it('replaces the entry and keeps its other parameters and state', () => {
    render(
      <BrowserRouter>
        <Probe />
      </BrowserRouter>,
    );
    act(() => navigate('/?scope=all', { state: { handoff: 'kept' } }));
    const entries = window.history.length;

    act(setTeam);

    expect(screen.getByTestId('search')).toHaveTextContent(
      '?scope=all&team=bumblebee',
    );
    expect(screen.getByTestId('state')).toHaveTextContent('{"handoff":"kept"}');
    expect(window.history.length).toBe(entries);
  });

  it('keeps the rendered state in a router without a history entry', () => {
    render(
      <MemoryRouter
        initialEntries={[{ pathname: '/', state: { handoff: 'kept' } }]}
      >
        <Probe />
      </MemoryRouter>,
    );

    act(setTeam);

    expect(screen.getByTestId('state')).toHaveTextContent('{"handoff":"kept"}');
  });

  it('keeps its identity when the state changes', () => {
    render(
      <MemoryRouter>
        <Probe />
      </MemoryRouter>,
    );
    const before = replaceSearchParams;

    act(() => navigate('.', { replace: true, state: { handoff: 'new' } }));

    expect(screen.getByTestId('state')).toHaveTextContent('{"handoff":"new"}');
    expect(replaceSearchParams).toBe(before);
  });
});

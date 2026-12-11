import {
  SidebarPinStateProvider,
  useSidebarPinState,
} from '@backstage/core-components';
import { act, render, screen } from '@testing-library/react';
import {
  mockViewport,
  type MockedLayout,
} from '@giantswarm/backstage-plugin-ui-react/testUtils';
import { PhonePinState, useSidewaysPhone } from './PhonePinState';

function Reads() {
  const { isMobile, isPinned } = useSidebarPinState();
  const sideways = useSidewaysPhone();
  return (
    <p>
      {[
        isMobile ? 'bar' : 'rail',
        isPinned ? 'pinned' : 'collapsed',
        sideways ? 'sideways' : 'upright',
      ].join(' ')}
    </p>
  );
}

/** SidebarPage's own state: pinned, and narrow only by its width. */
function renderUnder(active: boolean, isMobile = false) {
  return render(
    <SidebarPinStateProvider
      value={{ isPinned: true, toggleSidebarPinState: () => {}, isMobile }}
    >
      <PhonePinState active={active}>
        <Reads />
      </PhonePinState>
    </SidebarPinStateProvider>,
  );
}

describe('PhonePinState', () => {
  let layout: MockedLayout;
  afterEach(() => layout.restore());

  it('holds the rail collapsed on a phone held sideways', () => {
    layout = mockViewport({ width: 812, height: 375, touch: true });
    renderUnder(true);
    expect(screen.getByText('rail collapsed sideways')).toBeInTheDocument();
  });

  it('leaves a short desktop window as it is', () => {
    layout = mockViewport({ width: 1280, height: 420, touch: false });
    renderUnder(true);
    expect(screen.getByText('rail pinned upright')).toBeInTheDocument();
  });

  it('leaves the bottom bar to an upright phone', () => {
    layout = mockViewport({ width: 375, height: 812, touch: true });
    renderUnder(true, true);
    expect(screen.getByText('bar pinned upright')).toBeInTheDocument();
  });

  it('follows a rotation', () => {
    layout = mockViewport({ width: 1280, height: 800, touch: true });
    renderUnder(true);
    expect(screen.getByText('rail pinned upright')).toBeInTheDocument();
    act(() => layout.setHeight(375));
    expect(screen.getByText('rail collapsed sideways')).toBeInTheDocument();
  });

  it('passes SidebarPage’s state through outside the shell', () => {
    layout = mockViewport({ width: 812, height: 375, touch: true });
    renderUnder(false);
    expect(screen.getByText('rail pinned sideways')).toBeInTheDocument();
  });
});

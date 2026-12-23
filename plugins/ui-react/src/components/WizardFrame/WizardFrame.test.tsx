import { useMemo } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  PageHeaderActionsProvider,
  useProvidePageHeaderActions,
} from '../PageHeaderActions';
import { TWO_COLUMN_MEDIA } from '../../utils/breakpoints';
import {
  mockDesktopLayout,
  mockPhoneLayout,
  type MockedLayout,
} from '../../testUtils/mockPhoneLayout';
import {
  useWizardFrameAside,
  useWizardFrameRail,
  WizardFrame,
  wizardAsideLayout,
} from './WizardFrame';
import { WizardStepHeading } from './WizardStepHeading';
import { BUIRouterProvider } from '../../testUtils';

const steps = [
  { id: 'basics', label: 'Basics', href: '/agents/new' },
  { id: 'skills', label: 'Skills', href: '/agents/new/skills' },
  { id: 'tools', label: 'Connectors', href: '/agents/new/tools' },
  { id: 'review', label: 'Review' },
];

function ContinueAction() {
  const actions = useMemo(() => <button>Continue</button>, []);
  useProvidePageHeaderActions(actions);
  return null;
}

// Deliberately NOT memoized: a fresh element every render. The frame renders
// the slot in an isolated child, so a registering step inside it must not
// re-render when the slot updates — otherwise this would re-register forever.
function UnstableAction() {
  useProvidePageHeaderActions(<button>Unstable</button>);
  return null;
}

function renderFrame(
  props: {
    onBack?: () => void;
    confirmDiscard?: boolean;
    onDiscard?: () => void;
    isLocked?: boolean;
  } = {},
) {
  return render(
    <MemoryRouter initialEntries={['/agents/new/tools']}>
      <BUIRouterProvider>
        <PageHeaderActionsProvider>
          <Routes>
            <Route
              path="/agents/new/tools"
              element={
                <WizardFrame
                  title="New agent"
                  context="Customize / Agents"
                  steps={steps}
                  currentStep="tools"
                  closeHref="/customize/agents"
                  {...props}
                >
                  <WizardStepHeading title="Choose individual tools" />
                  <ContinueAction />
                </WizardFrame>
              }
            />
            <Route path="/customize/agents" element={<p>Customize page</p>} />
            <Route path="/agents/new/skills" element={<p>Skills step</p>} />
          </Routes>
        </PageHeaderActionsProvider>
      </BUIRouterProvider>
    </MemoryRouter>,
  );
}

describe('WizardFrame', () => {
  it('titles the flow with its h1 and the step content below', () => {
    renderFrame();

    expect(
      screen.getByRole('heading', { level: 1, name: 'New agent' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Customize / Agents')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', {
        level: 2,
        name: 'Choose individual tools',
      }),
    ).toBeInTheDocument();
  });

  it('nests in the content area instead of covering the viewport', () => {
    const { container } = renderFrame();

    const frame = container.querySelector('div')!;
    // In-content: a normal flow element, not a fixed overlay — the shell's
    // rail (and the classic chrome) stay visible and usable around it.
    expect(frame.className).not.toMatch(/fixed/i);
    const { position } = getComputedStyle(frame);
    expect(position === 'static' || position === 'relative').toBe(true);
  });

  it('keeps the action bar at the bottom of the view, above the shell’s mobile bar', () => {
    const { container } = renderFrame();

    const frame = container.querySelector('div')!;
    // At least a viewport tall, so a short step still has its footer at the
    // bottom of the view rather than right under the last field.
    expect(getComputedStyle(frame).minHeight).toBe(
      'calc(100dvh - var(--agent-shell-mobile-bar-height, 0px))',
    );
    // Docked there while a long step scrolls behind it: after the content in
    // the flow (so it never covers the last field), sticky to the bottom.
    const footer = screen.getByRole('contentinfo');
    expect(frame.lastElementChild).toBe(footer);
    const style = getComputedStyle(footer);
    expect(style.position).toBe('sticky');
    expect(style.bottom).toBe('var(--agent-shell-mobile-bar-height, 0px)');
  });

  it('marks the current step and links the steps already done', () => {
    renderFrame();

    const strip = screen.getByRole('list', { name: 'Steps' });
    const items = within(strip).getAllByRole('listitem');
    expect(items.map(item => item.textContent)).toEqual([
      'Basics',
      'Skills',
      '3Connectors',
      '4Review',
    ]);
    expect(items[2]).toHaveAttribute('aria-current', 'step');
    expect(within(strip).getByRole('link', { name: 'Basics' })).toHaveAttribute(
      'href',
      '/agents/new',
    );
    expect(
      within(strip).queryByRole('link', { name: /Review/ }),
    ).not.toBeInTheDocument();
  });

  it('closes and cancels to the close href', () => {
    renderFrame();

    expect(screen.getByRole('link', { name: 'Close' })).toHaveAttribute(
      'href',
      '/customize/agents',
    );
    expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute(
      'href',
      '/customize/agents',
    );
  });

  it('marks its links as controls, so the agent shell does not style them as text links', () => {
    renderFrame();

    // agent-shell.css underlines every bui link that is not `standalone`.
    for (const link of [
      screen.getByRole('link', { name: 'Close' }),
      screen.getByRole('link', { name: 'Cancel' }),
      within(screen.getByRole('list', { name: 'Steps' })).getByRole('link', {
        name: 'Basics',
      }),
    ]) {
      expect(link).toHaveAttribute('data-standalone');
    }
  });

  it.each(['Close', 'Cancel'])(
    'asks before %s discards a dirty flow, and stays on Keep editing',
    async name => {
      renderFrame({ confirmDiscard: true });

      await userEvent.click(screen.getByRole('link', { name }));
      const dialog = await screen.findByRole('dialog');
      expect(dialog).toHaveTextContent('Discard your changes?');
      expect(dialog).toHaveTextContent('What you entered will not be saved.');

      await userEvent.click(
        within(dialog).getByRole('button', { name: 'Keep editing' }),
      );
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(
        screen.getByRole('heading', { level: 1, name: 'New agent' }),
      ).toBeInTheDocument();
    },
  );

  it('leaves to the close href on Discard changes, dropping the draft', async () => {
    const onDiscard = jest.fn();
    renderFrame({ confirmDiscard: true, onDiscard });

    await userEvent.click(screen.getByRole('link', { name: 'Cancel' }));
    await userEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', {
        name: 'Discard changes',
      }),
    );

    expect(await screen.findByText('Customize page')).toBeInTheDocument();
    expect(onDiscard).toHaveBeenCalledTimes(1);
  });

  it('keeps the draft on Keep editing', async () => {
    const onDiscard = jest.fn();
    renderFrame({ confirmDiscard: true, onDiscard });

    await userEvent.click(screen.getByRole('link', { name: 'Close' }));
    await userEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', {
        name: 'Keep editing',
      }),
    );

    expect(onDiscard).not.toHaveBeenCalled();
  });

  it('turns Close and Cancel off while locked', async () => {
    renderFrame({ isLocked: true });

    for (const name of ['Close', 'Cancel']) {
      const link = screen.getByRole('link', { name });
      expect(link).toHaveAttribute('aria-disabled', 'true');
      await userEvent.click(link);
    }
    expect(screen.queryByText('Customize page')).not.toBeInTheDocument();
  });

  /** A `beforeunload` as the browser fires it; prevented means it asks. */
  function unload(): boolean {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  }

  it('asks the browser to confirm a reload or a closed tab while the flow is dirty', () => {
    const { unmount } = renderFrame({ confirmDiscard: true });

    expect(unload()).toBe(true);

    // Gone with the frame: the rest of the app unloads freely.
    unmount();
    expect(unload()).toBe(false);
  });

  it('lets an untouched flow unload without asking', () => {
    renderFrame();

    expect(unload()).toBe(false);
  });

  it('moves between its own steps without asking, a dirty flow too', async () => {
    renderFrame({ confirmDiscard: true });

    await userEvent.click(screen.getByRole('link', { name: /Skills/ }));

    expect(await screen.findByText('Skills step')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('renders Back when it can go back, then the step’s registered buttons', async () => {
    const onBack = jest.fn();
    renderFrame({ onBack });

    const footer = screen.getByRole('contentinfo');
    expect(
      within(footer)
        .getAllByRole('button')
        .map(button => button.textContent),
    ).toEqual(['Back', 'Continue']);
    await userEvent.click(within(footer).getByRole('button', { name: 'Back' }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('renders a step’s non-memoized actions without looping', () => {
    render(
      <MemoryRouter>
        <BUIRouterProvider>
          <PageHeaderActionsProvider>
            <WizardFrame title="New agent" closeHref="/customize/agents">
              <UnstableAction />
            </WizardFrame>
          </PageHeaderActionsProvider>
        </BUIRouterProvider>
      </MemoryRouter>,
    );

    const footer = screen.getByRole('contentinfo');
    expect(
      within(footer).getByRole('button', { name: 'Unstable' }),
    ).toBeInTheDocument();
  });

  it('has no Back button without onBack', () => {
    renderFrame();

    expect(
      screen.queryByRole('button', { name: 'Back' }),
    ).not.toBeInTheDocument();
  });

  it('keeps the scroll clearance in step with the footer’s measured height', () => {
    renderFrame();

    // Until measured, the clearance assumes the one-row footer's 64px; a
    // shell toast above the footer adds its height.
    const styles = Array.from(document.querySelectorAll('style'))
      .map(style => style.textContent)
      .join('\n');
    expect(styles).toContain(
      'scroll-margin-bottom: calc(var(--wizard-footer-height, 64px) + 32px + var(--agent-shell-mobile-bar-height, 0px) + var(--agent-shell-toast-height, 0px))',
    );
  });

  it('leaves room at the step’s end for a shell toast above the footer', () => {
    renderFrame();

    const styles = Array.from(document.querySelectorAll('style'))
      .map(style => style.textContent)
      .join('\n');
    expect(styles).toContain(
      'padding-bottom: calc(24px + var(--agent-shell-toast-height, 0px))',
    );
    expect(styles).toContain(
      'padding-bottom: calc(40px + var(--agent-shell-toast-height, 0px))',
    );
    // The room eases in and out as the toast comes and goes.
    expect(styles).toContain('transition: padding-bottom 200ms ease-out');
  });

  it('publishes the footer’s height on the document while it is mounted, for the shell’s toasts', () => {
    const rect = jest
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockReturnValue({ width: 1200, height: 65 } as DOMRect);
    const root = document.documentElement;
    try {
      const { unmount } = renderFrame();
      expect(root.style.getPropertyValue('--wizard-footer-height')).toBe(
        '65px',
      );

      unmount();
      expect(root.style.getPropertyValue('--wizard-footer-height')).toBe('');
    } finally {
      rect.mockRestore();
    }
  });

  it('widens its padding at the two-column tier, not at a breakpoint of its own', () => {
    renderFrame();

    const styles = Array.from(document.querySelectorAll('style'))
      .map(style => style.textContent)
      .join('\n');
    expect(styles).toContain(TWO_COLUMN_MEDIA);
    expect(styles).not.toMatch(/max-width: 720px/);
  });

  // A narrow window beside the shell's rail: the steps wrap under the title
  // rather than squeeze it to a few letters.
  // The steps sit centred between the heading and a spacer as wide as it.
  // Where the two can't both keep the heading's floor — what the close
  // button, the title and its context line take, at most 320px — the steps
  // take a row of their own, centred, rather than squeeze the title.
  describe('the header’s steps', () => {
    let room: number;
    const originalGetClientRects = Range.prototype.getClientRects;

    beforeEach(() => {
      // jsdom has no layout. The close button is 34px, the title 100px, its
      // context line 150px: with the two 12px gaps, the heading needs 308px.
      // The four steps are 100px each: 400px.
      jest
        .spyOn(Element.prototype, 'clientWidth', 'get')
        .mockImplementation(function width(this: Element) {
          return this.tagName === 'HEADER' ? room : 0;
        });
      jest
        .spyOn(Element.prototype, 'scrollWidth', 'get')
        .mockImplementation(function width(this: Element) {
          return this.tagName === 'H1' ? 100 : 0;
        });
      jest
        .spyOn(Element.prototype, 'getBoundingClientRect')
        .mockImplementation(function rect(this: Element) {
          let left = 0;
          let width = 0;
          if (this.tagName === 'LI') {
            left = Array.from(this.parentElement!.children).indexOf(this) * 100;
            width = 100;
          } else if (this.getAttribute('aria-label') === 'Close') {
            width = 34;
          }
          return { left, width, right: left + width } as DOMRect;
        });
      Range.prototype.getClientRects = () =>
        [{ width: 150 }] as unknown as DOMRectList;
    });

    afterEach(() => {
      jest.restoreAllMocks();
      Range.prototype.getClientRects = originalGetClientRects;
    });

    function header() {
      return screen.getByRole('banner');
    }
    function heading() {
      return screen.getByRole('heading', { level: 1 }).parentElement
        ?.parentElement as HTMLElement;
    }
    function stepList() {
      return screen.getByRole('list', { name: 'Steps' });
    }

    it('stay beside the title, centred, where both sides keep the heading’s floor', () => {
      // 308 + 16 + 400 + 16 + 308 = 1048, inside the header's 16px padding.
      room = 1080;
      renderFrame();

      expect(heading().style.minWidth).toBe('min(100%, 308px)');
      expect(getComputedStyle(stepList()).justifyContent).not.toBe('center');
      // Heading, steps and the spacer that centres them.
      expect(header().children).toHaveLength(3);
    });

    it('take a row of their own, centred, where the title would lose its room', () => {
      room = 1079;
      renderFrame();

      expect(getComputedStyle(stepList()).justifyContent).toBe('center');
      expect(getComputedStyle(stepList()).flexBasis).toBe('100%');
      expect(header().children).toHaveLength(2);
    });

    it('keep at most 320px for a long title, which ends in an ellipsis', () => {
      room = 2000;
      jest
        .spyOn(Element.prototype, 'scrollWidth', 'get')
        .mockImplementation(function width(this: Element) {
          return this.tagName === 'H1' ? 600 : 0;
        });
      renderFrame();

      expect(heading().style.minWidth).toBe('min(100%, 320px)');
    });
  });

  describe('at phone width', () => {
    let layout: MockedLayout;
    beforeEach(() => {
      layout = mockPhoneLayout();
    });
    afterEach(() => layout.restore());

    it('says which step of how many, and keeps the labelled list for assistive technology', () => {
      renderFrame();

      expect(screen.getByText('Step 3 of 4 · Connectors')).toBeInTheDocument();
      // The list the e2e helper and screen readers read is still there, with
      // the current step marked — visually hidden, and without links no one
      // can see.
      const strip = screen.getByRole('list', { name: 'Steps' });
      const items = within(strip).getAllByRole('listitem');
      expect(items).toHaveLength(4);
      expect(items[2]).toHaveAttribute('aria-current', 'step');
      expect(within(strip).queryByRole('link')).not.toBeInTheDocument();
    });

    it('turns Back into an icon so the footer keeps to one row', async () => {
      const onBack = jest.fn();
      renderFrame({ onBack });

      const footer = screen.getByRole('contentinfo');
      const back = within(footer).getByRole('button', { name: 'Back' });
      expect(back).not.toHaveTextContent('Back');
      await userEvent.click(back);
      expect(onBack).toHaveBeenCalledTimes(1);
    });

    it('goes back to the full step strip on a wider screen', () => {
      renderFrame();

      act(() => layout.setWidth(1280));
      expect(
        screen.queryByText('Step 3 of 4 · Connectors'),
      ).not.toBeInTheDocument();
      expect(
        within(screen.getByRole('list', { name: 'Steps' })).getByRole('link', {
          name: 'Basics',
        }),
      ).toBeInTheDocument();
    });
  });

  describe('a docked side panel', () => {
    function Aside({ width, active }: { width: number; active: boolean }) {
      const { docked } = useWizardFrameAside(width, active);
      return <p>{docked ? 'docked' : 'covering'}</p>;
    }

    it('is docked outside a measured frame, and reserves nothing while inactive', () => {
      const { container } = render(
        <MemoryRouter>
          <BUIRouterProvider>
            <PageHeaderActionsProvider>
              <WizardFrame title="New agent" closeHref="/customize/agents">
                <Aside width={420} active={false} />
              </WizardFrame>
            </PageHeaderActionsProvider>
          </BUIRouterProvider>
        </MemoryRouter>,
      );

      expect(screen.getByText('docked')).toBeInTheDocument();
      const frame = container.querySelector(
        '[data-field-validation-scope]',
      ) as HTMLElement;
      expect(frame.style.paddingRight).toBe('');
    });

    it('reserves its width on the frame while active, and releases it', () => {
      const { container, rerender } = render(
        <MemoryRouter>
          <BUIRouterProvider>
            <PageHeaderActionsProvider>
              <WizardFrame title="New agent" closeHref="/customize/agents">
                <Aside width={420} active />
              </WizardFrame>
            </PageHeaderActionsProvider>
          </BUIRouterProvider>
        </MemoryRouter>,
      );
      const frame = container.querySelector(
        '[data-field-validation-scope]',
      ) as HTMLElement;
      expect(frame.style.paddingRight).toBe('420px');

      rerender(
        <MemoryRouter>
          <BUIRouterProvider>
            <PageHeaderActionsProvider>
              <WizardFrame title="New agent" closeHref="/customize/agents">
                <Aside width={420} active={false} />
              </WizardFrame>
            </PageHeaderActionsProvider>
          </BUIRouterProvider>
        </MemoryRouter>,
      );
      expect(frame.style.paddingRight).toBe('');
    });
  });

  describe('the layout of a resizable side panel', () => {
    const options = { dockWidth: 420, minWidth: 320 };

    it('docks by the frame alone, and clamps a wide chosen width to what the frame gives', () => {
      // A 1280px window less the rail: the frame keeps 400px for the step.
      expect(wizardAsideLayout(1056, 640, options)).toEqual({
        docked: true,
        width: 640,
        maxWidth: 656,
      });
      expect(wizardAsideLayout(1056, 960, options)).toEqual({
        docked: true,
        width: 656,
        maxWidth: 656,
      });
      // A 1600px window.
      expect(wizardAsideLayout(1376, 960, options)).toEqual({
        docked: true,
        width: 960,
        maxWidth: 976,
      });
    });

    it('covers the frame only where even the default width does not fit', () => {
      expect(wizardAsideLayout(819, 320, options).docked).toBe(false);
      expect(wizardAsideLayout(820, 960, options)).toEqual({
        docked: true,
        width: 420,
        maxWidth: 420,
      });
    });

    it('keeps the width as it is outside a measured frame', () => {
      expect(wizardAsideLayout(undefined, 700, options)).toEqual({
        docked: true,
        width: 700,
        maxWidth: undefined,
      });
    });
  });

  describe('a rail', () => {
    function Step() {
      const { docked } = useWizardFrameRail();
      return <p>{docked ? 'rail docked' : 'narrow fallback'}</p>;
    }

    function renderWithRail() {
      return render(
        <MemoryRouter>
          <BUIRouterProvider>
            <PageHeaderActionsProvider>
              <WizardFrame
                title="New agent"
                closeHref="/customize/agents"
                rail={<aside aria-label="Selected">3 tools</aside>}
              >
                <Step />
              </WizardFrame>
            </PageHeaderActionsProvider>
          </BUIRouterProvider>
        </MemoryRouter>,
      );
    }

    let layout: MockedLayout | undefined;
    afterEach(() => {
      layout?.restore();
      layout = undefined;
    });

    it('docks beside the step at the two-column tier', () => {
      layout = mockDesktopLayout();
      renderWithRail();

      expect(
        screen.getByRole('complementary', { name: 'Selected' }),
      ).toHaveTextContent('3 tools');
      expect(screen.getByText('rail docked')).toBeInTheDocument();
    });

    it('is left to the step’s fallback below it, and comes back on a wider screen', () => {
      layout = mockPhoneLayout();
      renderWithRail();

      expect(
        screen.queryByRole('complementary', { name: 'Selected' }),
      ).not.toBeInTheDocument();
      expect(screen.getByText('narrow fallback')).toBeInTheDocument();

      act(() => layout!.setWidth(1280));
      expect(
        screen.getByRole('complementary', { name: 'Selected' }),
      ).toBeInTheDocument();
    });

    it('answers no rail outside a frame', () => {
      render(<Step />);
      expect(screen.getByText('narrow fallback')).toBeInTheDocument();
    });
  });
});

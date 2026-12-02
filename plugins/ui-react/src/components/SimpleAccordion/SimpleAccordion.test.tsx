import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SimpleAccordion } from './SimpleAccordion';

/** The trigger button — the element bui puts `aria-expanded` on. */
const trigger = (name: string) => screen.getByRole('button', { name });

describe('SimpleAccordion', () => {
  it('starts collapsed and reveals its content when triggered', async () => {
    render(
      <SimpleAccordion title="How to set up tsh">
        <p>Install the client.</p>
      </SimpleAccordion>,
    );

    expect(trigger('How to set up tsh')).toHaveAttribute(
      'aria-expanded',
      'false',
    );

    await userEvent.click(trigger('How to set up tsh'));

    expect(trigger('How to set up tsh')).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(screen.getByText('Install the client.')).toBeInTheDocument();
  });

  it('renders the trigger as an h3 by default, or at the given level', () => {
    const { rerender } = render(
      <SimpleAccordion title="Raw data">
        <p>Payload.</p>
      </SimpleAccordion>,
    );

    expect(
      screen.getByRole('heading', { level: 3, name: 'Raw data' }),
    ).toBeInTheDocument();

    rerender(
      <SimpleAccordion title="Raw data" headingLevel={5}>
        <p>Payload.</p>
      </SimpleAccordion>,
    );

    expect(
      screen.getByRole('heading', { level: 5, name: 'Raw data' }),
    ).toBeInTheDocument();
  });

  it('honours defaultExpanded', () => {
    render(
      <SimpleAccordion title="Raw data" defaultExpanded>
        <p>Payload.</p>
      </SimpleAccordion>,
    );

    expect(trigger('Raw data')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Payload.')).toBeInTheDocument();
  });

  it('accepts a node as the title, for a header carrying more than a label', () => {
    render(
      <SimpleAccordion
        title={
          <span>
            Ready <em>9 days ago</em>
          </span>
        }
      >
        <p>Detail.</p>
      </SimpleAccordion>,
    );

    expect(screen.getByText('9 days ago')).toBeInTheDocument();
  });

  // The reason this component exists. The rule has to target the trigger *button*
  // — `aria-expanded` lives there, not on the `<h3>` wrapping it — and a selector
  // scoped to the wrong element fails silently, which is exactly what a rendering
  // test cannot see. Assert the class is scoped to something that actually
  // matches the button in the rendered markup.
  it('scopes the trigger-spacing rule to the element that carries aria-expanded', () => {
    const { container } = render(
      <SimpleAccordion title="Conditions" defaultExpanded>
        <p>Detail.</p>
      </SimpleAccordion>,
    );

    const button = trigger('Conditions');
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(button).toHaveClass('bui-AccordionTriggerButton');

    // The generated class sits on an ancestor of the button, so a descendant
    // selector from it can reach the button. Were it applied to the trigger
    // element itself with `&[aria-expanded]`, nothing would ever match.
    const styled = container.querySelector('[class*="makeStyles-group"]');
    expect(styled).not.toBeNull();
    expect(styled).toContainElement(button);
    expect(styled).not.toBe(button);
  });

  it('draws an outline only when outlined', () => {
    const { rerender } = render(
      <SimpleAccordion title="Raw data">
        <p>Payload.</p>
      </SimpleAccordion>,
    );
    const accordion = () =>
      trigger('Raw data').closest('.bui-Accordion') as HTMLElement;
    expect(getComputedStyle(accordion()).borderRadius).toBe('');

    rerender(
      <SimpleAccordion title="Raw data" outlined>
        <p>Payload.</p>
      </SimpleAccordion>,
    );
    // jsdom drops a border shorthand that holds a var(): the radius stands
    // in for the outline.
    expect(getComputedStyle(accordion()).borderRadius).toBe('12px');
  });

  it('mounts lazy content only while open', async () => {
    render(
      <SimpleAccordion title="Raw data" lazy>
        <p>Payload.</p>
      </SimpleAccordion>,
    );
    expect(screen.queryByText('Payload.')).not.toBeInTheDocument();

    await userEvent.click(trigger('Raw data'));
    expect(screen.getByText('Payload.')).toBeInTheDocument();

    await userEvent.click(trigger('Raw data'));
    expect(screen.queryByText('Payload.')).not.toBeInTheDocument();
  });
});

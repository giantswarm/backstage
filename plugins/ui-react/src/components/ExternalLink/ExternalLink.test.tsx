import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ExternalLink } from './ExternalLink';

describe('ExternalLink', () => {
  it('reports consent when the person follows the link', async () => {
    const onClick = jest.fn();
    render(
      <ExternalLink href="https://example.com" onClick={onClick}>
        Open page
      </ExternalLink>,
    );
    expect(onClick).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('link', { name: /Open page/ }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
  it('opens in a new tab and says so to a screen reader', () => {
    render(
      <ExternalLink href="/customize/connectors?installation=beta">
        Sign in to muster
      </ExternalLink>,
    );

    const link = screen.getByRole('link', {
      name: 'Sign in to muster (opens in a new tab)',
    });
    expect(link).toHaveAttribute(
      'href',
      '/customize/connectors?installation=beta',
    );
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    // bui's Link, with the launch icon and no text arrow.
    expect(link).toHaveClass('bui-Link');
    expect(link.querySelector('svg[aria-hidden="true"]')).toBeInTheDocument();
    expect(link).not.toHaveTextContent('↗');
  });

  it('takes the surrounding font without a variant, and its own with one', () => {
    render(
      <>
        <ExternalLink href="https://example.com/a">Inherits</ExternalLink>
        <ExternalLink href="https://example.com/b" variant="body-small">
          Small
        </ExternalLink>
      </>,
    );

    const inherits = screen.getByRole('link', { name: /^Inherits/ });
    expect(inherits.className).toMatch(/inheritFont/);
    const small = screen.getByRole('link', { name: /^Small/ });
    expect(small).toHaveAttribute('data-variant', 'body-small');
    expect(small.className).not.toMatch(/inheritFont/);
  });

  it('carries a title for a truncated text', () => {
    render(
      <ExternalLink href="https://example.com" title="example-org/api">
        example-org/api
      </ExternalLink>,
    );

    expect(
      screen.getByRole('link', {
        name: 'example-org/api (opens in a new tab)',
      }),
    ).toHaveAttribute('title', 'example-org/api');
  });

  // A flex link (the default) makes each of its child nodes a flex item, and
  // a flex item drops the spaces at its ends: the words must sit in one box,
  // with the icon.
  it.each([
    ['a string', 'view it in full', 'view it in full'],
    [
      'text and elements',
      ['Read ', <code key="c">SKILL.md</code>, ' first'],
      'Read SKILL.md first',
    ],
    [
      'a fragment',
      <>
        Read <code>SKILL.md</code> first
      </>,
      'Read SKILL.md first',
    ],
    [
      'text in pieces',
      ['proposed in ', 'example-org/api', '#', 12],
      'proposed in example-org/api#12',
    ],
  ])('keeps the spaces of %s in one box', (_, children, text) => {
    render(<ExternalLink href="https://example.com">{children}</ExternalLink>);

    const link = screen.getByRole('link', {
      name: `${text} (opens in a new tab)`,
    });
    expect(link.childNodes).toHaveLength(1);
    const box = link.firstElementChild!;
    expect(box.textContent?.startsWith(text)).toBe(true);
    expect(box.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  });

  it('holds the icon to the last word of text in pieces', () => {
    const repo = 'example-org/api';
    const number = 12;
    render(
      <ExternalLink href="https://example.com" display="inline">
        proposed in {repo}#{number}
      </ExternalLink>,
    );

    const held = screen
      .getByRole('link')
      .querySelector('span[style*="nowrap"]');
    expect(held?.textContent).toBe('example-org/api#12 (opens in a new tab)');
  });

  // A truncating child must be the link's flex item: an inline box would
  // ignore its overflow and ellipsis.
  it.each([
    ['one element', <span key="t">example-org/api</span>],
    ['elements only', [<b key="i">!</b>, <span key="t">example-org/api</span>]],
  ])('leaves %s as the link’s own children', (_, children) => {
    render(<ExternalLink href="https://example.com">{children}</ExternalLink>);

    const link = screen.getByRole('link');
    const title = [...link.children].find(
      child => child.textContent === 'example-org/api',
    );
    expect(title?.tagName).toBe('SPAN');
    expect(title?.parentElement).toBe(link);
  });
});

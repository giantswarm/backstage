import { MemoryRouter } from 'react-router-dom';
import { render, screen, within } from '@testing-library/react';

import { TagList } from './TagList';

describe('TagList', () => {
  it('lists every tag, each whole in its tooltip', () => {
    const long = `${'a'.repeat(30)}-${'b'.repeat(32)}`;
    render(<TagList tags={['util', long]} />);

    const items = within(
      screen.getByRole('list', { name: 'Tags' }),
    ).getAllByRole('listitem');
    expect(items.map(item => item.textContent)).toEqual(['util', long]);
    expect(screen.getByText(long).parentElement).toHaveAttribute('title', long);
  });

  it('counts the rest past max', () => {
    render(<TagList tags={['a', 'b', 'c']} max={1} />);

    expect(screen.getByText('2 more tags')).toBeInTheDocument();
    expect(screen.getByText('+2')).toHaveAttribute('aria-hidden');
    expect(screen.getByText('+2').parentElement).toHaveAttribute(
      'title',
      'b, c',
    );
  });

  it('takes no press without getHref', () => {
    render(<TagList tags={['util']} />);
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('links each tag with getHref, looking the same', () => {
    render(
      <MemoryRouter>
        <TagList tags={['util', 'ops']} getHref={tag => `/list?tags=${tag}`} />
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: 'util' })).toHaveAttribute(
      'href',
      '/list?tags=util',
    );
    expect(
      screen.getByRole('link', { name: 'ops' }).querySelector('.bui-Badge'),
    ).toHaveAttribute('title', 'ops');
  });

  it('draws nothing without tags', () => {
    const { container } = render(<TagList tags={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  describe('on one line', () => {
    // Each badge 50px wide, in a cell `width` px wide.
    let width = 150;
    beforeEach(() => {
      width = 150;
      jest
        .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
        .mockReturnValue({ width: 50 } as DOMRect);
      Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
        configurable: true,
        get: () => width,
      });
    });
    afterEach(() => {
      jest.restoreAllMocks();
      // Back to Element's own.
      delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
    });

    const items = () =>
      within(screen.getByRole('list', { name: 'Tags' }))
        .getAllByRole('listitem')
        .map(item => item.textContent);

    it('shows the tags that fit, then +N, its tooltip naming the rest', () => {
      render(<TagList tags={['a', 'b', 'c', 'd']} oneLine />);
      expect(items()).toEqual(['a', 'b', '+22 more tags']);
      expect(
        within(screen.getByRole('list', { name: 'Tags' })).getByText('+2')
          .parentElement,
      ).toHaveAttribute('title', 'c, d');
    });

    it('shows them all when they fit with no +N', () => {
      render(<TagList tags={['a', 'b', 'c']} oneLine />);
      expect(items()).toEqual(['a', 'b', 'c']);
    });

    it('keeps the first tag, cut, where not even it fits', () => {
      width = 30;
      render(<TagList tags={['a', 'b']} oneLine />);
      expect(items()).toEqual(['a', '+11 more tags']);
    });

    it('never shows more than max', () => {
      render(<TagList tags={['a', 'b']} max={1} oneLine />);
      expect(items()).toEqual(['a', '+11 more tags']);
    });
  });
});

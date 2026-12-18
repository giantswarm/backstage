import { useState } from 'react';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { Pager, clampPage, pageCountOf, pageOf } from './Pager';
import { parsePageParam, usePageParam } from './usePageParam';

describe('paging helpers', () => {
  it('counts pages, clamps a page and takes its rows', () => {
    expect(pageCountOf(0)).toBe(1);
    expect(pageCountOf(50)).toBe(1);
    expect(pageCountOf(51)).toBe(2);
    expect(clampPage(9, 120)).toBe(3);
    expect(clampPage(0, 120)).toBe(1);
    const items = Array.from({ length: 120 }, (_, i) => i + 1);
    expect(pageOf(items, 2)).toEqual(items.slice(50, 100));
    expect(pageOf(items, 99)).toEqual(items.slice(100));
  });

  it('reads a page from the address, 1 for anything else', () => {
    expect(parsePageParam('3')).toBe(3);
    for (const value of [null, '', '0', '-2', '1.5', 'two']) {
      expect(parsePageParam(value)).toBe(1);
    }
  });
});

describe('Pager', () => {
  function Harness({
    total,
    initial = 1,
  }: {
    total: number;
    initial?: number;
  }) {
    const [page, setPage] = useState(initial);
    return <Pager page={page} total={total} onPageChange={setPage} />;
  }
  const button = (name: string) => screen.getByRole('button', { name });

  it('renders nothing while the list fits one page', () => {
    const { container } = render(<Harness total={50} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('names the range and the page, and turns pages', async () => {
    render(<Harness total={412} />);
    expect(screen.getByText('1–50 of 412')).toBeInTheDocument();
    expect(screen.getByText('Page 1 of 9')).toBeInTheDocument();
    expect(button('First page')).toBeDisabled();
    expect(button('Previous page')).toBeDisabled();

    await userEvent.click(button('Next page'));
    expect(screen.getByText('51–100 of 412')).toBeInTheDocument();
    expect(screen.getByText('Page 2 of 9')).toBeInTheDocument();

    await userEvent.click(button('Last page'));
    expect(screen.getByText('401–412 of 412')).toBeInTheDocument();
    expect(button('Next page')).toBeDisabled();
    expect(button('Last page')).toBeDisabled();

    await userEvent.click(button('Previous page'));
    expect(screen.getByText('Page 8 of 9')).toBeInTheDocument();
    await userEvent.click(button('First page'));
    expect(screen.getByText('Page 1 of 9')).toBeInTheDocument();
  });

  it('reads a page past the last as the last', () => {
    render(<Harness total={120} initial={7} />);
    expect(screen.getByText('101–120 of 120')).toBeInTheDocument();
    expect(screen.getByText('Page 3 of 3')).toBeInTheDocument();
  });
});

describe('usePageParam', () => {
  let result: { page: number; setPage: (page: number) => void; search: string };
  function Probe({ resetKey }: { resetKey: string }) {
    const [page, setPage] = usePageParam({ resetKey });
    result = { page, setPage, search: useLocation().search };
    return null;
  }
  const renderAt = (entry: string, resetKey = 'a') =>
    render(
      <MemoryRouter initialEntries={[entry]}>
        <Probe resetKey={resetKey} />
      </MemoryRouter>,
    );

  it('keeps the page in the address, and drops it on the first page', () => {
    renderAt('/software/apps?environment=meadow');
    expect(result.page).toBe(1);
    act(() => result.setPage(3));
    expect(result.page).toBe(3);
    expect(result.search).toBe('?environment=meadow&page=3');
    act(() => result.setPage(1));
    expect(result.search).toBe('?environment=meadow');
  });

  it('opens the page a link names, and goes back to the first on a new reset key', () => {
    const { rerender } = renderAt('/software/apps?page=4');
    expect(result.page).toBe(4);
    rerender(
      <MemoryRouter initialEntries={['/software/apps?page=4']}>
        <Probe resetKey="a" />
      </MemoryRouter>,
    );
    expect(result.page).toBe(4);
    rerender(
      <MemoryRouter initialEntries={['/software/apps?page=4']}>
        <Probe resetKey="b" />
      </MemoryRouter>,
    );
    expect(result.page).toBe(1);
    expect(result.search).toBe('');
  });
});

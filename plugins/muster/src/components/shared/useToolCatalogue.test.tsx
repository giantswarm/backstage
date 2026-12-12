import type { ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { TestApiProvider } from '@backstage/test-utils';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  musterApiRef,
  type FilterToolsResponse,
} from '@giantswarm/backstage-plugin-muster-react';
import { useToolCatalogue } from './useToolCatalogue';

function setup(answers: FilterToolsResponse[]) {
  const filterTools = jest.fn();
  answers.forEach(answer => filterTools.mockResolvedValueOnce(answer));
  filterTools.mockResolvedValue(answers[answers.length - 1]);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <TestApiProvider apis={[[musterApiRef, { filterTools }]]}>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </TestApiProvider>
  );
  return { filterTools, wrapper };
}

const ready: FilterToolsResponse = {
  tools: [{ name: 'x_wiki_read', server: 'wiki' }],
  total: 1,
  filtered_count: 1,
  truncated: false,
};

describe('the session catalogue poll', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('polls until no connector is pending and then stops', async () => {
    const pending = { ...ready, tools: [], connecting: ['wiki'] };
    const { filterTools, wrapper } = setup([
      pending,
      pending,
      { ...ready, connecting: [] },
    ]);
    const { result } = renderHook(() => useToolCatalogue('example', true), {
      wrapper,
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1);
    });
    expect(result.current.data?.connecting).toEqual(['wiki']);
    expect(filterTools).toHaveBeenCalledTimes(1);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(3_000);
    });
    expect(result.current.data?.connecting).toEqual(['wiki']);
    expect(filterTools).toHaveBeenCalledTimes(2);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(3_000);
    });
    expect(result.current.data?.tools).toEqual(ready.tools);
    expect(result.current.data?.connecting).toEqual([]);
    expect(filterTools).toHaveBeenCalledTimes(3);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(60_000);
    });
    expect(filterTools).toHaveBeenCalledTimes(3);
  });

  it('keeps older muster responses unchanged and never starts a poll', async () => {
    const { filterTools, wrapper } = setup([ready]);
    const { result } = renderHook(() => useToolCatalogue('example', true), {
      wrapper,
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1);
    });
    expect(result.current.data).toEqual(ready);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(60_000);
    });
    expect(filterTools).toHaveBeenCalledTimes(1);
    expect(result.current.data).not.toHaveProperty('connecting');
  });
});

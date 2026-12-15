import { ReactNode } from 'react';
import { TestApiProvider } from '@backstage/frontend-test-utils';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { gitHubApiRef } from '../../apis/github';
import { useHelmChartValuesSchema } from './useHelmChartValuesSchema';

const SCHEMA_URL =
  'https://raw.githubusercontent.com/example/chart/v1.0.0/values.schema.json';
const COMMON_URL =
  'https://raw.githubusercontent.com/example/chart/v1.0.0/common.schema.json';

jest.mock('./useHelmChartTagManifest', () => ({
  useHelmChartTagManifest: () => ({
    tagManifest: {
      annotations: {
        'io.giantswarm.application.values-schema': SCHEMA_URL,
      },
    },
    error: null,
    isLoading: false,
  }),
}));

function renderWithFiles(files: Record<string, unknown>) {
  const fetchRawContent = jest.fn(async (url: string) => {
    if (!(url in files)) {
      throw new Error(`Failed to fetch ${url}`);
    }
    return JSON.stringify(files[url]);
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <TestApiProvider apis={[[gitHubApiRef, { fetchRawContent }]]}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </TestApiProvider>
  );
  const hook = renderHook(
    () => useHelmChartValuesSchema('gsoci.azurecr.io/charts/example', '1.0.0'),
    { wrapper },
  );
  return { ...hook, fetchRawContent };
}

describe('useHelmChartValuesSchema', () => {
  it('resolves local and external $refs', async () => {
    const { result, fetchRawContent } = renderWithFiles({
      [SCHEMA_URL]: {
        type: 'object',
        $defs: { replicas: { type: 'integer', minimum: 1 } },
        properties: {
          replicas: { $ref: '#/$defs/replicas' },
          image: { $ref: 'common.schema.json#/$defs/image' },
        },
      },
      [COMMON_URL]: {
        $defs: {
          image: {
            type: 'object',
            properties: { tag: { type: 'string' } },
          },
        },
      },
    });

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.schema.properties).toEqual({
      replicas: { type: 'integer', minimum: 1 },
      image: { type: 'object', properties: { tag: { type: 'string' } } },
    });
    expect(fetchRawContent).toHaveBeenCalledWith(COMMON_URL);
  });

  it('returns the raw schema when an external $ref cannot be read', async () => {
    const rawSchema = {
      type: 'object',
      properties: { image: { $ref: 'missing.schema.json' } },
    };
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    const { result } = renderWithFiles({ [SCHEMA_URL]: rawSchema });

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.schema).toEqual(rawSchema);
  });
});

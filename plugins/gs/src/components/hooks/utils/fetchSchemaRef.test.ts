import {
  fetchSchemaRef,
  isAllowedSchemaRefUrl,
  MAX_SCHEMA_REF_LENGTH,
} from './fetchSchemaRef';

const gitHubApi = { fetchRawContent: jest.fn() };

describe('isAllowedSchemaRefUrl', () => {
  it.each([
    'https://schemas.example.com/common.schema.json',
    'https://raw.githubusercontent.com/example/chart/v1/common.schema.json',
    'https://93.184.216.34/schema.json',
    'https://[2606:4700::1111]/schema.json',
    'https://172.32.0.1/schema.json',
  ])('allows %s', url => {
    expect(isAllowedSchemaRefUrl(url)).toBe(true);
  });

  it.each([
    'http://schemas.example.com/common.schema.json',
    'file:///etc/passwd',
    'not a url',
    'https://user:secret@schemas.example.com/schema.json',
    'https://localhost/schema.json',
    'https://LOCALHOST./schema.json',
    'https://admin.localhost/schema.json',
    'https://127.0.0.1:8080/admin',
    'https://2130706433/schema.json',
    'https://0x7f.1/schema.json',
    'https://0.0.0.0/schema.json',
    'https://10.1.2.3/schema.json',
    'https://172.16.0.1/schema.json',
    'https://172.31.255.255/schema.json',
    'https://192.168.1.1/schema.json',
    'https://169.254.169.254/latest/meta-data',
    'https://100.64.0.1/schema.json',
    'https://[::1]/schema.json',
    'https://[::]/schema.json',
    'https://[fe80::1]/schema.json',
    'https://[fd00::1]/schema.json',
    'https://[::ffff:127.0.0.1]/schema.json',
    'https://[::ffff:10.0.0.1]/schema.json',
  ])('refuses %s', url => {
    expect(isAllowedSchemaRefUrl(url)).toBe(false);
  });
});

describe('fetchSchemaRef', () => {
  const fetchMock = jest.fn();
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
  });

  beforeEach(() => {
    fetchMock.mockReset();
    gitHubApi.fetchRawContent.mockReset();
    global.fetch = fetchMock;
  });

  it('refuses a private host without sending a request', async () => {
    await expect(
      fetchSchemaRef('https://10.0.0.5/schema.json', gitHubApi),
    ).rejects.toThrow('Refusing to fetch');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(gitHubApi.fetchRawContent).not.toHaveBeenCalled();
  });

  it('fetches other https URLs without following redirects or sending credentials', async () => {
    fetchMock.mockResolvedValue(new Response('{"type":"string"}'));

    await expect(
      fetchSchemaRef('https://schemas.example.com/a.json', gitHubApi),
    ).resolves.toBe('{"type":"string"}');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://schemas.example.com/a.json',
      {
        redirect: 'error',
        credentials: 'omit',
      },
    );
  });

  it('reads raw.githubusercontent.com through the GitHub API', async () => {
    gitHubApi.fetchRawContent.mockResolvedValue('{}');
    const url = 'https://raw.githubusercontent.com/example/chart/v1/a.json';

    await expect(fetchSchemaRef(url, gitHubApi)).resolves.toBe('{}');
    expect(gitHubApi.fetchRawContent).toHaveBeenCalledWith(url);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reads a file that is not there as empty', async () => {
    fetchMock.mockResolvedValue(new Response('', { status: 404 }));

    await expect(
      fetchSchemaRef('https://schemas.example.com/missing.json', gitHubApi),
    ).resolves.toBe('');
  });

  it('refuses a file over the size cap', async () => {
    fetchMock.mockResolvedValue(
      new Response('x'.repeat(MAX_SCHEMA_REF_LENGTH + 1)),
    );

    await expect(
      fetchSchemaRef('https://schemas.example.com/huge.json', gitHubApi),
    ).rejects.toThrow('larger than');
  });

  it('refuses a file whose declared length is over the cap', async () => {
    fetchMock.mockResolvedValue(
      new Response('{}', {
        headers: { 'content-length': String(MAX_SCHEMA_REF_LENGTH + 1) },
      }),
    );

    await expect(
      fetchSchemaRef('https://schemas.example.com/huge.json', gitHubApi),
    ).rejects.toThrow('larger than');
  });
});

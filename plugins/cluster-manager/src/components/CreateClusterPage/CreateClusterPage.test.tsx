import { renderInTestApp } from '@backstage/frontend-test-utils';
import { analyticsApiRef } from '@backstage/core-plugin-api';
import { mockApis, TestApiProvider } from '@backstage/test-utils';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, Route, Routes, useParams } from 'react-router-dom';
// eslint-disable-next-line @backstage/no-mixed-plugin-imports -- cluster-manager is reached and signed in to through muster.
import { musterApiRef } from '@giantswarm/backstage-plugin-muster';
import {
  ExternalUrlConsentManager,
  externalUrlConsentApiRef,
  PageHeaderActionsProvider,
} from '@giantswarm/backstage-plugin-ui-react';

import {
  RELEASES,
  makeCreateClusterMusterApi,
  type CreateClusterScenario,
} from '../../__testUtils__/createClusterMusterApi';
import type { CreateClusterOffer } from '../../hooks/useCreateClusterOffer';
import {
  CreateClusterPage,
  type CreateClusterLinks,
} from './CreateClusterPage';

jest.mock('@giantswarm/backstage-plugin-muster', () =>
  jest
    .requireActual('@giantswarm/backstage-plugin-muster/testUtils')
    .musterWithSignInLands(),
);
jest.mock('@giantswarm/backstage-plugin-ui-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-ui-react'),
  FileView: ({ filename, content }: { filename: string; content: string }) => (
    <pre data-testid={`code-${filename}`}>{content}</pre>
  ),
}));
jest.mock('@giantswarm/backstage-plugin-kubernetes-react', () => ({
  ...jest.requireActual('@giantswarm/backstage-plugin-kubernetes-react'),
  useResources: (_installation: string, resourceClass: { kind: string }) => ({
    resources: (resourceClass.kind === 'Organization'
      ? ['acme']
      : ['default-identity']
    ).map(name => ({ getName: () => name })),
    isLoading: false,
    errors: [],
  }),
}));

// Where Create cluster is offered is the hook's own rule, tested with the
// classic button: here, the installations it names.
let mockOffer: CreateClusterOffer;
jest.mock('../../hooks/useCreateClusterOffer', () => ({
  useCreateClusterOffer: () => mockOffer,
}));

const LINKS: CreateClusterLinks = {
  details: '/platform/clusters/new',
  review: '/platform/clusters/new/review',
  clusters: '/platform/clusters',
  cluster: ({ installationName, namespace, name }) =>
    `/platform/clusters/${installationName}/${namespace}/${name}`,
};

function ClusterPageStub() {
  const { installationName, namespace, name } = useParams();
  return (
    <h1>
      Cluster {installationName}/{namespace}/{name}
    </h1>
  );
}

async function renderPage(
  scenario: CreateClusterScenario = {},
  path = LINKS.details,
) {
  const { api, callTool } = makeCreateClusterMusterApi(scenario);
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  await renderInTestApp(
    <TestApiProvider
      apis={[
        [musterApiRef, api],
        [externalUrlConsentApiRef, new ExternalUrlConsentManager(jest.fn())],
        [analyticsApiRef, mockApis.analytics.mock()],
      ]}
    >
      <QueryClientProvider client={queryClient}>
        <PageHeaderActionsProvider>
          {/* Leaves the review as the browser's Back would. */}
          <Link to={LINKS.details}>Leave for Details</Link>
          <Routes>
            <Route
              path="/platform/clusters/new/*"
              element={<CreateClusterPage links={LINKS} />}
            />
            <Route
              path="/platform/clusters/:installationName/:namespace/:name"
              element={<ClusterPageStub />}
            />
            <Route path="/platform/clusters" element={<h1>Clusters</h1>} />
          </Routes>
        </PageHeaderActionsProvider>
      </QueryClientProvider>
    </TestApiProvider>,
    { initialRouteEntries: [path], mountPath: '/*' },
  );
  return { callTool, queryClient };
}

/** A promise and the function that settles it. */
function gate() {
  let open = () => {};
  const promise = new Promise<void>(resolve => {
    open = resolve;
  });
  return { promise, open };
}

/** The `create_cluster` calls that wrote, not dry-ran. */
function writes(callTool: jest.Mock) {
  return callTool.mock.calls.filter(
    ([name, args]) =>
      name === 'x_cluster-manager_create_cluster' && !args.dryRun,
  );
}

async function chooseEnvironment(
  user: ReturnType<typeof userEvent.setup>,
  name = 'inst-1',
) {
  await user.click(
    await screen.findByRole('button', {
      name: /Choose an environment\s*Environment/,
    }),
  );
  await user.click(await screen.findByRole('option', { name }));
}

async function fillAndReview(user: ReturnType<typeof userEvent.setup>) {
  await chooseEnvironment(user);
  await user.click(
    await screen.findByRole('button', { name: /Pick an organization/ }),
  );
  await user.click(await screen.findByRole('option', { name: 'acme' }));
  await user.type(screen.getByLabelText(/^Name/), 'demo1');
  await user.click(screen.getByRole('button', { name: 'Review' }));
  await screen.findByTestId('cluster-review');
}

beforeEach(() => {
  mockOffer = { installations: ['inst-1'], isLoading: false };
});

describe('CreateClusterPage', () => {
  it('is a wizard of Details and Review that asks for the environment, even of one', async () => {
    const user = userEvent.setup();
    await renderPage();
    expect(
      await screen.findByRole('heading', { name: 'Describe the cluster' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Details')).toBeInTheDocument();
    expect(screen.getAllByText('Review')).not.toHaveLength(0);
    expect(
      screen.getByRole('button', {
        name: /Choose an environment\s*Environment/,
      }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Review' }));
    expect(
      await screen.findByText('Choose an environment.'),
    ).toBeInTheDocument();
  });

  it('offers the providers by name and only the releases it creates, in rows of their own', async () => {
    const user = userEvent.setup();
    await renderPage();
    await chooseEnvironment(user);

    expect(
      await screen.findByRole('button', { name: /AWS\s*Provider/ }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Release/ }));
    const options = (await screen.findAllByRole('option')).map(
      option => option.textContent,
    );
    expect(options).not.toHaveLength(0);
    expect(options.join()).not.toMatch(/preview|deprecated|not offered/);
    await user.keyboard('{Escape}');

    expect(
      screen.getByRole('link', { name: /Release notes for 33\.1\.0/ }),
    ).toHaveAttribute(
      'href',
      'https://github.com/giantswarm/releases/tree/master/capa/v33.1.0',
    );
  });

  it('shows progress in place of Provider and Release while the releases are read', async () => {
    const user = userEvent.setup();
    await renderPage({ releasesPending: true });
    await chooseEnvironment(user);

    expect(
      await screen.findByRole('progressbar', {
        name: 'Loading the providers and releases…',
      }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Provider/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Release/ })).toBeNull();
  });

  it('says the releases could not be read, with Try again that reads them', async () => {
    const user = userEvent.setup();
    await renderPage({ releasesFailures: 1 });
    await chooseEnvironment(user);

    expect(
      await screen.findByText('Could not read the providers and releases'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Provider/ })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(
      await screen.findByRole('button', { name: /AWS\s*Provider/ }),
    ).toBeInTheDocument();
  });

  it('keeps Provider and Release closed before an environment is chosen', async () => {
    await renderPage();
    await screen.findByRole('heading', { name: 'Describe the cluster' });
    expect(
      screen.getByRole('button', {
        name: /Choose an environment first\s*Provider/,
      }),
    ).toBeDisabled();
    expect(
      screen.getByRole('button', {
        name: /Choose an environment first\s*Release/,
      }),
    ).toBeDisabled();
  });

  it('offers only the providers with a release it creates', async () => {
    const user = userEvent.setup();
    await renderPage({
      releases: {
        providers: ['aws', 'azure'],
        releases: [
          ...RELEASES.releases,
          {
            ...RELEASES.releases[1],
            name: 'azure-33.0.2',
            provider: 'azure',
            version: '33.0.2',
            offered: false,
            note: 'provider azure: this installation creates aws clusters only',
          },
        ],
      },
    });
    await chooseEnvironment(user);

    await user.click(
      await screen.findByRole('button', { name: /AWS\s*Provider/ }),
    );
    expect(
      (await screen.findAllByRole('option')).map(o => o.textContent),
    ).toEqual(['AWS']);
  });

  it('says why where no provider has a release it creates, instead of empty pickers', async () => {
    const user = userEvent.setup();
    await renderPage({
      releases: {
        providers: ['azure'],
        releases: [
          {
            ...RELEASES.releases[1],
            name: 'azure-33.0.2',
            provider: 'azure',
            version: '33.0.2',
            offered: false,
            note: 'provider azure: this installation creates aws clusters only',
          },
        ],
      },
    });
    await chooseEnvironment(user);

    expect(
      await screen.findByText('No cluster can be created on inst-1'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/this installation creates aws clusters only/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Provider/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Release/ })).toBeNull();
  });

  it('links no release notes before a release is chosen', async () => {
    await renderPage();
    await screen.findByRole('heading', { name: 'Describe the cluster' });
    expect(screen.queryByRole('link', { name: /Release notes/ })).toBeNull();
  });

  it('reviews both modes, with the manifests folded under Technical details', async () => {
    const user = userEvent.setup();
    await renderPage({ commit: true });
    await fillAndReview(user);

    expect(
      screen.getByRole('heading', { name: 'Review and create' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /^Commit/ })).toBeChecked();
    expect(screen.getByRole('radio', { name: /^Deploy/ })).toBeEnabled();
    expect(screen.getByTestId('mode-notes')).toHaveTextContent(
      'Git owns this organization',
    );
    expect(screen.getByTestId('cluster-summary')).toHaveTextContent(
      'Create cluster demo1 in organization acme with release 33.1.0.',
    );
    expect(
      within(screen.getByRole('list', { name: 'Objects' })).getByRole('img', {
        name: 'Would be created',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('radiogroup', { name: 'How to create the cluster?' }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/as you/)).toBeNull();
    expect(screen.queryByTestId(/^code-/)).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Technical details' }));
    expect(
      await screen.findByText('The manifest that will be applied.'),
    ).toBeInTheDocument();
    expect(screen.getAllByTestId(/^code-/)).toHaveLength(1);
    expect(screen.getByTestId('code-demo1.yaml')).toHaveTextContent(
      'kind: HelmRelease',
    );
  });

  it('lands on the new cluster’s page after a Deploy', async () => {
    const user = userEvent.setup();
    await renderPage();
    await fillAndReview(user);

    await user.click(screen.getByRole('button', { name: 'Deploy' }));

    expect(
      await screen.findByRole('heading', {
        name: 'Cluster inst-1/org-acme/demo1',
      }),
    ).toBeInTheDocument();
  });

  it('stays on the review with the pull request after a Commit', async () => {
    const user = userEvent.setup();
    await renderPage({ commit: true });
    await fillAndReview(user);

    await user.click(screen.getByRole('button', { name: 'Commit' }));

    expect(
      await screen.findByText('Pull request #7 opened as jane'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Back to clusters' }),
    ).toHaveAttribute('href', '/platform/clusters');
  });

  it('says it could not create the cluster where both dry runs refused', async () => {
    const user = userEvent.setup();
    await renderPage({ commit: true, commitRefused: true, applyRefused: true });
    await fillAndReview(user);

    expect(
      screen.getByText('Could not create the cluster as described'),
    ).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /^Commit/ })).toBeDisabled();
    expect(screen.getByRole('radio', { name: /^Deploy/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Deploy' })).toBeDisabled();
  });

  it('keeps the review while Commit runs, then shows its pull request', async () => {
    const user = userEvent.setup();
    const write = gate();
    const { callTool } = await renderPage({
      commit: true,
      writeGate: write.promise,
    });
    await fillAndReview(user);

    await user.click(screen.getByRole('button', { name: 'Commit' }));
    expect(
      await screen.findByRole('button', { name: 'Committing…' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Details' })).toBeNull();

    await user.click(screen.getByRole('link', { name: 'Leave for Details' }));
    expect(
      screen.getByRole('heading', { name: 'Review and create' }),
    ).toBeInTheDocument();

    write.open();
    expect(
      await screen.findByText('Pull request #7 opened as jane'),
    ).toBeInTheDocument();
    expect(writes(callTool)).toHaveLength(1);
  });

  it('writes the cluster the review checked, not the form edited since', async () => {
    const user = userEvent.setup();
    const dryRun = gate();
    const { callTool } = await renderPage({ dryRunGate: dryRun.promise });
    await chooseEnvironment(user);
    await user.click(
      await screen.findByRole('button', { name: /Pick an organization/ }),
    );
    await user.click(await screen.findByRole('option', { name: 'acme' }));
    await user.type(screen.getByLabelText(/^Name/), 'demo1');
    await user.click(screen.getByRole('button', { name: 'Review' }));
    await screen.findByRole('button', { name: 'Checking…' });
    await user.clear(screen.getByLabelText(/^Name/));
    await user.type(screen.getByLabelText(/^Name/), 'demo2');

    dryRun.open();
    await screen.findByTestId('cluster-review');
    await user.click(screen.getByRole('button', { name: 'Deploy' }));

    await waitFor(() => expect(writes(callTool)).toHaveLength(1));
    expect(writes(callTool)[0][1]).toMatchObject({ name: 'demo1' });
  });

  it('starts a new cluster on Details after a Commit', async () => {
    const user = userEvent.setup();
    await renderPage({ commit: true });
    await fillAndReview(user);
    await user.click(screen.getByRole('button', { name: 'Commit' }));
    await screen.findByText('Pull request #7 opened as jane');

    await user.click(screen.getByRole('link', { name: 'Details' }));
    await user.click(await screen.findByRole('button', { name: 'Review' }));
    await screen.findByTestId('cluster-review');

    expect(screen.queryByText('Pull request #7 opened as jane')).toBeNull();
    expect(screen.getByRole('button', { name: 'Commit' })).toBeEnabled();
  });

  it('words the refusal for Deploy alone where Commit is not offered', async () => {
    const user = userEvent.setup();
    await renderPage({ applyRefused: true });
    await fillAndReview(user);

    expect(
      screen.getByText(/cluster-manager refused to deploy it/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/both ways/)).toBeNull();
  });

  it('keeps cluster-manager’s reads out of a persisted cache', async () => {
    const user = userEvent.setup();
    const { queryClient } = await renderPage({ commit: true });
    await fillAndReview(user);

    const reads = queryClient
      .getQueryCache()
      .getAll()
      .filter(query => query.queryKey[0] === 'muster');
    expect(reads).not.toHaveLength(0);
    expect(reads.every(query => query.meta?.persist === false)).toBe(true);
  });

  it('keeps the form on Back from the review', async () => {
    const user = userEvent.setup();
    await renderPage();
    await fillAndReview(user);

    await user.click(screen.getByRole('button', { name: 'Back' }));

    expect(await screen.findByLabelText(/^Name/)).toHaveValue('demo1');
  });

  it('opens Details for a review reached with nothing to review', async () => {
    await renderPage({}, LINKS.review);
    expect(
      await screen.findByRole('heading', { name: 'Describe the cluster' }),
    ).toBeInTheDocument();
  });

  it('says why where no environment offers it', async () => {
    mockOffer = {
      installations: [],
      isLoading: false,
      disabledReason: 'Clusters are created through cluster-manager, which …',
    };
    await renderPage();
    expect(
      await screen.findByText('Clusters cannot be created here'),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.getByText(/Clusters are created through cluster-manager/),
      ).toBeInTheDocument(),
    );
  });
});

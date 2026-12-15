import type { ReactElement, ReactNode } from 'react';
import { renderInTestApp } from '@backstage/frontend-test-utils';
import { screen } from '@testing-library/react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { mcpServersRouteRef } from '../../routes';
import { McpServersRouter } from './McpServersRouter';

function mockPassThrough({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

jest.mock('../NewMcpServerFormProvider', () => ({
  NewMcpServerFormProvider: mockPassThrough,
}));
jest.mock('../NewMcpServerEditGate', () => ({
  ...jest.requireActual('../NewMcpServerEditGate'),
  NewMcpServerEditGate: mockPassThrough,
}));
jest.mock('../MusterSubPage', () => ({
  MusterSubPage: ({
    installation,
    children,
  }: {
    installation?: string;
    children: ReactNode;
  }) => (
    <>
      <p>Providers on {installation ?? 'the scope'}</p>
      {children}
    </>
  ),
}));
jest.mock('../NewConnectorWizard', () => ({
  NewConnectorConnectPage: () => <p>Wizard connect</p>,
  NewConnectorSignInPage: () => <p>Wizard sign-in</p>,
  NewConnectorTestPage: () => <p>Wizard test</p>,
}));
jest.mock('../ConnectorPage', () => ({
  ConnectorPage: ({ usedBy }: { usedBy?: ReactNode }) => (
    <>
      <p>Connector page</p>
      {usedBy}
    </>
  ),
}));
jest.mock('../ToolPage', () => ({ ToolPage: () => <p>Tool page</p> }));

function Where() {
  const { pathname, search, hash } = useLocation();
  return <p>At {`${pathname}${search}${hash}`}</p>;
}

function renderAt(path: string, usedBy?: ReactElement) {
  return renderInTestApp(
    <Routes>
      <Route path="/customize/connectors" element={<Where />} />
      <Route
        path="/customize/connectors/*"
        element={
          <>
            <Where />
            <McpServersRouter usedBy={usedBy} />
          </>
        }
      />
    </Routes>,
    {
      initialRouteEntries: [path],
      mountedRoutes: { '/customize/connectors': mcpServersRouteRef },
    },
  );
}

describe('McpServersRouter', () => {
  it.each([
    ['/customize/connectors/new', 'Wizard connect', 'the scope'],
    ['/customize/connectors/new/sign-in', 'Wizard sign-in', 'the scope'],
    ['/customize/connectors/new/test', 'Wizard test', 'the scope'],
    ['/customize/connectors/alpha/jira', 'Connector page', 'alpha'],
    ['/customize/connectors/alpha/jira/used-by', 'Connector page', 'alpha'],
    ['/customize/connectors/alpha/jira/tools/search', 'Tool page', 'alpha'],
    ['/customize/connectors/alpha/-/org-x/wiki', 'Connector page', 'alpha'],
    [
      '/customize/connectors/alpha/-/org-x/wiki/usage',
      'Connector page',
      'alpha',
    ],
    [
      '/customize/connectors/alpha/-/org-x/wiki/tools/x_org-x_wiki_search',
      'Tool page',
      'alpha',
    ],
    ['/customize/connectors/alpha/jira/edit', 'Wizard connect', 'alpha'],
    [
      '/customize/connectors/alpha/jira/edit/sign-in',
      'Wizard sign-in',
      'alpha',
    ],
    ['/customize/connectors/alpha/jira/edit/test', 'Wizard test', 'alpha'],
    // An organization's connector: its tool settings, not a page of it.
    [
      '/customize/connectors/alpha/-/org-x/wiki/edit/test',
      'Wizard test',
      'alpha',
    ],
  ])('routes %s', async (path, text, installation) => {
    await renderAt(path);
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(
      screen.getByText(`Providers on ${installation}`),
    ).toBeInTheDocument();
  });

  it.each([
    // An unknown step: the wizard's first.
    ['/customize/connectors/new/review', '/customize/connectors/new'],
    [
      '/customize/connectors/alpha/jira/edit/x',
      '/customize/connectors/alpha/jira/edit',
    ],
    // An installation alone names no page: the list.
    ['/customize/connectors/alpha', '/customize/connectors'],
    // An organization's address without its namespace and name: the list.
    ['/customize/connectors/alpha/-', '/customize/connectors'],
    ['/customize/connectors/alpha/-/org-x', '/customize/connectors'],
  ])('redirects %s to its nearest valid parent', async (path, target) => {
    await renderAt(path);
    expect(await screen.findByText(`At ${target}`)).toBeInTheDocument();
  });

  it.each([
    ['/customize/connectors/new/auth', '/customize/connectors/new/sign-in'],
    ['/customize/connectors/new/verify', '/customize/connectors/new/test'],
    [
      '/customize/connectors/new/auth?installation=alpha#top',
      '/customize/connectors/new/sign-in?installation=alpha#top',
    ],
    [
      '/customize/connectors/alpha/jira/edit/auth',
      '/customize/connectors/alpha/jira/edit/sign-in',
    ],
    [
      '/customize/connectors/alpha/jira/edit/verify?installation=alpha',
      '/customize/connectors/alpha/jira/edit/test?installation=alpha',
    ],
    [
      '/customize/connectors/alpha/jira/edit/verify/',
      '/customize/connectors/alpha/jira/edit/test',
    ],
  ])('redirects the former step %s to %s', async (path, target) => {
    await renderAt(path);
    expect(await screen.findByText(`At ${target}`)).toBeInTheDocument();
  });

  it('hands the attached Used by element to the connector page', async () => {
    await renderAt('/customize/connectors/alpha/jira', <p>Agents using it</p>);
    expect(screen.getByText('Agents using it')).toBeInTheDocument();
  });
});

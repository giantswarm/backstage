import { useEffect, useId, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useRouteRef } from '@backstage/frontend-plugin-api';
import { useQuery } from '@tanstack/react-query';
import {
  Alert,
  Button,
  Flex,
  Link,
  SearchField,
  Select,
  Tag,
  TagGroup,
  Text,
  TextField,
} from '@backstage/ui';
import {
  ExternalLink,
  type BreadcrumbItem,
  CodeBlock,
  EmptyStateCard,
  FileView,
  LoadingIndicator,
  PageSection,
  ShellPage,
  StatusDot,
  useFieldValidation,
  useSelectFieldError,
  safeWebURL,
  type PollingQuery,
} from '@giantswarm/backstage-plugin-ui-react';
import { musterPollingOptions } from '@giantswarm/backstage-plugin-muster-react';

import { useCustomizePaths } from '../../hooks/useCustomizePaths';
import {
  useScopedToolchainInstallations,
  useToolchainManagerClient,
  useToolchainSources,
} from '../../hooks/useToolchainManager';
import { ToolchainsUnchecked } from '../ToolchainsUnchecked';
import { useCreateToolchain } from '../../hooks/useToolchainWrites';
import {
  musterToolchainBuildQueryKey,
  musterToolchainPackagesQueryKey,
} from '../../lib/queryKeys';
import {
  BUILD_STATE_LABEL,
  isFinalBuildState,
  type ToolchainBuild,
  type ToolchainAnswer,
  type WrittenToolchain,
  TOOLCHAINS_BLOCKED,
  TOOLCHAINS_VIA,
} from '../../lib/toolchainManager';
import {
  sharedIdentityReason,
  sharedIdentityTitle,
} from '@giantswarm/backstage-plugin-muster-react';
import { toolchainDetailRouteRef, toolchainsRouteRef } from '../../routes';
import { ToolchainGrantPrompt } from '../ToolchainGrantPrompt';
import { ToolchainReadFailure } from '../ToolchainReadFailure';

/** The address's installation: `?installation=<name>`. */
export const INSTALLATION_SEARCH_PARAM = 'installation';

/**
 * The failed job's log scrolls inside this height, so a long log does not
 * push the rest of the page down; the same cap as a YAML `FileView`.
 * `CodeBlock` lowers it to two fifths of the view on a phone.
 */
const BUILD_LOG_MAX_HEIGHT = '520px';

/** How often the build state is read while it moves. */
const BUILD_POLL_MS = 10_000;

const NAME_PATTERN = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;

function useFrame() {
  const { customize } = useCustomizePaths();
  const toolchainsRoute = useRouteRef(toolchainsRouteRef);
  const breadcrumbs: BreadcrumbItem[] = [
    { label: 'Customize', href: customize },
    { label: 'Toolchains', href: toolchainsRoute?.() },
    { label: 'New toolchain' },
  ];
  return { breadcrumbs, documentTitle: ['New toolchain', 'Toolchains'] };
}

/** A build's state as a dot: green once published, red once failed. */
function buildTone(build: ToolchainBuild) {
  switch (build.state) {
    case 'published':
      return 'success' as const;
    case 'failed':
    case 'closed':
      return 'danger' as const;
    case 'unreleased':
      return 'warning' as const;
    default:
      return 'info' as const;
  }
}

/**
 * How often the build state is read again: until it is final, and not while
 * the answer has a status (a grant to give), which waits for the person; the
 * prompt's sign-in reads it again, and a build state polls again.
 */
export function buildPollInterval(
  query: PollingQuery<{ build?: ToolchainBuild; status?: string }>,
): number | false {
  if (query.state.data?.status) {
    return false;
  }
  const state = query.state.data?.build?.state;
  return state && isFinalBuildState(state) ? false : BUILD_POLL_MS;
}

/** The pull request's way from its checks to the published image. */
function BuildStatus({
  installation,
  name,
  source,
  pull,
}: {
  installation: string;
  name: string;
  source: string;
  pull: number;
}) {
  const client = useToolchainManagerClient(installation);
  const detailRoute = useRouteRef(toolchainDetailRouteRef);
  const logHeadingId = useId();
  const status = useQuery({
    queryKey: musterToolchainBuildQueryKey(installation, source, name, pull),
    queryFn: () => client!.buildStatus({ name, source, pull }),
    enabled: Boolean(client),
    retry: false,
    // Until the build is final; not from a hidden tab, not after muster
    // answered that the person is not signed in to the toolchain-manager.
    ...musterPollingOptions(buildPollInterval),
  });
  const build = status.data?.build;
  if (status.error) {
    return (
      <Alert
        status="warning"
        title="The build state could not be read"
        description={status.error.message}
      />
    );
  }
  if (!build) {
    return status.data?.status ? (
      <ToolchainGrantPrompt
        installation={installation}
        answer={status.data}
        onConnected={status.refetch}
      />
    ) : (
      <LoadingIndicator label="Reading the build state…" />
    );
  }
  return (
    <Flex direction="column" gap="2">
      <StatusDot
        tone={buildTone(build)}
        label={BUILD_STATE_LABEL[build.state]}
      />
      {(build.jobs ?? []).map(job => {
        const jobURL = safeWebURL(job.url);
        return (
          <Text key={job.name} variant="body-small" color="secondary">
            {jobURL ? (
              <ExternalLink href={jobURL} display="inline">
                {job.name}
              </ExternalLink>
            ) : (
              job.name
            )}
            : {job.state}
          </Text>
        );
      })}
      {build.state === 'published' && (
        <Text variant="body-medium">
          {build.image}.{' '}
          <Link href={detailRoute?.({ installation, name })}>Open {name}</Link>
        </Text>
      )}
      {build.log && (
        <Flex direction="column" gap="1">
          <Text as="h3" id={logHeadingId} variant="body-small" weight="bold">
            Log of the failed job
          </Text>
          {/* The error is at the log's end: it opens there. */}
          <CodeBlock
            text={build.log}
            maxHeight={BUILD_LOG_MAX_HEIGHT}
            scrollToEnd
            aria-labelledby={logHeadingId}
          />
        </Flex>
      )}
    </Flex>
  );
}

/**
 * New toolchain, under Customize → Toolchains: a name, the source it goes
 * to and Alpine packages picked from the toolchain-manager's search, which
 * writes the Dockerfile (`add_packages`, nothing written to a repository);
 * Open pull request then adds it to the source as the person
 * (`create_toolchain`), and the page follows its checks, merge and release
 * (`toolchain_build_status`) to the published image. No Dockerfile is
 * written by hand here.
 */
export function NewToolchainPage() {
  const frame = useFrame();
  const { installations, sharedIdentity, hasToolchains, unchecked, recheck } =
    useScopedToolchainInstallations();
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = searchParams.get(INSTALLATION_SEARCH_PARAM);
  const installation =
    requested && installations.includes(requested)
      ? requested
      : installations[0];

  // The first installation that answers is pinned in the address: one that
  // answers later never takes the form, and what was typed, away from it.
  useEffect(() => {
    if (!requested && installation) {
      setSearchParams(
        params => {
          params.set(INSTALLATION_SEARCH_PARAM, installation);
          return params;
        },
        { replace: true },
      );
    }
  }, [requested, installation, setSearchParams]);

  if (hasToolchains === false) {
    return (
      <ShellPage title="New toolchain" {...frame}>
        {sharedIdentity.length > 0 ? (
          <EmptyStateCard
            title={sharedIdentityTitle(TOOLCHAINS_BLOCKED, sharedIdentity)}
            description={sharedIdentityReason(TOOLCHAINS_VIA, sharedIdentity)}
          />
        ) : (
          <EmptyStateCard
            title="Toolchains are not available here"
            description="No environment in scope runs the toolchain-manager. Ask your platform team to turn toolchains on."
          />
        )}
      </ShellPage>
    );
  }
  if (hasToolchains === 'unchecked') {
    return (
      <ShellPage title="New toolchain" {...frame}>
        <ToolchainsUnchecked unchecked={unchecked} onRetry={recheck} />
      </ShellPage>
    );
  }
  if (!installation) {
    return (
      <ShellPage title="New toolchain" {...frame}>
        <LoadingIndicator label="Reading the environments…" />
      </ShellPage>
    );
  }
  return (
    <ShellPage
      title="New toolchain"
      {...frame}
      description="Pick the packages a coding agent’s session needs; the toolchain-manager writes the Dockerfile and opens it as your pull request in a source."
      actions={
        installations.length > 1 ? (
          <Select
            label="Environment"
            size="small"
            options={installations.map(id => ({ id, label: id }))}
            selectedKey={installation}
            onSelectionChange={key =>
              key &&
              setSearchParams(
                params => {
                  params.set(INSTALLATION_SEARCH_PARAM, String(key));
                  return params;
                },
                { replace: true },
              )
            }
          />
        ) : undefined
      }
    >
      <NewToolchainForm key={installation} installation={installation} />
    </ShellPage>
  );
}

/** The pull request that adds the toolchain, linked when its URL is safe. */
function PullLink({ href, text }: { href: string | undefined; text: string }) {
  return href ? (
    <ExternalLink href={href} display="inline">
      {text}
    </ExternalLink>
  ) : (
    <>{text}</>
  );
}

function NewToolchainForm({ installation }: { installation: string }) {
  const client = useToolchainManagerClient(installation);
  const sources = useToolchainSources(installation);
  const offered = (sources.data?.sources ?? []).filter(
    source => source.offered,
  );
  const [name, setName] = useState('');
  const [source, setSource] = useState<string>();
  const [query, setQuery] = useState('');
  const [searched, setSearched] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [written, setWritten] = useState<WrittenToolchain>();
  // The manager's answer in place of the Dockerfile: a grant to give first.
  const [writeAnswer, setWriteAnswer] = useState<ToolchainAnswer>();
  const [writeError, setWriteError] = useState<string>();
  const [isWriting, setWriting] = useState(false);
  const create = useCreateToolchain(installation);
  const scope = useRef<HTMLDivElement>(null);
  const validation = useFieldValidation(scope);

  const chosenSource =
    source ?? (offered.length === 1 ? offered[0].name : undefined);
  const errors = {
    name: NAME_PATTERN.test(name)
      ? undefined
      : 'Use lowercase letters, digits and dashes, e.g. helm-tools',
    source: chosenSource ? undefined : 'Choose the source it goes to',
    packages: picked.length > 0 ? undefined : 'Add at least one package',
  };
  const sourceError = useSelectFieldError(
    validation.errorFor('source', errors.source),
  );

  const search = useQuery({
    queryKey: musterToolchainPackagesQueryKey(installation, searched),
    queryFn: () => client!.searchPackages(searched),
    enabled: Boolean(client) && searched.length > 0,
    retry: false,
  });

  // Which name and picks the newest write is for: a change while a write is
  // in flight makes its answer stale, and a stale Dockerfile is dropped.
  const writeRun = useRef(0);

  // A change to the picks or the name invalidates the written Dockerfile.
  const changed = (apply: () => void) => {
    apply();
    writeRun.current += 1;
    setWritten(undefined);
    setWriteAnswer(undefined);
    create.reset();
  };

  const write = async () => {
    if (errors.name || errors.source || errors.packages) {
      validation.reveal();
      return;
    }
    const run = ++writeRun.current;
    setWriting(true);
    setWriteError(undefined);
    setWriteAnswer(undefined);
    try {
      const answer = await client!.addPackages({ name, packages: picked });
      if (run === writeRun.current) {
        if ('dockerfile' in answer) {
          setWritten(answer);
        } else {
          setWriteAnswer(answer);
        }
      }
    } catch (error) {
      if (run === writeRun.current) {
        setWriteError(error instanceof Error ? error.message : String(error));
      }
    } finally {
      setWriting(false);
    }
  };

  const created = create.data?.created;

  return (
    <Flex direction="column" gap="6" ref={scope}>
      <PageSection title="Toolchain">
        <Flex direction="column" gap="3" style={{ maxWidth: 560 }}>
          <TextField
            label="Name"
            isRequired
            description="The directory toolchains/<name> and where a session mounts it, /opt/kagent/tools/<name>."
            placeholder="helm-tools"
            value={name}
            isReadOnly={Boolean(created)}
            onChange={value => changed(() => setName(value))}
            {...validation.textFieldProps('name', errors.name)}
          />
          <div>
            <Select
              label="Source"
              isRequired
              description="The repository the pull request is opened in; you need push access to it."
              placeholder={
                sources.isPending ? 'Reading the sources…' : 'No source'
              }
              options={offered.map(candidate => ({
                id: candidate.name,
                label: candidate.repository,
              }))}
              selectedKey={chosenSource ?? null}
              isDisabled={Boolean(created)}
              onSelectionChange={key =>
                setSource(key ? String(key) : undefined)
              }
              {...sourceError.selectProps}
            />
            {sourceError.message}
          </div>
          {sources.data?.status && (
            <ToolchainGrantPrompt
              installation={installation}
              answer={sources.data}
            />
          )}
        </Flex>
      </PageSection>

      <PageSection
        title="Packages"
        description="Alpine packages, each pinned to its version on the newest branch and installed with its dependencies. The toolchain declares the command of each package’s name."
      >
        <Flex direction="column" gap="3" style={{ maxWidth: 720 }}>
          <form
            onSubmit={event => {
              event.preventDefault();
              setSearched(query.trim());
            }}
          >
            <Flex gap="2" align="end">
              <div style={{ flex: 1 }}>
                <SearchField
                  label="Search packages"
                  placeholder="e.g. helm"
                  value={query}
                  onChange={setQuery}
                  onSubmit={value => setSearched(value.trim())}
                />
              </div>
              <Button type="submit" variant="secondary">
                Search
              </Button>
            </Flex>
          </form>
          {search.error && (
            <ToolchainReadFailure
              installation={installation}
              error={search.error}
              title="Could not search the packages"
              onRetry={search.refetch}
            />
          )}
          {search.isFetching && <LoadingIndicator label="Searching…" />}
          {search.data?.status && !search.isFetching && (
            <ToolchainGrantPrompt
              installation={installation}
              answer={search.data}
            />
          )}
          {search.data && !search.data.status && !search.isFetching && (
            <Flex direction="column" gap="1">
              {search.data.packages.length === 0 && (
                <Text variant="body-small" color="secondary">
                  No package matches {searched}.
                </Text>
              )}
              {search.data.packages.slice(0, 10).map(pkg => {
                const branch = search.data.branches[0];
                const version = branch ? pkg.versions[branch] : undefined;
                const isPicked = picked.includes(pkg.name);
                return (
                  <Flex key={pkg.name} align="center" justify="between" gap="2">
                    <Text variant="body-medium">
                      <strong>{pkg.name}</strong>
                      {version ? ` ${version}` : ''}
                      {pkg.description ? ` · ${pkg.description}` : ''}
                    </Text>
                    <Button
                      size="small"
                      variant="secondary"
                      isDisabled={isPicked || !version || Boolean(created)}
                      onPress={() =>
                        changed(() =>
                          setPicked(current => [...current, pkg.name]),
                        )
                      }
                    >
                      {isPicked ? 'Added' : 'Add'}
                    </Button>
                  </Flex>
                );
              })}
            </Flex>
          )}
          <Flex direction="column" gap="1">
            <Text variant="body-small" weight="bold">
              Picked
            </Text>
            {picked.length === 0 ? (
              <Text
                variant="body-small"
                color={
                  validation.errorFor('packages', errors.packages)
                    ? 'danger'
                    : 'secondary'
                }
              >
                {validation.errorFor('packages', errors.packages) ??
                  'No package yet.'}
              </Text>
            ) : (
              <TagGroup
                aria-label="Picked packages"
                onRemove={
                  created
                    ? undefined
                    : keys =>
                        changed(() =>
                          setPicked(current =>
                            current.filter(pkg => !keys.has(pkg)),
                          ),
                        )
                }
              >
                {picked.map(pkg => (
                  <Tag key={pkg} id={pkg}>
                    {pkg}
                  </Tag>
                ))}
              </TagGroup>
            )}
          </Flex>
        </Flex>
      </PageSection>

      <PageSection
        title="Dockerfile"
        description="Written by the toolchain-manager from the packages; nothing is written to a repository until you open the pull request."
        action={
          <Button
            variant={written ? 'secondary' : 'primary'}
            isDisabled={isWriting || Boolean(created)}
            onPress={write}
          >
            {isWriting ? 'Writing…' : 'Write Dockerfile'}
          </Button>
        }
      >
        {writeError && (
          <Alert
            status="danger"
            title="Could not write the Dockerfile"
            description={writeError}
          />
        )}
        {writeAnswer?.status && !written && (
          <ToolchainGrantPrompt
            installation={installation}
            answer={writeAnswer}
            // With the grant given, the Dockerfile is written.
            onConnected={write}
          />
        )}
        {written ? (
          <FileView
            content={written.dockerfile}
            filename="Dockerfile"
            path={written.path.replace(/\/Dockerfile$/, '')}
          />
        ) : (
          !writeAnswer?.status && (
            <Text variant="body-small" color="secondary">
              Pick the packages, then write the Dockerfile to review it.
            </Text>
          )
        )}
      </PageSection>

      {written && chosenSource && (
        <PageSection
          title="Pull request"
          description="Opened as you in the source; its CI runs the toolchain contract check, and its merge publishes the toolchain."
          action={
            created ? undefined : (
              <Button
                variant="primary"
                isDisabled={create.isPending}
                onPress={() =>
                  create.mutate({
                    dockerfile: written.dockerfile,
                    name,
                    source: chosenSource,
                  })
                }
              >
                {create.isPending ? 'Opening…' : 'Open pull request'}
              </Button>
            )
          }
        >
          {create.error && (
            <Alert
              status="danger"
              title="Could not open the pull request"
              description={create.error.message}
            />
          )}
          {create.data && !created && (
            <ToolchainGrantPrompt
              installation={installation}
              answer={create.data}
              // With the grant given, the same pull request is opened.
              onConnected={() =>
                create.variables && create.mutate(create.variables)
              }
            />
          )}
          {created && (
            <Flex direction="column" gap="3">
              <Text variant="body-medium">
                <PullLink
                  href={safeWebURL(created.pullURL)}
                  text={`${created.repository}#${created.pull}`}
                />{' '}
                adds {created.toolchain} on the branch {created.branch}.
              </Text>
              <BuildStatus
                installation={installation}
                name={created.toolchain}
                source={created.source}
                pull={created.pull}
              />
            </Flex>
          )}
        </PageSection>
      )}
    </Flex>
  );
}

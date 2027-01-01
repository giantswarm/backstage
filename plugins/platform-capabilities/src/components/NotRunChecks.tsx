import { Button, Flex, Text } from '@backstage/ui';
import { useApi } from '@backstage/frontend-plugin-api';
import {
  externalUrlConsentApiRef,
  NewTabLabel,
  SimpleAccordion,
} from '@giantswarm/backstage-plugin-ui-react';
import { useQueryClient } from '@tanstack/react-query';
import { VerifyDimension, VerifyResult } from '../apis';
import { count, notChecked, NotRun } from '../lib/comparison';
import { LIST_STYLE } from './DimensionItem';
import { ErrorAlert } from './ErrorAlert';
import { useLiveVerify, verifyKey } from './queries';

/** The line a list of checks opens from takes the row's width beside the button. */
const GROW = { flex: 1 };

/**
 * One check by name: its id and the definition's key, and muster's sign-in
 * where the check ran and found the installation not connected.
 */
function CheckLine({ dimension }: { dimension: VerifyDimension }) {
  const auth = dimension.live?.authRequired;
  return (
    <li data-testid={`check-${dimension.id}`}>
      <code>{dimension.id}</code>
      {dimension.key ? ` — ${dimension.key}` : ''}
      {auth?.authUrl && (
        <>
          {' · '}
          <ConnectButton url={auth.authUrl} server={auth.server} />
        </>
      )}
    </li>
  );
}

/** muster's connect page, opened after the person agrees to it. */
function ConnectButton({ url, server }: { url: string; server: string }) {
  const consentApi = useApi(externalUrlConsentApiRef);
  return (
    <Button
      variant="tertiary"
      size="small"
      onPress={() => void consentApi.open({ url, requester: server })}
    >
      <NewTabLabel>Connect {server} in muster</NewTabLabel>
    </Button>
  );
}

/** A skipped-check note: the line the checks open from, smaller than the record's lines. */
function Note({ children }: { children: React.ReactNode }) {
  return (
    <Text as="span" variant="body-small" color="secondary">
      {children}
    </Text>
  );
}

/** The checks of one endpoint that did not answer, under the manager's reason with the request's error. */
function Endpoint({ notRun: [reason, dimensions] }: { notRun: NotRun }) {
  return (
    <div data-testid="endpoint">
      <Text variant="body-small" color="secondary">
        {reason}
      </Text>
      <ul style={LIST_STYLE}>
        {dimensions.map(d => (
          <CheckLine key={d.id} dimension={d} />
        ))}
      </ul>
    </div>
  );
}

/** The checks that did not run for one reason, by name under a line that counts them. */
function Reason({
  notRun: [reason, dimensions],
  words,
  testId,
}: {
  notRun: NotRun;
  words: string;
  testId: string;
}) {
  return (
    <div data-testid={testId}>
      <SimpleAccordion
        title={
          <Note>
            {count(dimensions.length, 'check')} {words}: {reason}
          </Note>
        }
      >
        <ul style={LIST_STYLE}>
          {dimensions.map(d => (
            <CheckLine key={d.id} dimension={d} />
          ))}
        </ul>
      </SimpleAccordion>
    </div>
  );
}

/**
 * The checks the comparison did not run, each by name under an expandable
 * line: those that need the person's session on the installation, with the
 * button that runs them as the person through muster (the live half merged
 * into the comparison the tab holds, so the checks that answered leave this
 * list for the features); those whose endpoint did not answer, as one line
 * counting the endpoints with the manager's reason and the request's error
 * behind it; the rest under the manager's reason; and those not checked by
 * design, which are no gap, under theirs. A comparison the tab does not hold (a dialog's review) lists them without the button.
 */
export function NotRunChecks({ result }: { result: VerifyResult }) {
  const pending = notChecked(result.features ?? []);
  const live = useLiveVerify(result.installation, result.capability);
  const queryClient = useQueryClient();
  const held =
    queryClient.getQueryData(
      verifyKey(result.installation, result.capability),
    ) === result;
  if (
    pending.session.length === 0 &&
    pending.unreachable.length === 0 &&
    pending.byDesign.length === 0 &&
    pending.other.length === 0
  ) {
    return null;
  }
  return (
    <>
      {pending.session.length > 0 && (
        <Flex gap="2" align="start" justify="between">
          <div data-testid="needs-session" style={GROW}>
            <SimpleAccordion
              title={
                <Note>
                  {pending.session.length === 1
                    ? '1 check needs'
                    : `${pending.session.length} checks need`}{' '}
                  your session on {result.installation}
                </Note>
              }
            >
              <ul style={LIST_STYLE}>
                {pending.session.map(d => (
                  <CheckLine key={d.id} dimension={d} />
                ))}
              </ul>
            </SimpleAccordion>
          </div>
          {held && (
            <Button
              variant="secondary"
              size="small"
              onPress={() => live.mutate(result)}
              isDisabled={live.isPending}
            >
              {live.isPending ? 'Reading as you…' : 'Run them as you'}
            </Button>
          )}
        </Flex>
      )}
      {live.error && (
        <ErrorAlert
          title="The checks did not run as you"
          error={live.error as Error}
        />
      )}
      {pending.unreachable.length > 0 && (
        <div data-testid="unreachable">
          <SimpleAccordion
            title={
              <Note>
                {count(pending.unreachable.length, 'endpoint')} did not answer
              </Note>
            }
          >
            <Flex direction="column" gap="1">
              {pending.unreachable.map(notRun => (
                <Endpoint key={notRun[0]} notRun={notRun} />
              ))}
            </Flex>
          </SimpleAccordion>
        </div>
      )}
      {pending.other.map(notRun => (
        <Reason
          key={notRun[0]}
          notRun={notRun}
          words="could not run"
          testId="not-run"
        />
      ))}
      {pending.byDesign.map(notRun => (
        <Reason
          key={notRun[0]}
          notRun={notRun}
          words="not needed"
          testId="by-design"
        />
      ))}
    </>
  );
}

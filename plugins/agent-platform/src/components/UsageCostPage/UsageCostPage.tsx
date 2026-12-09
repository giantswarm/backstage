import { useLocation } from 'react-router-dom';
import { Flex, Link, Text } from '@backstage/ui';
import { ContentColumn, Stat } from '@giantswarm/backstage-plugin-ui-react';
import {
  lastDaysNoun,
  usageWindowNoun,
  usageWindowPhrase,
} from '@giantswarm/backstage-plugin-gs-react';
import { makeStyles, Theme } from '@material-ui/core';
import { useLlmUsageView } from '../../hooks/useLlmUsageView';
import { useSessionUsage } from '../../hooks/useSessionUsage';
import { useUsageOrganization } from '../../hooks/useUsageOrganization';
import { useUsageWindow } from '../../hooks/useUsageWindow';
import {
  formatUsd,
  isConvertedCurrency,
  useCurrency,
} from '../../lib/formatNumbers';
import type { LlmOrganizationRow } from '../../lib/llmUsage';
import { tenantInSentence } from '../../lib/tenants';
import { withUsageOrganization } from '../../lib/usageOrganization';
import {
  CostKpiTiles,
  CostPerDayCard,
  DataStartNote,
  LlmByAgentTable,
  LlmByLineTable,
  LlmByModelTable,
  LlmByOrganizationTable,
  LlmByPersonTable,
  LlmUsageState,
  PricingCoverageAlert,
  PricingCoverageNote,
  USAGE_LINE_LABELS,
} from '../LlmUsage';
import { useOrganizationDirectory } from '../OrganizationDirectoryProvider';

const useStyles = makeStyles((theme: Theme) => ({
  row: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: theme.spacing(3),
  },
}));

/** What a person is in the by-person tables, under the last of them. */
const PERSON_NOTE =
  "A person is the gateway's user label: whom the runtime ran the turn for, an email. No person recorded marks calls the runtime named nobody for, the Claude harness's among them, and every call of an environment that switched the label off.";

/**
 * Where the money went: the window's spend against the previous one, the
 * blended rate and the cache-read share behind it, spend over time, and the
 * full breakdowns by agent and by model.
 *
 * **The one home for money** (`design-context/implementation/usage-metrics-ia.md`):
 * every $ breakdown on the Usage screen is here. The Overview carries the spend
 * total only as a teaser tile pointing here; the reader's own session cost is
 * Your sessions', a different scope (kagent, the caller only) the gateway
 * cannot answer per session.
 *
 * The two breakdowns and the Overview's tiles are reductions of the same two
 * Mimir answers, so they cannot disagree — and because both views run the same
 * queries through react-query's cache, switching between them costs nothing.
 *
 * Both tables are also the **table view** the charts require: several hues in
 * the categorical palette sit below 3:1 against the card surface, so the exact
 * figures have to be readable somewhere that does not depend on telling two
 * fills apart.
 *
 * **An organization's two lines** (giantswarm/giantswarm#39343): narrowed to
 * an organization with a public namespace, every figure is the
 * organization's, its private and its public line together, and the
 * Private and public card splits it into the two; in a calendar month each
 * line has its own by-person table. Across every organization, its row is
 * the two lines together, as the narrowed view it opens.
 *
 * **Without the gateway metrics** the page keeps the honest one-paragraph
 * state (`LlmUsageState`), compact in the content column — but when the
 * reader's own runtimes reported a cost through kagent, that figure shows
 * beneath it: it is the one cost this installation *can* answer, and it is
 * measured, not estimated. Never a fleet total, and the tile says so.
 */
export function UsageCostPage() {
  const { directory, platformNamespaceOf, publicOwnerOf } =
    useOrganizationDirectory();
  const classes = useStyles();
  // The window: days back from today, or one calendar month, the chargeback
  // view (giantswarm/backstage#2672): a month also reads the by-person rows.
  const { window, days } = useUsageWindow();
  const month = window.kind === 'month' ? window.month : undefined;
  // The organization scope, when a link or the scope bar names one: every
  // query below then carries its namespace, so every figure is that
  // organization's (giantswarm/giantswarm#36698, D8).
  const { namespace } = useUsageOrganization();
  const { pathname, search } = useLocation();
  // `comparePrevious` is the one extra query the delta on the spend tile
  // needs; only this view pays for it.
  const view = useLlmUsageView({
    days,
    month,
    org: namespace,
    comparePrevious: true,
    byPerson: month !== undefined,
  });
  const { usage, installation } = view;
  const currency = useCurrency(installation);
  const converted = isConvertedCurrency(currency);

  // Whose spend the caption says it is, and where a row of the organization
  // table takes the reader: the same page, narrowed to that organization.
  // Unattributed traffic has no namespace to narrow to.
  const scope = namespace
    ? tenantInSentence(
        namespace,
        directory,
        platformNamespaceOf(installation ?? ''),
      )
    : 'every organization';
  const hrefForOrganization = (row: LlmOrganizationRow) =>
    row.kind === 'unattributed'
      ? undefined
      : withUsageOrganization(pathname, search, row.namespace);
  // The organization's two lines, where the scope has them, and whose they
  // are for the Public badge: the organization `list_organizations` names
  // for the public namespace.
  const lines = usage?.lines;
  const publicLine = lines?.find(line => line.kind === 'public');
  const lineOwner = publicLine
    ? (publicOwnerOf(installation ?? '', publicLine.namespace) ?? {
        organization:
          directory.get(namespace ?? '')?.organization ?? namespace ?? '',
      })
    : undefined;

  // Only read for the gateway-less fallback below; the query key is shared
  // with the Overview and the Your sessions tab, so this costs no extra round.
  const sessionUsage = useSessionUsage(installation);
  const costUsd =
    !sessionUsage.isNotDeployed && !sessionUsage.isError
      ? sessionUsage.usage?.totals.costUsd
      : undefined;
  const sessionWindowDays = sessionUsage.usage?.windowDays || 30;

  // Today's bar is real spend so far — queried over elapsed-time-since-midnight
  // rather than extrapolated to a whole day — and that it therefore sits below
  // a full day needs no saying: a reader looking at a partial day already
  // knows what time it is.
  const windowNoun = usageWindowNoun(window);
  const windowNote = `${windowNoun.charAt(0).toUpperCase()}${windowNoun.slice(1)}.`;

  return (
    <ContentColumn>
      <Flex direction="column" gap="6">
        {/* One short caption, not a heading: the tab above already names
            the view. How the spend is priced is the footnote's to say. Whose
            spend, and for whom, is the caption's: every organization's, for
            everyone who may read the environment's metrics — the portal adds
            no check of its own (agent-permissions plan, D8 T1). */}
        <Text as="p" variant="body-medium" color="secondary">
          Shows the spend of {scope}
          {installation && (
            <>
              {' '}
              on <strong>{installation}</strong>
            </>
          )}{' '}
          {usageWindowPhrase(window)}, for everyone who can read this
          environment's metrics.
          {namespace && (
            <>
              {' '}
              <Link href={withUsageOrganization(pathname, search, undefined)}>
                Show all organizations
              </Link>
            </>
          )}
        </Text>

        <LlmUsageState view={view} />

        {view.state === 'unavailable' && costUsd !== undefined && (
          <>
            <div className={classes.row}>
              <Stat
                variant="tile"
                label="Reported cost"
                hint="Shows what your agents' runtimes reported for your turns, over kagent's window. Only some runtimes report a cost, and there is never a fleet total."
                value={formatUsd(costUsd)}
                sub={`your sessions, over ${lastDaysNoun(sessionWindowDays)}`}
              />
            </div>
            <Text variant="body-small" color="secondary">
              This is the only cost figure available without the gateway's
              gen_ai metrics. The Your sessions tab breaks it down.
            </Text>
          </>
        )}

        {view.state === 'ready' && usage && (
          <>
            <DataStartNote usage={usage} />
            <CostKpiTiles
              usage={usage}
              currency={currency}
              windowDays={usage.windowDays}
              window={window}
            />
            {/* Beside the headline it qualifies: every figure on this page
                understates the bill by what an unpriced model spent, and
                the detail table below says which models and why. */}
            <PricingCoverageAlert
              rows={usage.unpricedModels}
              scopeNote={
                namespace
                  ? `Counted across every organization, not only ${scope}: the price lookups carry no organization.`
                  : undefined
              }
            />
            <div className={classes.row}>
              <CostPerDayCard
                daily={usage.costPerDay}
                note={windowNote}
                currency={currency}
              />
            </div>
            {/* The organization's spend as its two lines: what it pays for
                its own agents, and for the agents it shares. */}
            {lines && lineOwner && (
              <LlmByLineTable
                lines={lines}
                owner={lineOwner}
                currency={currency}
                note="The organization pays for both lines. Private is what the agents of its organization namespace spent; Public is what the agents it shares with everyone on the environment spent in its public namespace, whoever ran them."
              />
            )}
            {/* The roll-up by organization, the cost centre: only across
                every organization — narrowed to one it would be one row,
                and the caption already names it. */}
            {!namespace && (
              <LlmByOrganizationTable
                rows={usage.byOrganization}
                currency={currency}
                hrefFor={hrefForOrganization}
                emptyMessage="The gateway attributed no calls to an organization in this window."
                note="An organization is the namespace its agents run in, so its row covers every agent and every user there, and also its public namespace, where it shares agents with everyone on the environment. None is the platform's shared agents, available to every organization. Unattributed marks calls the gateway placed in no namespace; a call it could match to no agent still counts for its namespace. Open an organization to narrow every figure on this page to it, with its private and its public line apart."
              />
            )}
            <LlmByAgentTable
              rows={usage.byAgent}
              currency={currency}
              emptyMessage="The gateway attributed no calls to an agent in this window."
              note="The runtime names each call's agent and person; the gateway records them for calls through the Substrate egress and attributes any other call to the calling pod's ServiceAccount. A row covers everyone's traffic through that agent. Removed marks an agent this portal no longer knows, and its spend stays in the totals. Unattributed marks traffic matched to no caller."
            />
            {/* The monthly view's chargeback rows: who, beside which agent;
                an organization's two lines each by person. */}
            {month !== undefined &&
              (lines ? (
                lines.map((line, index) => (
                  <LlmByPersonTable
                    key={line.id}
                    title={`${USAGE_LINE_LABELS[line.kind]} line by person`}
                    rows={line.byPerson ?? []}
                    currency={currency}
                    emptyMessage={`The gateway named no person on a call of the ${USAGE_LINE_LABELS[line.kind].toLowerCase()} line in this month.`}
                    note={index === lines.length - 1 ? PERSON_NOTE : undefined}
                  />
                ))
              ) : (
                <LlmByPersonTable
                  rows={usage.byPerson ?? []}
                  currency={currency}
                  emptyMessage="The gateway named no person on a call in this month."
                  note={PERSON_NOTE}
                />
              ))}
            <LlmByModelTable
              rows={usage.byModel}
              currency={currency}
              emptyMessage="No model answered a call in this window."
              note="Cost/1M is a blend, not a list price: cached tokens count, so heavy caching pushes it below a model's headline rate. Watch average tokens per call for context creep — the usual reason a bill rises without more traffic."
            />
            <PricingCoverageNote rows={usage.unpricedModels} />
            <Text variant="body-small" color="secondary">
              {converted ? (
                <>
                  Measured in USD per call from the gateway's model catalogue
                  and converted at this environment's configured rate, so these
                  are estimates. They are not a provider invoice, because the
                  catalogue is our own price list and a model it cannot price
                  adds nothing.
                </>
              ) : (
                <>
                  Measured, not estimated: the gateway prices each call from its
                  model catalogue. It is still not a provider invoice, because
                  the catalogue is our own price list and a model it cannot
                  price adds nothing.
                </>
              )}
            </Text>
          </>
        )}
      </Flex>
    </ContentColumn>
  );
}

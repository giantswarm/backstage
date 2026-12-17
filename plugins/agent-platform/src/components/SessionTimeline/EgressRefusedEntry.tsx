import { Flex, Text } from '@backstage/ui';
import { makeStyles } from '@material-ui/core';
import {
  formatLocalTime,
  SimpleAccordion,
} from '@giantswarm/backstage-plugin-ui-react';

import {
  egressOriginFor,
  EgressRefusedItem,
  isOriginScheme,
} from '../../lib/egressRefusals';
import { EGRESS_ALERT_COPY } from '../../lib/egressCopy';
import {
  unknownAgentRemedy,
  type EgressRemedyFor,
} from '../../lib/egressRemedy';
import { EgressRemedyText } from '../EgressRemedy';

const useStyles = makeStyles({
  // A host or origin is one long word: it wraps anywhere at phone width
  // rather than push the timeline sideways (inherited by the whole alert).
  entry: {
    minWidth: 0,
    overflowWrap: 'anywhere',
  },
  value: {
    fontFamily: 'var(--bui-font-monospace)',
    overflowWrap: 'anywhere',
  },
});

export type EgressSettingsLink = {
  /** The agent's name as the page shows it. */
  agentName?: string;
  /**
   * What the person can do about a refusal, by its scheme, for this agent;
   * absent offers raw TCP's remedy or the neutral one, which promises nothing.
   */
  remedyFor?: EgressRemedyFor;
};

function destinationOf(item: EgressRefusedItem): string {
  if (!item.host) {
    return EGRESS_ALERT_COPY.details.unnamedHost;
  }
  return item.port ? `${item.host}:${item.port}` : item.host;
}

function timeOf(at: string | undefined): string | undefined {
  if (!at) {
    return undefined;
  }
  return formatLocalTime(at);
}

/**
 * Connections of this turn the agent's egress policy refused, to one
 * destination: which host, when, how often, and what the person can do about
 * it for this agent. A warning, not an error: the turn went on, and what the
 * agent made of the refusal is in its answer under it. The port, scheme and
 * origin are technical details, folded.
 */
export function EgressRefusedEntry({
  item,
  egressSettings,
}: {
  item: EgressRefusedItem;
  egressSettings?: EgressSettingsLink;
}) {
  const classes = useStyles();
  // The agent's name as it is, or the stand-in, capitalized to open a sentence.
  const name = egressSettings?.agentName;
  const names = {
    agent: name ?? EGRESS_ALERT_COPY.agentStandIn,
    subject: name ?? EGRESS_ALERT_COPY.subjectStandIn,
  };
  const origin = egressOriginFor(item);
  const reason = isOriginScheme(item.scheme)
    ? EGRESS_ALERT_COPY.reason(names.subject)
    : EGRESS_ALERT_COPY.tcpReason;
  const facts = [
    reason,
    timeOf(item.at),
    EGRESS_ALERT_COPY.attempts(item.count),
  ]
    .filter(Boolean)
    .join(' · ');
  const remedyFor = egressSettings?.remedyFor ?? unknownAgentRemedy;
  const remedy = (
    <EgressRemedyText
      destination={item}
      names={names}
      remedy={remedyFor(item.scheme)}
    />
  );

  return (
    <div
      className={classes.entry}
      data-testid="timeline-egress-refused"
      data-host={item.host}
      data-port={item.port}
    >
      <SimpleAccordion
        headingLevel={3}
        title={
          <Flex gap="2" align="center">
            <span>{EGRESS_ALERT_COPY.title(item.host)}</span>{' '}
            <Text as="span" variant="body-small" color="secondary">
              {' · '}
              {EGRESS_ALERT_COPY.attempts(item.count)}
            </Text>
          </Flex>
        }
      >
        <Flex direction="column" gap="1">
          <Text variant="body-small">{facts}</Text>
          <Text variant="body-small">{EGRESS_ALERT_COPY.impact}</Text>
          {remedy}
          <SimpleAccordion
            title={EGRESS_ALERT_COPY.details.title}
            headingLevel={4}
          >
            <Flex direction="column" gap="1">
              <Text variant="body-small">
                {EGRESS_ALERT_COPY.details.destination}{' '}
                <span className={classes.value}>{destinationOf(item)}</span>
                {` (${item.scheme})`}
              </Text>
              {origin && (
                <Text variant="body-small">
                  {EGRESS_ALERT_COPY.details.origin}{' '}
                  <span className={classes.value}>{origin}</span>
                </Text>
              )}
            </Flex>
          </SimpleAccordion>
        </Flex>
      </SimpleAccordion>
    </div>
  );
}

import {
  countNoun,
  joinNames,
  NAMED_IN_SENTENCE,
} from '@giantswarm/backstage-plugin-ui-react';

import { codingEgressRefusal } from './agentManager';

/** `a`, `a and b`, `a, b and c`; past a sentence's worth, `joinNames`'s count. */
export function listInSentence(names: readonly string[]): string {
  if (names.length < 2 || names.length > NAMED_IN_SENTENCE) {
    return joinNames(names);
  }
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * Every word of an egress refusal as the portal says it: the Session's alert
 * (`EgressRefusedEntry`), the refusal of a dry run (`ValidationRefusal`, on
 * the agent wizard's review step and in Change Harness) and the agent form's
 * egress on a coding Harness (`PlatformEgressNote`). Kept in
 * one place so other surfaces that report the same refusal, such as
 * klaus-gateway's Slack notice, can say it the same way
 * (giantswarm/giantswarm#38814).
 *
 * Placeholders: `agent` is the agent's name as the page shows it (or "this
 * agent"), `subject` the same opening a sentence (or "This agent"); `host` the
 * refused host (or "this address" where the gateway folded it); `origin` the
 * origin an agent's Extra egress origins would need, `https://host[:port]`;
 * `runtime` the Harness as a person names it ("Claude Code").
 */
export const EGRESS_ALERT_COPY = {
  /** Stand-ins where the page has no name or host. */
  agentStandIn: 'this agent',
  subjectStandIn: 'This agent',
  addressStandIn: 'this address',

  title: (host: string | undefined) =>
    host
      ? `Outgoing connection to ${host} blocked`
      : 'Outgoing connection blocked',
  /** The first line: reason · time · count. */
  reason: (subject: string) =>
    `${subject} is not allowed to reach this address`,
  tcpReason: 'Raw TCP connections are not available to agents',
  attempts: (count: number) => countNoun(count, 'attempt'),
  impact:
    'A blocked connection does not necessarily stop the task. Check the agent’s reply before changing network access.',

  remedy: {
    /**
     * A raw TCP (or other non-HTTP) destination, on every runtime and whoever
     * the person is: no egress setting can allow it (klaus-gateway's Slack
     * notice says the same, giantswarm/klaus-gateway#564). Where the gateway
     * folded the host, no HTTPS of it can be suggested.
     */
    tcp: (agent: string, host: string | undefined) =>
      host
        ? `No egress setting can allow it. If ${host} offers HTTPS, have ${agent} use that instead.`
        : 'No egress setting can allow it.',
    /** Coding Harness, Sessions mount toolchains; an http(s) destination. */
    toolchains: (subject: string, runtime: string, host: string) =>
      `${subject} can only reach the addresses the platform allows for ${runtime}. Start a session with a toolchain that includes ${host}, or ask your platform team to allow it.`,
    /**
     * Coding Harness without toolchains, or with them for a destination no
     * toolchain declares (a folded host).
     */
    platform: (subject: string, runtime: string, host: string) =>
      `${subject} can only reach the addresses the platform allows for ${runtime}. Ask your platform team to allow ${host}.`,
    /** Defined in Git where the portal cannot change it. */
    git: (subject: string) =>
      `${subject} is defined in Git. Its egress is changed there.`,
    /** The portal can change it, but not as this person. */
    askEditor: (agent: string, host: string) =>
      `An editor of ${agent} can allow ${host}.`,
    /** The person can change it: the origin is known. */
    edit: (agent: string, origin: string) =>
      `You can allow it: add ${origin} to ${agent}’s Extra egress origins.`,
    /** The person can change it, for a folded host. */
    editUnnamed: (agent: string) =>
      `You can allow it in ${agent}’s egress settings.`,
    /** The agent could not be read: nothing is promised. */
    neutral: (agent: string, host: string) =>
      `If ${agent} needs ${host}, ask your platform team.`,
  },

  links: {
    toolchains: 'Toolchains',
    newSession: 'Start a session',
    agentPage: (subject: string) => `${subject}’s page`,
    edit: (agent: string) => `Edit ${agent}`,
  },

  details: {
    title: 'Technical details',
    /** `registry.npmjs.org:443 (https)` */
    destination: 'Destination',
    /** The destination where the gateway folded the host. */
    unnamedHost: 'an unnamed host',
    origin: 'Origin',
  },
} as const;

/**
 * A dry run's refusal (`validate_agent`'s violations), on the agent wizard's
 * review step and in Change Harness: what to do first, agent-manager's words
 * folded under Technical details.
 */
export const VALIDATION_REFUSAL_COPY = {
  createTitle: 'This agent cannot be created',
  editTitle: 'This change cannot be saved',
  /** Change Harness, `runtime` the Harness the agent would move to. */
  changeHarnessTitle: (runtime: string) =>
    `This agent cannot be moved to ${runtime}`,
  /** Change Harness: the link to the edit page, then the rest of its sentence. */
  changeHarnessEditLink: 'Edit the agent',
  changeHarnessEditRest: ' to fix this, then change its Harness.',
  /** "Claude Code agents"; the Harness by name where its title is not known. */
  agentsOn: (runtime: string | undefined, harness: string) =>
    runtime ? `${runtime} agents` : `Agents on the Harness ${harness}`,
  /** An extra egress origin refused on a coding Harness (`codingEgressRefusal`). */
  codingEgress: (agents: string, origins: readonly string[]) =>
    `${agents} can only reach addresses the platform allows. Remove ${listInSentence(
      origins,
    )}, or ask your platform team to allow ${origins.length === 1 ? 'it' : 'them'}.`,
  /** Any refusal the portal does not recognise; `more` beside a recognised one. */
  generic: (more: boolean) =>
    `${
      more
        ? 'The platform’s checks refused more of it.'
        : 'The platform’s checks refused this configuration.'
    } Change what the technical details name, or ask your platform team for help.`,
  detailsTitle: 'Technical details',
} as const;

/**
 * The plain lines a refusal leads with: one per Harness whose egress refused
 * origins, in words, then one generic line for every violation not
 * recognised. `harness` is the Harness the dry run checked against, so its
 * title names it; another is named by its name.
 */
export function validationRefusalLeads(
  errors: readonly string[],
  harness?: { name: string; title?: string },
): string[] {
  const egressByHarness = new Map<string, string[]>();
  let unrecognised = 0;
  for (const error of errors) {
    const refusal = codingEgressRefusal(error);
    if (refusal) {
      egressByHarness.set(refusal.harness, [
        ...(egressByHarness.get(refusal.harness) ?? []),
        refusal.origin,
      ]);
    } else {
      unrecognised += 1;
    }
  }
  const leads = [...egressByHarness].map(([name, origins]) =>
    VALIDATION_REFUSAL_COPY.codingEgress(
      VALIDATION_REFUSAL_COPY.agentsOn(
        harness?.name === name ? harness.title : undefined,
        name,
      ),
      origins,
    ),
  );
  if (unrecognised > 0) {
    leads.push(VALIDATION_REFUSAL_COPY.generic(leads.length > 0));
  }
  return leads;
}

/**
 * The agent form's egress on a coding Harness, in place of Extra egress
 * origins, and the notice of what a move to one removed.
 */
export const PLATFORM_EGRESS_COPY = {
  label: 'Network access',
  /** The platform's list is known (`platformEgressOf`). */
  listed: (runtime: string, origins: readonly string[]) =>
    `Set by the platform for ${runtime}: ${origins.join(', ')}. Extra origins cannot be added.`,
  unlisted: (runtime: string) =>
    `The platform sets what ${runtime} agents may reach. Extra origins cannot be added.`,
  droppedTitle: 'Extra egress removed',
  dropped: (
    runtime: string,
    origins: readonly string[],
    policies: readonly string[],
  ) => {
    const parts = [
      origins.length > 0 &&
        `the extra ${origins.length === 1 ? 'origin' : 'origins'} ${listInSentence(origins)}`,
      policies.length > 0 &&
        `the ${policies.length === 1 ? 'EgressPolicy' : 'EgressPolicies'} ${listInSentence(policies)}`,
    ].filter(Boolean);
    return `${runtime} agents reach only the addresses the platform allows, so ${parts.join(
      ', and ',
    )} ${origins.length + policies.length === 1 ? 'was' : 'were'} removed.`;
  },
} as const;

/**
 * Customize › Network policies › Blocked outgoing connections and one blocked
 * destination's page, and the notice on the Network policies tab that leads
 * there. A refusal's remedy for an agent is `EGRESS_ALERT_COPY.remedy`'s.
 */
export const BLOCKED_CONNECTIONS_COPY = {
  title: 'Blocked outgoing connections',
  description:
    'Destinations the egress gateway refused to agents’ sessions. Open one to see what allows it for each agent; a blocked connection does not necessarily stop a task.',
  windowLabel: 'Time range',
  /** A destination the gateway did not name (`host="other"`). */
  unnamedHost: 'Unnamed host',
  /** `https`, its port where it gives one. */
  unnamedHostDetail: (scheme: string, port: number | undefined) =>
    port ? `${scheme}, port ${port}` : scheme,
  unnamedHostReason:
    'The gateway names a limited number of destinations and counts the rest together, so this host is not known.',
  allowance: {
    origin: 'Yes',
    'not-http': 'No, not HTTP',
    unnamed: 'Host not named',
  },
  allowanceHint: {
    origin:
      'An egress origin can allow it. Who can add one depends on the agent.',
    'not-http':
      'No egress setting can allow a connection that is not HTTP or HTTPS.',
    unnamed: 'An egress origin can allow it once its host is known.',
  },
  columns: {
    destination: 'Destination',
    attempts: 'Attempts',
    agents: 'Agents',
    sessions: 'Sessions',
    lastSeen: 'Last seen',
    allowance: 'Can be allowed',
    environment: 'Environment',
    remedy: 'What you can do',
    agent: 'Agent',
    session: 'Session',
  },
  /** The Agents cell where no Session of the person met it. */
  noAgentKnown: 'Not known',
  agentsMore: (names: readonly string[]) =>
    names.length > 2
      ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`
      : names.join(', '),
  emptyTitle: 'No blocked connections',
  emptyDescription: (window: string) =>
    `The egress gateway refused no outgoing connection of an agent here in the ${window}.`,
  loading: 'Reading the blocked connections…',
  readFailure: (installations: string) =>
    `Could not read the blocked connections on ${installations}`,
  withoutMetrics: (installations: string) =>
    `${installations} has no metrics, so its blocked connections cannot be read.`,
  noInstallation: 'No environment in scope runs agents with metrics.',
  notReachable: 'Its agents are not reachable from this portal.',
  environmentsUnread: 'Could not read which environments run agents',
  environmentsUnreadDetail:
    'Blocked connections are listed only where it is known that agents run.',
  /** The notice where some installations could not be checked. */
  noticeUnchecked: (installations: string) =>
    `Could not check ${installations} for blocked connections.`,
  noticeUncheckedEnvironments:
    'Could not check every environment for blocked connections.',
  noticeOn: (destinations: number, installations: string) =>
    `Agents were refused ${countNoun(destinations, 'destination')} on ${installations} in the last 30 days.`,
  /** The Network policies tab's notice. */
  notice: (destinations: number) =>
    `Agents were refused ${countNoun(destinations, 'destination')} in the last 30 days.`,
  noticeLink: 'Blocked outgoing connections',

  destination: {
    notFoundTitle: 'Nothing blocked here',
    unknownInstallation: (installation: string) =>
      `${installation} runs no agents the portal can reach, so its blocked connections cannot be read.`,
    notFound: (window: string) =>
      `The egress gateway refused no connection to this destination in the ${window}.`,
    back: 'Blocked outgoing connections',
    meta: (attempts: number) => countNoun(attempts, 'attempt'),
    agentsTitle: 'Agents',
    agentsDescription:
      'The agents of the sessions that were refused it, and what allows it for each.',
    noAgents:
      'None of the sessions refused it can be named here, so no agent is named.',
    sessionsTitle: 'Sessions',
    noSessions: 'None of the sessions refused it can be named here.',
    /** Beside someone else's Session, named by its id. */
    notYours: 'Not yours',
    /**
     * The sessions that are not named; "other" only below named ones.
     */
    otherSessions: (
      count: number,
      attempts: number,
      namespaces: string,
      belowNamed: boolean,
    ) =>
      `${countNoun(count, belowNamed ? 'other session' : 'session')} in ${namespaces} ${
        count === 1 ? 'was' : 'were'
      } refused it ${countNoun(attempts, 'time')}. ${
        count === 1 ? 'It isn’t' : 'They aren’t'
      } yours, so ${count === 1 ? 'it isn’t' : 'they aren’t'} named.`,
    /**
     * The sessions that are not named, where it is not known whose they
     * are; "other" only below named ones.
     */
    unnamedSessions: (
      count: number,
      attempts: number,
      namespaces: string,
      belowNamed: boolean,
    ) =>
      `${countNoun(count, belowNamed ? 'other session' : 'session')} in ${namespaces} ${
        count === 1 ? 'was' : 'were'
      } refused it ${countNoun(attempts, 'time')} and ${
        count === 1 ? 'isn’t' : 'aren’t'
      } named.`,
    unnamedActors: (attempts: number) =>
      `${countNoun(attempts, 'attempt')} came from sessions the gateway did not name.`,
    sessionsUnread:
      'Your sessions could not be read, so no session is marked as yours.',
    readingSessions: 'Reading your sessions…',
  },
} as const;

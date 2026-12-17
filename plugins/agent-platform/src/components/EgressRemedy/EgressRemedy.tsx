import type { ReactElement } from 'react';
import { Link, Text } from '@backstage/ui';

import { egressOriginFor } from '../../lib/egressRefusals';
import { EGRESS_ALERT_COPY } from '../../lib/egressCopy';
import type { EgressRemedy } from '../../lib/egressRemedy';

/** A sentence, then its links in one line after it. */
function Remedy({
  text,
  links = [],
}: {
  text: string;
  links?: { href?: string; label: string }[];
}) {
  const shown = links.filter((link): link is { href: string; label: string } =>
    Boolean(link.href),
  );
  return (
    <Text variant="body-small">
      {text}
      {shown.map((link, index) => (
        <span key={link.href}>
          {index === 0 ? ' ' : ' · '}
          <Link href={link.href}>{link.label}</Link>
        </span>
      ))}
    </Text>
  );
}

/**
 * The remedy that applies to the destination and the agent
 * (`egressRemedyKind`), in plain words (`EGRESS_ALERT_COPY`). Nothing while
 * the agent is being read: no remedy rather than a wrong one.
 */
export function EgressRemedyText({
  destination: item,
  names: { agent, subject },
  remedy,
}: {
  /** The refused destination; no host where the gateway folded it. */
  destination: { scheme: string; host?: string; port?: number };
  /** The agent's name, and the same opening a sentence. */
  names: { agent: string; subject: string };
  remedy: EgressRemedy;
}): ReactElement | null {
  const { remedy: says, links } = EGRESS_ALERT_COPY;
  const origin = egressOriginFor(item);
  const host = item.host ?? EGRESS_ALERT_COPY.addressStandIn;
  switch (remedy.kind) {
    case 'pending':
      return null;
    case 'tcp':
      // A folded host cannot be named, so neither can its HTTPS.
      return <Remedy text={says.tcp(agent, item.host)} />;
    case 'toolchains':
      // A toolchain declares http(s) origins: a folded destination is the
      // platform team's alone.
      return origin ? (
        <Remedy
          text={says.toolchains(subject, remedy.runtime, host)}
          links={[
            { href: remedy.toolchainsHref, label: links.toolchains },
            { href: remedy.newSessionHref, label: links.newSession },
          ]}
        />
      ) : (
        <Remedy text={says.platform(subject, remedy.runtime, host)} />
      );
    case 'platform':
      return <Remedy text={says.platform(subject, remedy.runtime, host)} />;
    case 'git':
      return <Remedy text={says.git(subject)} />;
    case 'ask-editor':
      return (
        <Remedy
          text={says.askEditor(agent, host)}
          links={[{ href: remedy.agentHref, label: links.agentPage(subject) }]}
        />
      );
    case 'edit':
      return (
        <Remedy
          text={origin ? says.edit(agent, origin) : says.editUnnamed(agent)}
          links={[{ href: remedy.editHref, label: links.edit(agent) }]}
        />
      );
    default:
      return <Remedy text={says.neutral(agent, host)} />;
  }
}

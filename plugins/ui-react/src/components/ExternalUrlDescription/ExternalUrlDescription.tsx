import { Alert, Flex, Text } from '@backstage/ui';
import { makeStyles } from '@material-ui/core/styles';
import {
  describeExternalUrl,
  externalUrlWarningText,
} from '../../apis/externalUrlConsent/describeExternalUrl';

const useStyles = makeStyles({
  address: {
    fontFamily: 'monospace',
    fontSize: '0.875rem',
    overflowWrap: 'anywhere',
    padding: 'var(--bui-space-2)',
    borderRadius: 'var(--bui-radius-2)',
    backgroundColor: 'var(--bui-bg-neutral-1)',
    color: 'var(--bui-fg-primary)',
  },
  domain: {
    fontWeight: 700,
    color: 'inherit',
    backgroundColor: 'var(--bui-warning-bg-subdued)',
  },
});

export type ExternalUrlDescriptionProps = {
  /** The address a server asks the person to open. */
  url: string;
};

/**
 * An address a server provided, for the person to examine before they open it
 * (MCP elicitation, safe URL handling): its full host, the full address as
 * text with its registrable domain highlighted, and warnings for a punycode
 * domain, plain http and user info. Never a link. Renders nothing for an
 * address that is no web page, which must not be opened at all.
 */
export function ExternalUrlDescription({ url }: ExternalUrlDescriptionProps) {
  const classes = useStyles();
  const described = describeExternalUrl(url);
  if (!described) {
    return null;
  }
  return (
    <Flex direction="column" gap="3">
      {/* The full host, as the browser's address bar will show it: the
          registrable domain alone hides the name that tells services apart on
          a shared or wildcard-DNS domain (muster.127.0.0.1.nip.io is not
          nip.io). The address below keeps the registrable domain highlighted,
          against look-alikes such as login.github.com.evil.example. */}
      <Text variant="body-medium">
        Host:{' '}
        <Text
          as="span"
          variant="body-medium"
          weight="bold"
          data-testid="external-url-host"
        >
          {described.hostname}
        </Text>
      </Text>
      <div className={classes.address} data-testid="external-url">
        {described.before}
        <mark className={classes.domain}>{described.domain}</mark>
        {described.after}
      </div>
      {described.warnings.map(warning => (
        <Alert
          key={warning}
          status="warning"
          description={externalUrlWarningText(warning, described.domain)}
        />
      ))}
    </Flex>
  );
}

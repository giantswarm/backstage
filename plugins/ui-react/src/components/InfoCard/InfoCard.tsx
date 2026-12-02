import { ReactNode } from 'react';
import {
  Card,
  CardHeader,
  CardBody,
  CardFooter,
  Text,
  Flex,
} from '@backstage/ui';
import { makeStyles } from '@material-ui/core/styles';
import classNames from 'classnames';

const useStyles = makeStyles({
  // A card in a grid or flex row keeps to its track: without `min-width: 0`
  // an unbroken title or link widens it past its column.
  root: {
    height: '100%',
    minWidth: 0,
  },
  // The title shares its row with the header actions; it wraps, even inside
  // an unbroken path or link, instead of pushing the actions out.
  title: {
    minWidth: 0,
    overflowWrap: 'anywhere',
  },
  headerActions: {
    flexShrink: 0,
  },
  footer: {
    display: 'flex',
    justifyContent: 'flex-end',
  },
  footerStart: {
    justifyContent: 'flex-start',
  },
  // Header, body and footer as three bands: a rule from edge to edge under
  // the header and over the footer, and the body padded on both, which bui
  // drops next to a header or footer.
  dividedHeader: {
    borderBottom: '1px solid var(--bui-border-1)',
  },
  dividedBody: {
    paddingBlock: 'var(--bui-space-3)',
  },
  dividedFooter: {
    borderTop: '1px solid var(--bui-border-1)',
  },
});

export interface InfoCardProps {
  title?: ReactNode;
  /** The title's heading level, by where the card sits in the page outline. */
  titleAs?: 'h2' | 'h3' | 'h4';
  headerActions?: ReactNode;
  footerActions?: ReactNode;
  /** Where the footer's actions sit. Defaults to `end`. */
  footerAlign?: 'start' | 'end';
  /**
   * A rule from edge to edge under the header and over the footer, so the
   * title reads as the heading of the whole card and the footer's actions
   * as its conclusion rather than one more item of the body: a card that
   * asks for a decision. Defaults to false.
   */
  dividers?: boolean;
  /** The card's root, e.g. for a test or a landmark name. */
  'data-testid'?: string;
  children?: ReactNode;
  className?: string;
}

export function InfoCard(props: InfoCardProps) {
  const {
    title,
    titleAs = 'h3',
    headerActions,
    footerActions,
    footerAlign = 'end',
    dividers = false,
    children,
    className,
  } = props;
  const classes = useStyles();

  return (
    <Card
      className={classNames(classes.root, className)}
      data-testid={props['data-testid']}
    >
      {title && (
        <CardHeader className={dividers ? classes.dividedHeader : undefined}>
          <Flex justify="between" align="center">
            <Text
              as={titleAs}
              variant="title-x-small"
              weight="bold"
              className={classes.title}
            >
              {title}
            </Text>
            {headerActions && (
              <Flex align="center" gap="1" className={classes.headerActions}>
                {headerActions}
              </Flex>
            )}
          </Flex>
        </CardHeader>
      )}
      <CardBody className={dividers ? classes.dividedBody : undefined}>
        {children}
      </CardBody>
      {footerActions && (
        <CardFooter
          className={classNames(classes.footer, {
            [classes.footerStart]: footerAlign === 'start',
            [classes.dividedFooter]: dividers,
          })}
        >
          {footerActions}
        </CardFooter>
      )}
    </Card>
  );
}

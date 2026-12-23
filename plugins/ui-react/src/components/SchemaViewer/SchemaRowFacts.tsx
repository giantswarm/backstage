import { Fragment, memo, type ReactNode, useState } from 'react';
import { Button, Text } from '@backstage/ui';
import { makeStyles } from '@material-ui/core';
import type { SchemaRow, SchemaTree, TextPart } from './schemaTree';

/** The allowed values listed before asking for a click. */
const ALLOWED_SHOWN = 10;

/**
 * Where a description is cut: about three lines beside the name. By its text,
 * not by measuring it: a level has up to a hundred of them.
 */
const DESCRIPTION_CHARACTERS = 260;
const DESCRIPTION_LINES = 3;

const useStyles = makeStyles({
  facts: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: 'var(--bui-space-0_5)',
    overflowWrap: 'anywhere',
    '& code': {
      fontFamily: 'var(--bui-font-monospace)',
      unicodeBidi: 'isolate',
    },
  },
  line: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 'var(--bui-space-4)',
    maxWidth: '100%',
    lineHeight: '20px',
  },
  description: {
    whiteSpace: 'pre-line',
    unicodeBidi: 'isolate',
  },
});

/** What a row's schema says of it, all of it as text. */
export const SchemaRowFacts = memo(function SchemaRowFacts({
  row,
  tree,
}: {
  row: SchemaRow;
  tree: SchemaTree;
}) {
  const classes = useStyles();
  const facts = tree.factsOf(row);
  const [isDefaultLong, setDefaultLong] = useState(false);
  const subject = row.label
    .map(part => (typeof part === 'string' ? part : part.code))
    .join('');
  return (
    <div className={classes.facts}>
      <div className={classes.line}>
        <Text variant="body-medium" color="secondary">
          {facts.type}
          {facts.isRequired && (
            <>
              {' · '}
              <Text variant="body-medium" weight="bold">
                required
              </Text>
            </>
          )}
          {facts.isDeprecated && ' · deprecated'}
        </Text>
        {facts.default && (
          <Text variant="body-medium" color="secondary">
            {facts.default.isFromSchema ? 'schema default ' : 'default '}
            <code>
              {isDefaultLong ? facts.default.long : facts.default.text}
            </code>
          </Text>
        )}
        {facts.file && (
          <Text variant="body-medium" color="secondary">
            from <code>{facts.file}</code>
          </Text>
        )}
      </div>
      {facts.default?.long && (
        <More
          isOpen={isDefaultLong}
          onToggle={() => setDefaultLong(!isDefaultLong)}
          more="Show more"
          subject={`${subject}, default`}
        />
      )}
      {facts.allowed.length > 0 && (
        <AllowedValues values={facts.allowed} subject={subject} />
      )}
      {facts.constraints.length > 0 && (
        <Text variant="body-small" color="secondary">
          {facts.constraints.map((parts, index) => (
            <Fragment key={index}>
              {index > 0 && ' · '}
              <Parts parts={parts} />
            </Fragment>
          ))}
        </Text>
      )}
      {facts.description && (
        <Description text={facts.description} subject={subject} />
      )}
      {facts.sameAs !== undefined && (
        <Text variant="body-small" color="secondary">
          Same as{' '}
          {facts.sameAs ? <code>{facts.sameAs}</code> : 'the whole schema'}
        </Text>
      )}
      {facts.missing.map(ref => (
        <Text key={ref} variant="body-small" color="secondary">
          Refers to <code>{ref}</code>, which is not part of the schema&apos;s
          files
        </Text>
      ))}
    </div>
  );
});

function Parts({ parts }: { parts: TextPart[] }): ReactNode {
  return parts.map((part, index) =>
    typeof part === 'string' ? part : <code key={index}>{part.code}</code>,
  ) as unknown as ReactNode;
}

function AllowedValues({
  values,
  subject,
}: {
  values: string[];
  subject: string;
}) {
  const [isWhole, setWhole] = useState(false);
  // One left out costs as much room as the button.
  const isCut = !isWhole && values.length > ALLOWED_SHOWN + 1;
  const shown = isCut ? values.slice(0, ALLOWED_SHOWN) : values;
  return (
    <>
      <Text variant="body-small" color="secondary">
        {values.length > 1 ? 'One of: ' : 'Always '}
        {shown.map((value, index) => (
          <Fragment key={index}>
            {index > 0 && ', '}
            <code>{value}</code>
          </Fragment>
        ))}
      </Text>
      {values.length > ALLOWED_SHOWN + 1 && (
        <More
          isOpen={isWhole}
          onToggle={() => setWhole(!isWhole)}
          more={`and ${values.length - ALLOWED_SHOWN} more`}
          subject={subject}
        />
      )}
    </>
  );
}

function Description({ text, subject }: { text: string; subject: string }) {
  const [isWhole, setWhole] = useState(false);
  const start = startOf(text);
  return (
    <>
      <Text variant="body-small" className={useStyles().description}>
        {isWhole || start === text ? text : `${start}…`}
      </Text>
      {start !== text && (
        <More
          isOpen={isWhole}
          onToggle={() => setWhole(!isWhole)}
          more="Show more"
          subject={subject}
        />
      )}
    </>
  );
}

function startOf(text: string): string {
  const lines = text.split('\n', DESCRIPTION_LINES).join('\n');
  // A few words more are shown rather than hidden behind a button.
  if (lines.length <= DESCRIPTION_CHARACTERS * 1.2) {
    return lines.length < text.trimEnd().length ? lines.trimEnd() : text;
  }
  const cut = lines.slice(0, DESCRIPTION_CHARACTERS);
  const space = cut.search(/\s\S*$/);
  return space > DESCRIPTION_CHARACTERS / 2 ? cut.slice(0, space) : cut;
}

function More({
  isOpen,
  onToggle,
  more,
  subject,
}: {
  isOpen: boolean;
  onToggle: () => void;
  more: string;
  subject: string;
}) {
  const label = isOpen ? 'Show less' : more;
  return (
    <Button
      size="small"
      variant="tertiary"
      aria-expanded={isOpen}
      aria-label={`${label}: ${subject}`}
      onPress={onToggle}
    >
      {label}
    </Button>
  );
}

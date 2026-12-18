import { Alert } from '@backstage/ui';
import { CopyButton } from '../CopyButton';

export type ReadErrorAlertProps = {
  /** What could not be read, and from where: "Could not read the metrics of meadow". */
  title: string;
  /** Why, as the read reported it; what Copy error copies. */
  message: string;
};

/**
 * A part of a page that could not be read while the rest was: a warning
 * with what and where in its title, the reason under it, and a button that
 * copies the reason, to paste into a ticket or a chat. The values it
 * leaves out show a dash beside it, with no tooltip of their own.
 */
export function ReadErrorAlert({ title, message }: ReadErrorAlertProps) {
  return (
    <Alert
      role="alert"
      status="warning"
      icon
      title={title}
      description={<span style={{ overflowWrap: 'anywhere' }}>{message}</span>}
      customActions={
        <CopyButton text={message} label="Copy error" size="small" />
      }
    />
  );
}

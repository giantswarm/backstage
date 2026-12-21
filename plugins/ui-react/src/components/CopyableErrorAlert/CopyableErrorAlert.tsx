import { Alert } from '@backstage/ui';
import { CopyButton } from '../CopyButton';

export type CopyableErrorAlertProps = {
  /**
   * What failed, and where: "Could not read the metrics of meadow". Left
   * out where the label beside the alert already says it.
   */
  title?: string;
  /**
   * The error as it was reported, what Copy error copies. Line breaks are
   * kept, for several errors in one alert.
   */
  message: string;
  /**
   * `warning` (the default) for a part of the page that could not be read;
   * `danger` for a failure the thing itself reports.
   */
  status?: 'warning' | 'danger';
};

/**
 * Error text a person would paste into a ticket or a chat: an alert with
 * what failed and where in its title, the error under it, and a button that
 * copies the error. For a part of a page that could not be read while the
 * rest was (its values show a dash beside it, with no tooltip of their own),
 * and for a failure a resource reports, such as a condition's message.
 */
export function CopyableErrorAlert({
  title,
  message,
  status = 'warning',
}: CopyableErrorAlertProps) {
  return (
    <Alert
      role="alert"
      status={status}
      icon
      title={title}
      description={
        <span style={{ overflowWrap: 'anywhere', whiteSpace: 'pre-line' }}>
          {message}
        </span>
      }
      customActions={
        <CopyButton text={message} label="Copy error" size="small" />
      }
    />
  );
}

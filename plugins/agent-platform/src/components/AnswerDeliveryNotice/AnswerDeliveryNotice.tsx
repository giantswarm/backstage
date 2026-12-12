import { Alert, Button, Text } from '@backstage/ui';
import { SEND_RETRYING_STATUS } from '../../lib/sendRetry';

export type AnswerDeliveryNoticeProps = {
  /** Why the last answer failed, shown as "Answer not sent". */
  error?: string;
  /**
   * kagent did not take the answer yet and it is being sent again: said in
   * place of an error, in a polite live region.
   */
  isRetrying?: boolean;
  /**
   * Sends the failed answer again, as it was given: offered on the error
   * when the answer simply may go again (kagent never took it).
   */
  onResend?: () => void;
  /** Withholds Send again while an answer is on its way. */
  isAnswering?: boolean;
};

/**
 * What became of an answer on the question card: being sent again while the
 * session's runtime is resumed, or not sent, with Send again when it may
 * simply go again. Nothing when neither.
 */
export function AnswerDeliveryNotice({
  error,
  isRetrying = false,
  onResend,
  isAnswering = false,
}: AnswerDeliveryNoticeProps) {
  if (isRetrying) {
    return (
      <Text as="p" variant="body-small" color="secondary" role="status">
        {SEND_RETRYING_STATUS}
      </Text>
    );
  }
  if (!error) {
    return null;
  }
  return (
    <Alert
      status="danger"
      title="Answer not sent"
      description={error}
      customActions={
        onResend ? (
          <Button
            size="small"
            variant="secondary"
            isDisabled={isAnswering}
            onPress={onResend}
          >
            Send again
          </Button>
        ) : undefined
      }
    />
  );
}

import { mockServices } from '@backstage/backend-test-utils';
import { serializeError } from '@backstage/errors';
import { Code, ConnectError } from '@connectrpc/connect';
import {
  httpStatusOf,
  isSendNotAcceptedError,
  kagentFailureOf,
  mapConnectError,
  isTurnActive,
  TurnActiveError,
  isUnsupportedOperation,
  readSendNotAccepted,
  rpcName,
  sendNotAcceptedError,
} from './errors';
import {
  errorInfoDetail,
  SEND_NOT_ACCEPTED_MESSAGE,
  sendNotAccepted,
  turnActive,
  withDetails,
} from './testing/errorInfo';
import { SessionService } from './gen/kagent/api/v1/sessions_pb';

const logger = mockServices.logger.mock();
const context = {
  call: 'SessionService/ListSessions',
  missingResource: 'gone',
  endpoint: 'ListSessions',
};

function map(error: ConnectError): Error {
  return mapConnectError(error, context, 'gazelle', logger);
}

describe('mapConnectError', () => {
  describe('a denied request carries the reason the edge or kagent gave', () => {
    it.each([
      [
        'authentication failure: token uses the unknown key "bogus"',
        `Not authenticated against the kagent API for installation 'gazelle': authentication failure: token uses the unknown key "bogus"`,
      ],
      [
        'authentication failure: no bearer token found',
        `Not authenticated against the kagent API for installation 'gazelle': authentication failure: no bearer token found`,
      ],
    ])('401 %s', (reason, message) => {
      const error = map(new ConnectError(reason, Code.Unauthenticated));
      expect(error).toMatchObject({
        name: 'InstallationAuthenticationError',
        statusCode: 401,
        message,
      });
    });

    it('403', () => {
      const error = map(
        new ConnectError(
          'not allowed to list all creators',
          Code.PermissionDenied,
        ),
      );
      expect(error).toMatchObject({
        name: 'NotAllowedError',
        message: `Not authorized to use the kagent API for installation 'gazelle': not allowed to list all creators`,
      });
    });
  });

  describe('a denial without a reason keeps the plain message', () => {
    it.each(['', '   ', 'HTTP 401'])('401 %j', reason => {
      const error = map(new ConnectError(reason, Code.Unauthenticated));
      expect(error.message).toBe(
        `Not authenticated against the kagent API for installation 'gazelle'.`,
      );
    });

    it('403 HTTP 403', () => {
      const error = map(new ConnectError('HTTP 403', Code.PermissionDenied));
      expect(error.message).toBe(
        `Not authorized to use the kagent API for installation 'gazelle'.`,
      );
    });
  });

  it('bounds a long reason and logs it whole at debug', () => {
    const reason = 'x'.repeat(1000);
    const error = map(new ConnectError(reason, Code.Unauthenticated));
    expect(error.message).toBe(
      `Not authenticated against the kagent API for installation 'gazelle': ${'x'.repeat(300)}…`,
    );
    expect(logger.debug).toHaveBeenCalledWith(
      `kagent API denied a request for installation 'gazelle'`,
      { code: 'Unauthenticated', error: reason },
    );
  });
});

describe('the reason an upstream failure carries', () => {
  it.each([
    [Code.DeadlineExceeded, 'timeout'],
    [Code.Unavailable, 'unavailable'],
    [Code.Internal, 'server-error'],
  ])('%s is %s', (code, reason) => {
    expect(map(new ConnectError('boom', code))).toMatchObject({
      name: 'UpstreamError',
      reason,
    });
  });
});

describe('the failure an upstream error carries', () => {
  it('names the call, the code, the message and the request id', () => {
    const error = mapConnectError(
      new ConnectError('context deadline exceeded', Code.DeadlineExceeded),
      { ...context, requestId: 'req-7' },
      'gazelle',
      logger,
    );
    expect(error.name).toBe('UpstreamError');
    expect(kagentFailureOf(error)).toEqual({
      installation: 'gazelle',
      call: 'SessionService/ListSessions',
      code: 'DeadlineExceeded',
      error: 'context deadline exceeded',
      requestId: 'req-7',
    });
  });

  it.each([
    [Code.Unavailable, 'upstream connect error or disconnect/reset'],
    [Code.DeadlineExceeded, 'PING timed out'],
  ])("keeps the transport's message of %s", (code, message) => {
    const error = map(new ConnectError(message, code));
    expect(kagentFailureOf(error)?.error).toBe(message);
  });

  it.each([Code.Internal, Code.Unknown, Code.ResourceExhausted])(
    "leaves out kagent's own message of %s, which may name a user or a session",
    code => {
      const error = map(
        new ConnectError(
          'failed to get session 0f9c2e for user jane@example.com',
          code,
        ),
      );
      const failure = kagentFailureOf(error);
      expect(failure).toEqual({
        installation: 'gazelle',
        call: 'SessionService/ListSessions',
        code: Code[code],
      });
      // The person who asked still reads it in the browser.
      expect(error.message).toContain('jane@example.com');
    },
  );

  it('is left out of what the browser gets', () => {
    const error = map(new ConnectError('boom', Code.Internal));
    expect(kagentFailureOf(error)).toBeDefined();
    // What Backstage's error serializer sends: the code and the call stay out.
    const sent = JSON.stringify(serializeError(error));
    expect(sent).toContain('"reason":"server-error"');
    expect(sent).not.toContain('Internal');
    expect(sent).not.toContain('SessionService');
  });

  it('is not attached to a decision', () => {
    const error = map(new ConnectError('gone', Code.NotFound));
    expect(error.name).toBe('NotFoundError');
    expect(kagentFailureOf(error)).toBeUndefined();
  });
});

describe('rpcName', () => {
  it('reads Service/Method off the descriptor', () => {
    expect(rpcName(SessionService.method.listSessions)).toBe(
      'SessionService/ListSessions',
    );
  });
});

describe('a send kagent did not take', () => {
  const send = {
    ...context,
    call: 'A2AService/SendStreamingMessage',
  };

  it('reads the reason and the retry delay from the ErrorInfo detail', () => {
    expect(readSendNotAccepted(sendNotAccepted('250'))).toEqual({
      retryAfterMs: 250,
    });
  });

  it('decides by the reason, not the message, when an ErrorInfo arrived', () => {
    const otherReason = withDetails(
      new ConnectError(SEND_NOT_ACCEPTED_MESSAGE, Code.FailedPrecondition),
      errorInfoDetail({
        reason: 'UNSUPPORTED_OPERATION',
        metadata: { reason: 'SOMETHING_ELSE' },
      }),
    );
    expect(readSendNotAccepted(otherReason)).toBeUndefined();
  });

  it('falls back to kagent’s message when the details were dropped', () => {
    expect(
      readSendNotAccepted(
        new ConnectError(SEND_NOT_ACCEPTED_MESSAGE, Code.FailedPrecondition),
      ),
    ).toEqual({});
  });

  it('is not an active task', () => {
    expect(
      readSendNotAccepted(
        withDetails(
          new ConnectError(
            'session s1 already has an active task',
            Code.FailedPrecondition,
          ),
          errorInfoDetail({ reason: 'UNSUPPORTED_OPERATION' }),
        ),
      ),
    ).toBeUndefined();
  });

  it('is not an open turn', () => {
    expect(isTurnActive(sendNotAccepted())).toBe(false);
    expect(readSendNotAccepted(turnActive())).toBeUndefined();
  });

  it('passes the error to the call’s failedPrecondition', () => {
    const error = mapConnectError(
      sendNotAccepted(),
      {
        ...send,
        failedPrecondition: (reason, connectError) => {
          const notAccepted = readSendNotAccepted(connectError);
          return notAccepted
            ? sendNotAcceptedError(reason, notAccepted.retryAfterMs)
            : new Error('conflict');
        },
      },
      'gazelle',
      logger,
    );
    expect(error).toMatchObject({
      name: 'SendNotAcceptedError',
      retryAfterMs: 100,
    });
    expect(isSendNotAcceptedError(error)).toBe(true);
    expect(httpStatusOf(error)).toBe(503);
    // The serializer carries the delay to the browser.
    expect(serializeError(error)).toMatchObject({ retryAfterMs: 100 });
  });
});

describe('an A2A unsupported operation', () => {
  const refusal = (domain?: string) =>
    withDetails(
      new ConnectError(
        'this operation is not supported',
        Code.FailedPrecondition,
      ),
      errorInfoDetail({ reason: 'UNSUPPORTED_OPERATION', domain }),
    );

  it('is read from the ErrorInfo of the A2A domain', () => {
    expect(isUnsupportedOperation(refusal())).toBe(true);
    expect(isUnsupportedOperation(refusal('example.com'))).toBe(false);
  });
});

describe('an open turn', () => {
  it('is answered as a 409 under a name of its own', () => {
    const error = new TurnActiveError('still working');
    expect(error.name).toBe('TurnActiveError');
    expect(httpStatusOf(error)).toBe(409);
  });

  it('is read from the KAGENT_TURN_ACTIVE reason', () => {
    expect(isTurnActive(turnActive())).toBe(true);
  });

  it('is never read from the message', () => {
    expect(
      isTurnActive(
        new ConnectError(
          'session s1 already has an active task',
          Code.FailedPrecondition,
        ),
      ),
    ).toBe(false);
    expect(
      isTurnActive(
        withDetails(
          new ConnectError('resource conflict', Code.FailedPrecondition),
          errorInfoDetail({
            reason: 'UNSUPPORTED_OPERATION',
            metadata: { reason: 'SOMETHING_ELSE' },
          }),
        ),
      ),
    ).toBe(false);
  });
});

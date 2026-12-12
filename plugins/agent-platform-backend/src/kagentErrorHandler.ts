import { LoggerService } from '@backstage/backend-plugin-api';
import { errorResponseBody } from '@giantswarm/backstage-plugin-gs-node';
import express from 'express';
import {
  httpStatusOf,
  isSendNotAcceptedError,
  isUpstreamError,
  KagentFailure,
  kagentFailureOf,
  retryAfterMsOf,
  upstreamReasonOf,
} from './kagent/errors';

/**
 * What went wrong with a kagent call, in the words of the log line: fixed per
 * cause, since Sentry groups the warnings by their message. The Connect code
 * is one of a handful, so it may name the cause of a failure that is neither a
 * timeout nor an unavailable kagent.
 */
function describeCause(error: Error, failure: KagentFailure): string {
  switch (upstreamReasonOf(error)) {
    case 'timeout':
      return 'timed out';
    case 'unavailable':
      return 'was unavailable';
    default:
      return `failed with ${failure.code}`;
  }
}

/**
 * An Express error handler, mounted last on the agent-platform router: it
 * answers a kagent call's upstream failure with the 500 and the body
 * Backstage's `MiddlewareFactory.error()` would send (`errorResponseBody()`
 * from gs-node), and logs it once, at `warn`, as `kagent <call> <cause>`:
 * `kagent SessionService/ListSessions timed out`. A send kagent did not take
 * yet is answered too, as a 503 at `info` (`answerSendNotAccepted`). Anything
 * else passes on to the middleware.
 *
 * Answered rather than thrown because the middleware logs every 5xx at
 * `error`, and so reports it to Sentry, with the error's message, which names
 * the installation because the person reading it in the browser needs it.
 * Sentry grouped those by route and installation: one degraded kagent opened
 * an issue for every page that read it, on every installation it ran on. The
 * warning keeps the installation in its metadata instead, so there is one
 * issue per call and cause. A degraded kagent still reaches Sentry, once per
 * failed request: see `upstreamError` in `kagent/errors.ts`.
 */
export function kagentErrorHandler(
  logger: LoggerService,
): express.ErrorRequestHandler {
  return (error, req, res, next) => {
    if (isSendNotAcceptedError(error) && !res.headersSent) {
      answerSendNotAccepted(logger, error, req, res);
      return;
    }
    const failure = kagentFailureOf(error);
    if (!failure || !isUpstreamError(error) || res.headersSent) {
      next(error);
      return;
    }
    const statusCode = httpStatusOf(error);
    logger.warn(`kagent ${failure.call} ${describeCause(error, failure)}`, {
      ...failure,
      status: statusCode,
      reason: upstreamReasonOf(error),
    });
    res.status(statusCode).json(errorResponseBody(error, req, statusCode));
  };
}

/**
 * A send kagent did not take because the session's runtime cannot take it
 * yet: a 503 with `Retry-After` (whole seconds, at least one), and kagent's
 * own delay in the body as `retryAfterMs`. Logged at `info`: the page sends
 * again, and `MiddlewareFactory.error()` would report the 503 to Sentry.
 */
function answerSendNotAccepted(
  logger: LoggerService,
  error: Error,
  req: express.Request,
  res: express.Response,
) {
  const retryAfterMs = retryAfterMsOf(error);
  logger.info('kagent did not take a send; the client sends it again', {
    retryAfterMs,
  });
  res.setHeader(
    'Retry-After',
    String(Math.max(1, Math.ceil((retryAfterMs ?? 1000) / 1000))),
  );
  res.status(503).json(errorResponseBody(error, req, 503));
}

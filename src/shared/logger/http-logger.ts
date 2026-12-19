import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';

import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { Logger } from 'pino';
import { pinoHttp } from 'pino-http';

import {
  getRequestOutcome,
  httpMetrics,
  type HttpMetricsCollector,
} from '../metrics/http-metrics.js';
import { logger } from './logger.js';

export const REQUEST_ID_HEADER = 'X-Request-ID';

function getRouteTemplate(request: Request): string {
  const route: unknown = request.route;

  if (
    typeof route === 'object' &&
    route !== null &&
    'path' in route &&
    typeof route.path === 'string'
  ) {
    // Only use the registered Express template, never a concrete URL or query.
    return route.path;
  }

  return 'unresolved';
}

function getMetricsRoute(request: Request, route: string): string {
  if (route === 'unresolved') {
    return route;
  }

  // This router is mounted on a fixed prefix. Only the constant mount
  // and registered template become labels; no raw URL is ever recorded.
  const interviewMount = '/api/v1/interviews';
  const queryIndex = request.originalUrl.indexOf('?');
  const path = (
    queryIndex === -1 ? request.originalUrl : request.originalUrl.slice(0, queryIndex)
  ).toLowerCase();

  if (path === interviewMount || path.startsWith(`${interviewMount}/`)) {
    return route === '/' ? interviewMount : `${interviewMount}${route}`;
  }

  return route;
}

export function createHttpLogger(
  parentLogger: Logger = logger,
  metrics: HttpMetricsCollector = httpMetrics,
): RequestHandler {
  const attachLogger = pinoHttp({
    logger: parentLogger,
    // Keep the existing Pino HTTP request-scoped logger, but do not allow
    // its default automatic request, response or raw error serialization.
    autoLogging: false,
    quietReqLogger: true,
    quietResLogger: true,
    customAttributeKeys: {
      reqId: 'requestId',
    },
    wrapSerializers: false,
    serializers: {
      req: () => '[OMITTED]',
      res: () => '[OMITTED]',
      err: () => '[OMITTED]',
    },
  });

  return (request: Request, response: Response, next: NextFunction): void => {
    const startedAt = performance.now();
    const finishMetrics = metrics.beginRequest(request.method);

    // Always generate the correlation ID on the server. An incoming header
    // is untrusted and must not become our request ID or enter our logs.
    const requestId = randomUUID();

    request.id = requestId;
    response.setHeader(REQUEST_ID_HEADER, requestId);

    attachLogger(request, response, () => {
      let logged = false;

      function logCompletion(aborted: boolean): void {
        if (logged) {
          return;
        }

        logged = true;
        response.off('finish', onFinish);
        response.off('close', onClose);

        const statusCode = response.headersSent ? response.statusCode : null;
        const outcome = getRequestOutcome(statusCode, aborted);
        const route = getRouteTemplate(request);
        const durationMs = Math.round((performance.now() - startedAt) * 100) / 100;

        finishMetrics({
          route: getMetricsRoute(request, route),
          statusCode,
          durationMs,
          aborted,
        });

        const fields = {
          event: 'http_request_completed',
          requestId,
          method: request.method,
          route,
          statusCode,
          durationMs,
          outcome,
        };

        if (outcome === 'server_error') {
          parentLogger.error(fields, 'HTTP request completed');
        } else if (outcome === 'client_error' || outcome === 'aborted') {
          parentLogger.warn(fields, 'HTTP request completed');
        } else {
          parentLogger.info(fields, 'HTTP request completed');
        }
      }

      function onFinish(): void {
        logCompletion(false);
      }

      function onClose(): void {
        logCompletion(!response.writableFinished);
      }

      response.once('finish', onFinish);
      response.once('close', onClose);

      next();
    });
  };
}

// HTTP failures can contain arbitrary user input, credentials, provider
// responses or database details in the error message and stack. Log only
// known error categories and safe codes, not free-form error text.
const allowedErrorNames = new Set([
  'Error',
  'TypeError',
  'RangeError',
  'SyntaxError',
  'ReferenceError',
  'AggregateError',
  'AbortError',
  'TimeoutError',
  'MongoServerError',
  'MongoNetworkError',
  'MongoServerSelectionError',
  'MongooseError',
  'MongooseServerSelectionError',
  'CastError',
  'ValidationError',
]);

const allowedErrorCodes = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EPIPE',
  'ERR_HTTP_HEADERS_SENT',
]);

export interface HttpErrorDetails {
  name: string;
  code?: string | number;
}

export function getHttpErrorDetails(error: unknown): HttpErrorDetails {
  if (!(error instanceof Error)) {
    return { name: 'UnknownError' };
  }

  const details: HttpErrorDetails = {
    name: allowedErrorNames.has(error.name) ? error.name : 'Error',
  };

  if ('code' in error) {
    const code = error.code;

    if (
      (typeof code === 'number' && Number.isSafeInteger(code)) ||
      (typeof code === 'string' && allowedErrorCodes.has(code))
    ) {
      details.code = code;
    }
  }

  return details;
}

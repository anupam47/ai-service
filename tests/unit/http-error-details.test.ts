import { describe, expect, it } from 'vitest';

import { getHttpErrorDetails } from '../../src/shared/logger/http-error-details.js';

describe('getHttpErrorDetails', () => {
  it('omits messages, stacks and causes from unexpected errors', () => {
    const error = new TypeError('private-candidate-answer', {
      cause: new Error('private-provider-response'),
    });

    expect(getHttpErrorDetails(error)).toEqual({ name: 'TypeError' });
  });

  it('preserves a known database error category and numeric code', () => {
    const error = Object.assign(new Error('private-database-diagnostics'), {
      name: 'MongoServerError',
      code: 13,
    });

    expect(getHttpErrorDetails(error)).toEqual({ name: 'MongoServerError', code: 13 });
  });

  it.each(['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN'])(
    'preserves a known network code %s',
    (code) => {
      const error = Object.assign(new Error('private-network-diagnostics'), { code });

      expect(getHttpErrorDetails(error)).toEqual({ name: 'Error', code });
    },
  );

  it('omits an untrusted custom error name and code', () => {
    const error = Object.assign(new Error('private-message'), {
      name: 'private-error-name',
      code: 'private-provider-key',
    });

    expect(getHttpErrorDetails(error)).toEqual({ name: 'Error' });
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, 1.5, Number.MAX_SAFE_INTEGER + 1])(
    'omits an invalid numeric error code %s',
    (code) => {
      expect(getHttpErrorDetails(Object.assign(new Error('failed'), { code }))).toEqual({
        name: 'Error',
      });
    },
  );

  it.each([null, undefined, 'private-thrown-string', { message: 'private-thrown-object' }])(
    'safely handles a non-Error thrown value',
    (error) => {
      expect(getHttpErrorDetails(error)).toEqual({ name: 'UnknownError' });
    },
  );
});

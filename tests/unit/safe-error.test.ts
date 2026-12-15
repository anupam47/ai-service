import { describe, expect, it } from 'vitest';
import { safeErrorDetails } from '../../src/shared/errors/safe-error.js';

describe('safe error details', () => {
  it('redacts MongoDB connection strings and secret query parameters', () => {
    const details = safeErrorDetails(
      new Error(
        `failed mongodb+srv://${['test-user', 'test-password'].join(':')}@cluster.example/db?access_token=sample-token`,
      ),
    );

    expect(details.message).not.toContain('test-password');
    expect(details.message).not.toContain('sample-token');
    expect(details.message).toContain('[REDACTED_MONGODB_URI]');
  });
});

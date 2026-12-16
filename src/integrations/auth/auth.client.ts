import { env } from '../../config/env.js';
import { AuthClientError, authValidationResponseSchema, type AuthContext } from './auth.types.js';

export async function validateAccessToken(accessToken: string): Promise<AuthContext> {
  if (!accessToken || /\s/u.test(accessToken)) {
    throw new AuthClientError('AUTH_TOKEN_INVALID', 401, 'Invalid access token');
  }

  const baseUrl = env.AUTH_SERVICE_BASE_URL.replace(/\/+$/u, '');
  const url = `${baseUrl}/auth/validate`;
  const signal = AbortSignal.timeout(env.AUTH_SERVICE_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
      signal,
      redirect: 'error',
      cache: 'no-store',
    });

    if (response.status === 401) {
      throw new AuthClientError('AUTH_TOKEN_INVALID', 401, 'Invalid or expired access token');
    }

    if (response.status === 429) {
      throw new AuthClientError('AUTH_RATE_LIMITED', 429, 'Authentication rate limit exceeded');
    }

    if (!response.ok) {
      throw new AuthClientError(
        'AUTH_SERVICE_UNAVAILABLE',
        503,
        'Authentication service unavailable',
      );
    }

    let body: unknown;

    try {
      body = await response.json();
    } catch (error: unknown) {
      if (signal.aborted) {
        throw error;
      }

      throw new AuthClientError(
        'AUTH_INVALID_RESPONSE',
        502,
        'Invalid authentication service response',
      );
    }

    const parsed = authValidationResponseSchema.safeParse(body);

    if (!parsed.success) {
      throw new AuthClientError(
        'AUTH_INVALID_RESPONSE',
        502,
        'Invalid authentication service response',
      );
    }

    if (Date.parse(parsed.data.data.expiresAt) <= Date.now()) {
      throw new AuthClientError('AUTH_TOKEN_INVALID', 401, 'Access token has expired');
    }

    return parsed.data.data;
  } catch (error: unknown) {
    if (error instanceof AuthClientError) {
      throw error;
    }

    if (signal.aborted) {
      throw new AuthClientError('AUTH_SERVICE_TIMEOUT', 503, 'Authentication service timed out');
    }

    throw new AuthClientError(
      'AUTH_SERVICE_UNAVAILABLE',
      503,
      'Authentication service unavailable',
    );
  }
}

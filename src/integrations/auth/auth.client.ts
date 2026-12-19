import { env } from '../../config/env.js';
import { taansHealth, type DependencyOutcome } from '../../shared/health/dependency-health.js';
import { authAdmission } from './auth-admission.js';
import { AuthClientError, authValidationResponseSchema, type AuthContext } from './auth.types.js';

function authOutcome(code: AuthClientError['code']): DependencyOutcome {
  switch (code) {
    case 'AUTH_TOKEN_INVALID':
      // The upstream service responded correctly; the credential was not valid.
      return 'reachable';
    case 'AUTH_RATE_LIMITED':
      return 'rate_limited';
    case 'AUTH_SERVICE_TIMEOUT':
      return 'timeout';
    case 'AUTH_INVALID_RESPONSE':
      return 'invalid_response';
    case 'AUTH_SERVICE_UNAVAILABLE':
      return 'unavailable';
  }
}

async function cancelUnusedBody(response: Response): Promise<void> {
  const body = response.body;

  if (!body) {
    return;
  }

  try {
    await body.cancel();
  } catch {
    // Cleanup must not replace the already known upstream HTTP status.
  }
}

export async function validateAccessToken(accessToken: string): Promise<AuthContext> {
  if (!accessToken || /\s/u.test(accessToken)) {
    throw new AuthClientError('AUTH_TOKEN_INVALID', 401, 'Invalid access token');
  }

  const release = authAdmission.tryAcquire();

  if (!release) {
    // This is local overload, not a Taans outage or a credential failure.
    // Preserve the existing retryable error contract without opening a connection.
    throw new AuthClientError(
      'AUTH_SERVICE_UNAVAILABLE',
      503,
      'Authentication service unavailable',
    );
  }

  try {
    return await requestAuthValidation(accessToken);
  } finally {
    release();
  }
}

async function requestAuthValidation(accessToken: string): Promise<AuthContext> {
  const baseUrl = env.AUTH_SERVICE_BASE_URL.replace(/\/+$/u, '');
  const url = `${baseUrl}/auth/validate`;
  const signal = AbortSignal.timeout(env.AUTH_SERVICE_TIMEOUT_MS);

  const observe = taansHealth.begin();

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

    if (!response.ok) {
      await cancelUnusedBody(response);
    }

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

    observe('reachable');

    return parsed.data.data;
  } catch (error: unknown) {
    if (error instanceof AuthClientError) {
      observe(authOutcome(error.code));
      throw error;
    }

    if (signal.aborted) {
      observe('timeout');
      throw new AuthClientError('AUTH_SERVICE_TIMEOUT', 503, 'Authentication service timed out');
    }

    observe('unavailable');
    throw new AuthClientError(
      'AUTH_SERVICE_UNAVAILABLE',
      503,
      'Authentication service unavailable',
    );
  }
}

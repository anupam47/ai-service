import { z } from 'zod';
import { AppError } from '../../shared/errors/app-error.js';

export const authContextSchema = z.object({
  userId: z.string().regex(/^[a-fA-F0-9]{24}$/),
  sessionId: z.uuid(),
  role: z.string().trim().min(1),
  permissions: z.array(z.string().min(1)),
  expiresAt: z.iso.datetime({ offset: true }),
});

export const authValidationResponseSchema = z.object({
  success: z.literal(true),
  data: authContextSchema,
});

export type AuthContext = z.infer<typeof authContextSchema>;

export type AuthClientErrorCode =
  | 'AUTH_TOKEN_INVALID'
  | 'AUTH_RATE_LIMITED'
  | 'AUTH_SERVICE_UNAVAILABLE'
  | 'AUTH_SERVICE_TIMEOUT'
  | 'AUTH_INVALID_RESPONSE';

export class AuthClientError extends AppError {
  constructor(
    public readonly code: AuthClientErrorCode,
    statusCode: number,
    message: string,
  ) {
    super(code, statusCode, message);
  }
}

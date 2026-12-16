import type { AuthContext } from '../../integrations/auth/auth.types.js';

declare module 'express-serve-static-core' {
  interface Request {
    auth?: AuthContext;
  }
}

export {};

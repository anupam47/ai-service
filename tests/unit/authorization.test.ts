import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { authorizeRoles } from '../../src/shared/middlewares/authorize-roles.middleware.js';
import { authorizePermissions } from '../../src/shared/middlewares/authorize-permissions.middleware.js';
import { assertOwnership, OwnershipError } from '../../src/shared/utils/ownership.js';
import type { AuthContext } from '../../src/integrations/auth/auth.types.js';
import { errorHandler } from '../../src/shared/middlewares/error-handler.middleware.js';

const userId = '507f1f77bcf86cd799439011';
const anotherUserId = '507f1f77bcf86cd799439012';

const validContext: AuthContext = {
  userId,
  sessionId: '550e8400-e29b-41d4-a716-446655440000',
  role: 'user',
  permissions: ['interview:create', 'interview:read'],
  expiresAt: new Date(Date.now() + 600000).toISOString(),
};

function createTestApp(context?: AuthContext) {
  const app = express();

  app.use((req, _res, next) => {
    req.auth = context;
    next();
  });

  app.get('/roles', authorizeRoles('user', 'admin'), (_req, res) => {
    res.status(200).json({ success: true });
  });

  app.get(
    '/permissions',
    authorizePermissions('interview:create', 'interview:read'),
    (_req, res) => {
      res.status(200).json({ success: true });
    },
  );

  app.get('/empty-roles', authorizeRoles(), (_req, res) => {
    res.status(200).json({ success: true });
  });

  app.get('/empty-permissions', authorizePermissions(), (_req, res) => {
    res.status(200).json({ success: true });
  });

  app.use(errorHandler);

  return app;
}

describe('Role-based authorization', () => {
  it('rejects unauthenticated requests', async () => {
    const response = await request(createTestApp()).get('/roles');

    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({
      success: false,
      error: {
        code: 'AUTH_REQUIRED',
      },
    });
  });

  it.each(['user', 'admin'])('allows authorized role: %s', async (role) => {
    const app = createTestApp({
      ...validContext,
      role,
    });

    const response = await request(app).get('/roles');

    expect(response.status).toBe(200);
  });

  it.each(['superadmin', 'owner', 'unknown'])('rejects unauthorized role: %s', async (role) => {
    const app = createTestApp({
      ...validContext,
      role,
    });

    const response = await request(app).get('/roles');

    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({
      success: false,
      error: {
        code: 'AUTH_ROLE_FORBIDDEN',
      },
    });
  });

  it('rejects empty allowed roles', async () => {
    const response = await request(createTestApp(validContext)).get('/empty-roles');

    expect(response.status).toBe(403);
  });
});

describe('Permission-based authorization', () => {
  it('rejects unauthenticated requests', async () => {
    const response = await request(createTestApp()).get('/permissions');

    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({
      success: false,
      error: {
        code: 'AUTH_REQUIRED',
      },
    });
  });

  it('allows users with all required permissions', async () => {
    const response = await request(createTestApp(validContext)).get('/permissions');

    expect(response.status).toBe(200);
  });

  it('rejects users with partial permissions', async () => {
    const app = createTestApp({
      ...validContext,
      permissions: ['interview:read'],
    });

    const response = await request(app).get('/permissions');

    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({
      success: false,
      error: {
        code: 'AUTH_PERMISSION_FORBIDDEN',
      },
    });
  });

  it('rejects users without permissions', async () => {
    const app = createTestApp({
      ...validContext,
      permissions: [],
    });

    const response = await request(app).get('/permissions');

    expect(response.status).toBe(403);
  });

  it('does not allow automatic owner bypass', async () => {
    const app = createTestApp({
      ...validContext,
      role: 'owner',
      permissions: [],
    });

    const response = await request(app).get('/permissions');

    expect(response.status).toBe(403);
  });

  it('rejects empty required permissions', async () => {
    const response = await request(createTestApp(validContext)).get('/empty-permissions');

    expect(response.status).toBe(403);
  });
});

describe('Resource ownership', () => {
  it('allows access to owned resources', () => {
    expect(() => {
      assertOwnership(userId, userId);
    }).not.toThrow();
  });

  it('rejects access to another user resource', () => {
    expect(() => {
      assertOwnership(userId, anotherUserId);
    }).toThrow(OwnershipError);
  });

  it.each([
    ['', userId],
    [userId, ''],
    ['', ''],
  ])('rejects missing ownership identifiers', (authId, ownerId) => {
    expect(() => {
      assertOwnership(authId, ownerId);
    }).toThrow(OwnershipError);
  });

  it('provides a consistent ownership error', () => {
    const error = new OwnershipError();

    expect(error.code).toBe('RESOURCE_ACCESS_FORBIDDEN');
    expect(error.statusCode).toBe(403);
    expect(error.name).toBe('OwnershipError');
  });
});

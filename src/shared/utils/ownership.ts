import { AppError } from '../errors/app-error.js';

export class OwnershipError extends AppError {
  constructor() {
    super('RESOURCE_ACCESS_FORBIDDEN', 403, 'You do not have access to this resource');
  }
}

export function assertOwnership(authenticatedUserId: string, resourceOwnerId: string): void {
  if (!authenticatedUserId || !resourceOwnerId || authenticatedUserId !== resourceOwnerId) {
    throw new OwnershipError();
  }
}

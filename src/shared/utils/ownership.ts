export class OwnershipError extends Error {
  public readonly code = 'RESOURCE_ACCESS_FORBIDDEN';
  public readonly statusCode = 403;

  constructor() {
    super('You do not have access to this resource');
    this.name = 'OwnershipError';
  }
}

export function assertOwnership(authenticatedUserId: string, resourceOwnerId: string): void {
  if (!authenticatedUserId || !resourceOwnerId || authenticatedUserId !== resourceOwnerId) {
    throw new OwnershipError();
  }
}

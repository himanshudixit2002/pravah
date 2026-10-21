import { ok, type AsyncResult, type UserId } from '@pravah/kernel';
import { type AuthAdminGateway } from '../../domain/ports';
import { type MockAuthGateway } from './mock-auth-gateway';

/** Records deletions and, when linked to a `MockAuthGateway`, soft-deletes the user there. */
export class MockAuthAdminGateway implements AuthAdminGateway {
  readonly deletedUserIds: UserId[] = [];

  constructor(private readonly auth?: MockAuthGateway) {}

  deleteUser(userId: UserId): AsyncResult<void> {
    this.deletedUserIds.push(userId);
    this.auth?.softDeleteUser(userId);
    return Promise.resolve(ok());
  }
}

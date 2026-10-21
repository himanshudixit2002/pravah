import { ok, type AsyncResult, type UserId } from '@pravah/kernel';
import { type PlatformAdminLookup } from '../../domain/ports';

export class InMemoryPlatformAdminLookup implements PlatformAdminLookup {
  private readonly admins = new Set<UserId>();

  constructor(initial: readonly UserId[] = []) {
    for (const id of initial) this.admins.add(id);
  }

  grant(userId: UserId): void {
    this.admins.add(userId);
  }

  revoke(userId: UserId): void {
    this.admins.delete(userId);
  }

  isPlatformAdmin(userId: UserId): AsyncResult<boolean> {
    return Promise.resolve(ok(this.admins.has(userId)));
  }
}

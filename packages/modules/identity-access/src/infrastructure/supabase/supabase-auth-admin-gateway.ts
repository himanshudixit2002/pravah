import { err, ok, type AsyncResult, type UserId } from '@pravah/kernel';
import { type AuthAdminGateway } from '../../domain/ports';
import { type AuthAdminClientLike } from './client';
import { mapAuthError } from './errors';

/** Service-role only (`supabase.auth.admin`); never construct this with an anon or user client. */
export class SupabaseAuthAdminGateway implements AuthAdminGateway {
  constructor(private readonly admin: AuthAdminClientLike) {}

  async deleteUser(userId: UserId): AsyncResult<void> {
    // Soft delete keeps the auth row (and so our anonymised tombstone) while blocking sign-in.
    const { error } = await this.admin.deleteUser(userId, true);
    return error ? err(mapAuthError(error)) : ok();
  }
}

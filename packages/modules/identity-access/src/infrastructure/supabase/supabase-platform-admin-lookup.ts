import { err, ok, type AsyncResult, type UserId } from '@pravah/kernel';
import { type PlatformAdminLookup } from '../../domain/ports';
import { asClientLike, type IdentityClient, type SupabaseClientLike } from './client';
import { mapPostgrestError } from './errors';

/**
 * Reads `platform_admins`, whose RLS lets a user see their own row and admins see every row, so
 * a non-admin asking about someone else gets "no row", which is the right answer for them.
 */
export class SupabasePlatformAdminLookup implements PlatformAdminLookup {
  private readonly client: SupabaseClientLike;

  constructor(client: IdentityClient) {
    this.client = asClientLike(client);
  }

  async isPlatformAdmin(userId: UserId): AsyncResult<boolean> {
    const response = await this.client
      .from('platform_admins')
      .select('user_id')
      .eq('user_id', userId)
      .maybeSingle();
    if (response.error) return err(mapPostgrestError(response.error));
    return ok(response.data !== null && response.data !== undefined);
  }
}

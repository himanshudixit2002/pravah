import {
  FinalizeAccountDeletionsUseCase,
  SupabaseAuthAdminGateway,
  SupabaseUserProfileRepository,
} from '@pravah/identity-access';
import { withLimit } from '../jobs';
import { type ModuleRegistration } from './types';

/**
 * Job: finalise account deletions whose 30-day grace period ended (anonymise the profile, revoke
 * sessions, soft-delete the auth user), daily at 01:00 IST. The module publishes events but
 * consumes none. The data export worker is not wired: see supabase/functions/README.md.
 */
export const identityAccessRegistration: ModuleRegistration = {
  module: 'identity-access',
  jobs: (services) => [
    {
      name: 'account_deletions',
      module: 'identity-access',
      schedule: '30 19 * * *',
      description:
        'Anonymise profiles whose deletion grace period ended and soft-delete their auth users.',
      run: (input, ctx) =>
        new FinalizeAccountDeletionsUseCase(
          new SupabaseUserProfileRepository(services.supabase),
          new SupabaseAuthAdminGateway(services.supabase.auth.admin),
        ).execute(withLimit(input), ctx),
    },
  ],
};

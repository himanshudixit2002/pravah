export {
  ENGAGEMENT_FUNCTIONS,
  ENGAGEMENT_TABLES,
  asSupabaseLike,
  type SupabaseClientInput,
  type SupabaseLike,
  type SupabaseResponse,
} from './client';
export { RowShapeInvalid, mapSupabaseError } from './errors';
export { SupabaseDrawEntryRepository } from './entry-repository';
export { SupabaseDrawRepository, SupabaseDrawSecretVault } from './draw-repository';
export { SupabaseInstantWinRepository } from './instant-win-repository';
export {
  SupabaseLoyaltyAccountRepository,
  SupabaseLoyaltyProgramRepository,
} from './loyalty-repositories';
export { SupabasePrizeRepository } from './prize-repository';
export { SupabaseCustomerMergeFolder, SupabaseEngagementReadModel } from './read-model';
export { SupabaseReferralRepository } from './referral-repository';
export { SupabaseWinnerRepository } from './winner-repository';

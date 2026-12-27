import { type EntitlementTargetDto, type UpgradePromptDto } from '@pravah/billing-plans';

/**
 * What a growth mutation returns: its value, or the plan target that blocked it with the upgrade
 * offer for it (`prompt` is null when no public plan unlocks the target).
 */
export type PlanAware<T> =
  | { readonly kind: 'done'; readonly value: T }
  | {
      readonly kind: 'upgrade';
      readonly target: EntitlementTargetDto;
      readonly prompt: UpgradePromptDto | null;
    };

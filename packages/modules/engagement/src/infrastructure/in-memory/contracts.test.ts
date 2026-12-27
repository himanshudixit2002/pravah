import { Money, asId } from '@pravah/kernel';
import { describeContract } from '@pravah/testing';
import { configureProgram, defaultReferralSettings } from '../../domain/loyalty/program';
import {
  drawEntryRepositoryContract,
  loyaltyAccountRepositoryContract,
  prizeRepositoryContract,
} from '../__contracts__';
import { createEngagementTestKit } from '../test-kit';

describeContract(
  'PrizeRepository',
  () => {
    const kit = createEngagementTestKit();
    return {
      prizes: kit.deps.prizes,
      organizationId: kit.organizationId,
      otherOrganizationId: asId<'OrganizationId'>('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
      now: kit.clock.now(),
    };
  },
  prizeRepositoryContract,
  'in-memory',
);

describeContract(
  'LoyaltyAccountRepository',
  () => {
    const kit = createEngagementTestKit();
    const program = configureProgram(
      {
        organizationId: kit.organizationId,
        earnRateBp: 100,
        visitPoints: 0,
        minSpend: Money.zero('INR'),
        redeemValuePerPoint: Money.of(25, 'INR'),
        minRedeemPoints: 10,
        tiers: [],
        expiryMonths: null,
        voidPolicy: 'reverse_full',
        referral: defaultReferralSettings(),
        isActive: true,
      },
      0,
    );
    if (!program.ok) throw new Error(program.error.code);
    kit.store.programs.set(kit.organizationId, program.value);
    return {
      accounts: kit.deps.accounts,
      organizationId: kit.organizationId,
      customerId: kit.customer('Contract Customer'),
      now: kit.clock.now(),
    };
  },
  loyaltyAccountRepositoryContract,
  'in-memory',
);

describeContract(
  'DrawEntryRepository',
  () => {
    const kit = createEngagementTestKit();
    return {
      entries: kit.deps.entries,
      organizationId: kit.organizationId,
      customerId: kit.customer('Entrant'),
      campaignId: asId<'CampaignId'>('30000000-0000-4000-8000-0000000000c1'),
      now: kit.clock.now(),
    };
  },
  drawEntryRepositoryContract,
  'in-memory',
);

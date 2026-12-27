import { FixedClock, SequentialIdGenerator, asId } from '@pravah/kernel';
import { describeContract } from '@pravah/testing';
import {
  FIXTURE_BRANCH,
  FIXTURE_NOW,
  FIXTURE_ORG,
  FIXTURE_OTHER_ORG,
  FIXTURE_SHOPPER,
  FIXTURE_STAFF,
  aDraft,
} from '../../domain/testing/fixtures';
import { SYSTEM_ACTOR } from '../../domain/timeline';
import {
  orderRepositoryContract,
  orderSettingsRepositoryContract,
  returnRepositoryContract,
  type OrdersContractFixture,
} from '../__contracts__';
import { createInMemoryOrdersFulfillment } from '../in-memory-factory';

function fixture(): OrdersContractFixture {
  const clock = new FixedClock(FIXTURE_NOW);
  const ids = new SequentialIdGenerator('71000000-0000-4000-8000-');
  const module = createInMemoryOrdersFulfillment({ clock, ids });
  const store = module.fakes.store;
  store.registerOrganization(FIXTURE_ORG, {
    name: 'Chai Point',
    slug: 'chai-point',
    defaultBranchId: FIXTURE_BRANCH,
  });
  store.registerOrganization(FIXTURE_OTHER_ORG, { name: 'Other', slug: 'other' });
  store.registerMember(FIXTURE_ORG, FIXTURE_STAFF);
  let key = 0;
  return {
    orders: module.fakes.orders,
    returns: module.fakes.returns,
    settings: module.fakes.settings,
    organizationId: FIXTURE_ORG,
    otherOrganizationId: FIXTURE_OTHER_ORG,
    memberId: FIXTURE_STAFF,
    shopperId: FIXTURE_SHOPPER,
    otherShopperId: asId('cccccccc-0000-4000-8000-0000000000b2'),
    draft: (overrides = {}) => {
      key += 1;
      return { ...aDraft({ idempotencyKey: `contract-key-${key}` }), ...overrides };
    },
    meta: () => ({ actor: SYSTEM_ACTOR, correlationId: 'contract', now: clock.now() }),
    advanceDays: (days) => clock.advance(Math.round(days * 86_400_000)),
    nextId: () => ids.next(),
  };
}

const ADAPTER = 'in-memory';
describeContract('OrderRepository', fixture, orderRepositoryContract, ADAPTER);
describeContract('ReturnRepository', fixture, returnRepositoryContract, ADAPTER);
describeContract('OrderSettingsRepository', fixture, orderSettingsRepositoryContract, ADAPTER);

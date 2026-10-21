import { InMemoryEventBus } from '@pravah/events';
import { FixedClock, SequentialIdGenerator, type UserId } from '@pravah/kernel';
import { describeContract } from '@pravah/testing';
import { authGatewayContract } from '../__contracts__/auth-gateway.contract';
import { sessionRegistryContract } from '../__contracts__/session-registry.contract';
import { userProfileRepositoryContract } from '../__contracts__/user-profile-repository.contract';
import { InMemorySessionRegistry } from './in-memory-session-registry';
import { InMemoryUserProfileRepository } from './in-memory-user-profile-repository';
import { MOCK_FIXED_OTP, MockAuthGateway } from './mock-auth-gateway';

describeContract(
  'AuthGateway',
  () => {
    const ids = new SequentialIdGenerator();
    let counter = 0;
    return {
      gateway: new MockAuthGateway({ clock: new FixedClock(), ids }),
      fixedOtp: MOCK_FIXED_OTP,
      uniqueEmail: () => `user${(counter += 1)}@example.com`,
      uniquePhone: () => `+9198765${String((counter += 1)).padStart(5, '0')}`,
    };
  },
  authGatewayContract,
  'MockAuthGateway',
);

describeContract(
  'SessionRegistry',
  () => {
    const clock = new FixedClock();
    const ids = new SequentialIdGenerator();
    return {
      registry: new InMemorySessionRegistry({ clock, ids, publisher: new InMemoryEventBus() }),
      userA: ids.next<'UserId'>(),
      userB: ids.next<'UserId'>(),
    };
  },
  sessionRegistryContract,
  'InMemorySessionRegistry',
);

describeContract(
  'UserProfileRepository',
  () => {
    const clock = new FixedClock();
    const ids = new SequentialIdGenerator();
    const repository = new InMemoryUserProfileRepository({
      clock,
      ids,
      publisher: new InMemoryEventBus(),
    });
    const userId: UserId = ids.next<'UserId'>();
    repository.syncFromAuthUser({
      id: userId,
      email: 'ravi@example.com',
      phone: null,
      emailVerifiedAt: clock.now(),
      phoneVerifiedAt: null,
      createdAt: clock.now(),
      mfaEnrolled: false,
    });
    return { repository, userId, now: () => clock.now() };
  },
  userProfileRepositoryContract,
  'InMemoryUserProfileRepository',
);

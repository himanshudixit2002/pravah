import {
  SequentialIdGenerator,
  createActorContext,
  type ActorContext,
  type UserId,
} from '@pravah/kernel';
import { createTestHarness, type TestHarness } from '@pravah/testing';
import { type AuthSession } from '../domain/auth';
import { createInMemoryIdentityAccess, type InMemoryIdentityAccess } from './create-in-memory';

/** Everything a use-case test needs: deterministic harness, the in-memory module and context builders. */
export interface IdentityTestWorld {
  readonly harness: TestHarness;
  readonly ids: SequentialIdGenerator;
  readonly ia: InMemoryIdentityAccess;
  ctxFor(userId: UserId | null, extra?: { isPlatformAdmin?: boolean }): ActorContext;
  /** A worker context: wildcard permissions, no actor. */
  serviceCtx(): ActorContext;
  /** Signs a fresh user up through the mock gateway and returns the open session. */
  signUp(email: string, password?: string): Promise<AuthSession>;
}

export const TEST_PASSWORD = 'correct-horse-battery';

export function createIdentityTestWorld(options: { now?: string } = {}): IdentityTestWorld {
  const harness = createTestHarness(options.now === undefined ? {} : { now: options.now });
  const ids = new SequentialIdGenerator();
  const ia = createInMemoryIdentityAccess({ clock: harness.clock, ids, publisher: harness.bus });
  return {
    harness,
    ids,
    ia,
    ctxFor: (userId, extra = {}) =>
      createActorContext({
        actorId: userId,
        clock: harness.clock,
        logger: harness.logger,
        isPlatformAdmin: extra.isPlatformAdmin ?? false,
        correlationId: 'test',
      }),
    serviceCtx: () =>
      createActorContext({
        permissions: '*',
        clock: harness.clock,
        logger: harness.logger,
        correlationId: 'worker',
      }),
    async signUp(email, password = TEST_PASSWORD) {
      const result = await ia.auth.signUpWithPassword({ credentials: { email, password } });
      if (!result.ok || result.value.session === null) {
        throw new Error(`sign-up failed: ${result.ok ? 'no session' : result.error.toString()}`);
      }
      return result.value.session;
    },
  };
}

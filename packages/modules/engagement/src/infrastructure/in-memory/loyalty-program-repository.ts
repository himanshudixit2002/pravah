import { CommonErrors, err, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type LoyaltyProgramProps } from '../../domain/loyalty/program';
import { type LoyaltyProgramRepository } from '../../domain/ports';
import { type InMemoryEngagementStore } from './store';

export class InMemoryLoyaltyProgramRepository implements LoyaltyProgramRepository {
  constructor(private readonly store: InMemoryEngagementStore) {}

  find(organizationId: OrganizationId): AsyncResult<LoyaltyProgramProps | null> {
    return Promise.resolve(ok(this.store.programs.get(organizationId) ?? null));
  }

  save(program: LoyaltyProgramProps, expectedVersion: number): AsyncResult<LoyaltyProgramProps> {
    const stored = this.store.programs.get(program.organizationId);
    if ((stored?.version ?? 0) !== expectedVersion) {
      return Promise.resolve(
        err(
          CommonErrors.Conflict({
            record: 'loyalty_program',
            actual: stored?.version ?? 0,
            expected: expectedVersion,
          }),
        ),
      );
    }
    this.store.programs.set(program.organizationId, program);
    return Promise.resolve(ok(program));
  }
}

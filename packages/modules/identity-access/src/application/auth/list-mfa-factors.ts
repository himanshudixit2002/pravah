import { ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type MfaFactorDto } from '../../contracts/auth';
import { toMfaFactorDto } from '../../contracts/mappers';
import { type AuthGateway } from '../../domain/ports';

/** Enrolled second factors, verified and pending, for the security settings screen. */
export class ListMfaFactorsQuery {
  constructor(private readonly auth: AuthGateway) {}

  async execute(
    _input: Record<string, never>,
    ctx: ActorContext,
  ): AsyncResult<readonly MfaFactorDto[]> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const factors = await this.auth.listFactors();
    if (!factors.ok) return factors;
    return ok(factors.value.map(toMfaFactorDto));
  }
}

import { ok, requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { toSessionDto } from '../contracts/mappers';
import {
  ListSessionsInputSchema,
  type ListSessionsInput,
  type SessionDto,
} from '../contracts/sessions';
import { validateInput } from '../contracts/validate';
import { type SessionRegistry } from '../domain/ports';

/** "Active sessions and devices" screen. Most recently seen first. */
export class ListSessionsUseCase {
  constructor(private readonly sessions: SessionRegistry) {}

  async execute(input: ListSessionsInput, ctx: ActorContext): AsyncResult<readonly SessionDto[]> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const parsed = validateInput(ListSessionsInputSchema, input);
    if (!parsed.ok) return parsed;
    const sessions = await this.sessions.listForUser(actor.value, {
      includeRevoked: parsed.value.includeRevoked,
    });
    if (!sessions.ok) return sessions;
    const sorted = [...sessions.value].sort(
      (a, b) => b.props.lastSeenAt.getTime() - a.props.lastSeenAt.getTime(),
    );
    return ok(sorted.map((s) => toSessionDto(s, parsed.value.currentSupabaseSessionId)));
  }
}

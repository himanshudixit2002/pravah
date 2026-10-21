import { asId, requirePlatformAdmin, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  EndImpersonationSessionInputSchema,
  type EndImpersonationSessionInput,
} from '../contracts/impersonation';
import { type ImpersonationSession, type ImpersonationSessionId } from '../domain/impersonation';
import { type ImpersonationSessions } from '../domain/ports';
import { parseInput } from './validation';

/** Ends an active session early. Any platform admin may end any session; expiry needs no call. */
export class EndImpersonationSessionUseCase {
  constructor(private readonly sessions: ImpersonationSessions) {}

  async execute(
    input: EndImpersonationSessionInput,
    ctx: ActorContext,
  ): AsyncResult<ImpersonationSession> {
    const admin = requirePlatformAdmin(ctx);
    if (!admin.ok) return admin;
    const parsed = parseInput(EndImpersonationSessionInputSchema, input);
    if (!parsed.ok) return parsed;
    const id: ImpersonationSessionId = asId<'ImpersonationSessionId'>(parsed.value.sessionId);
    return this.sessions.end(id, ctx);
  }
}

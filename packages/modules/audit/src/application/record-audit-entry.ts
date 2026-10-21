import { requireActor, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  RecordAuditEntryInputSchema,
  type RecordAuditEntryInput,
} from '../contracts/record-audit-entry';
import { type AuditEntry } from '../domain/audit-entry';
import { type AuditTrail } from '../domain/ports';
import { parseInput } from './validation';

/**
 * Records one sensitive action performed by the signed-in actor. Other modules call this from their
 * use cases (or the `AuditTrail` port directly when they need actor overrides from a worker).
 */
export class RecordAuditEntryUseCase {
  constructor(private readonly trail: AuditTrail) {}

  async execute(input: RecordAuditEntryInput, ctx: ActorContext): AsyncResult<AuditEntry> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const parsed = parseInput(RecordAuditEntryInputSchema, input);
    if (!parsed.ok) return parsed;
    return this.trail.record(parsed.value, ctx);
  }
}

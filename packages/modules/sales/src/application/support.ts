import {
  CommonErrors,
  Money,
  Quantity,
  err,
  ok,
  type ActorContext,
  type Clock,
  type DomainError,
  type Result,
} from '@pravah/kernel';
import { type z } from 'zod';
import { type Discount } from '../domain/discount';
import { type WriteMeta } from '../domain/ports';
import { type DiscountDto, type MoneyDto, type QuantityDto } from '../contracts/common';

/**
 * Use cases re-validate their input with the contract schema: server actions already did, but
 * mobile RPC paths, jobs and other modules call use cases directly. Issues become
 * `VALIDATION_FAILED` with field paths.
 */
export function parseInput<S extends z.ZodType>(schema: S, input: unknown): Result<z.output<S>, DomainError> {
  const parsed = schema.safeParse(input);
  if (parsed.success) return ok(parsed.data);
  return err(
    CommonErrors.ValidationFailed({
      issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    }),
  );
}

export function writeMeta(ctx: ActorContext): WriteMeta {
  return { actorId: ctx.actorId, correlationId: ctx.correlationId, now: ctx.clock.now() };
}

/** Writes started by the event worker or a job: no actor, the event's correlation id. */
export function workerMeta(clock: Clock, correlationId: string): WriteMeta {
  return { actorId: null, correlationId, now: clock.now() };
}

export function moneyOf(dto: MoneyDto): Money {
  return Money.of(BigInt(dto.amount), dto.currency);
}

/** Refuses an amount in another currency than the document's. */
export function moneyIn(dto: MoneyDto, currency: string): Result<Money, DomainError> {
  return dto.currency === currency
    ? ok(moneyOf(dto))
    : err(CommonErrors.ValidationFailed({ reason: `amount must be in ${currency}`, currency: dto.currency }));
}

export function quantityOf(dto: QuantityDto): Quantity {
  return Quantity.of(dto.value, dto.unit);
}

export function discountOf(dto: DiscountDto | null | undefined): Discount | null {
  if (dto === null || dto === undefined) return null;
  return dto.kind === 'percent'
    ? { kind: 'percent', basisPoints: BigInt(dto.basisPoints) }
    : { kind: 'flat', amount: moneyOf(dto.amount) };
}

export function orNull<T>(value: T | null | undefined): T | null {
  return value ?? null;
}

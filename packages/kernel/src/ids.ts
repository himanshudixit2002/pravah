import { type Brand } from './brand';

/** Every identifier in the system is a UUID string branded with its aggregate name. */
export type Id<B extends string> = Brand<string, B>;

export type OrganizationId = Id<'OrganizationId'>;
export type BranchId = Id<'BranchId'>;
export type UserId = Id<'UserId'>;
export type CustomerId = Id<'CustomerId'>;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

/** Brands a trusted string (for example a database row id) without validation. */
export function asId<B extends string>(value: string): Id<B> {
  return value as Id<B>;
}

/** Brands an untrusted string only if it is a UUID. */
export function parseId<B extends string>(value: unknown): Id<B> | null {
  return isUuid(value) ? (value as Id<B>) : null;
}

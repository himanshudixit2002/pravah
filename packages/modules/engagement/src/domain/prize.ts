import { Money, err, ok, type DomainError, type OrganizationId, type Result } from '@pravah/kernel';
import { EngagementErrors } from './errors';
import { type FileId, type PrizeId } from './ids';
import { addDays, integerIn, invalid, optionalText, requiredText } from './validation';

/** Where the cost of a handed-over prize comes from; accounting posts accordingly (`PrizeFulfilled`). */
export const COST_SOURCES = ['inventory', 'cash', 'voucher'] as const;
export type CostSource = (typeof COST_SOURCES)[number];

export const FULFILMENT_METHODS = ['pickup', 'delivery'] as const;
export type FulfilmentMethod = (typeof FULFILMENT_METHODS)[number];

export const PRIZE_NAME_MAX = 120;
export const PRIZE_DESCRIPTION_MAX = 2000;
export const PRIZE_MAX_IMAGES = 10;
export const PRIZE_MAX_STOCK = 1_000_000;
export const DEFAULT_CLAIM_WINDOW_DAYS = 30;

export interface PrizeProps {
  readonly id: PrizeId;
  readonly organizationId: OrganizationId;
  readonly name: string;
  readonly description: string | null;
  readonly imageFileIds: readonly FileId[];
  /** Value for accounting (promotional expense) and for instant-win budgets. */
  readonly value: Money;
  readonly costSource: CostSource;
  /** Catalog product issued from stock when `costSource` is `inventory`. */
  readonly productId: string | null;
  readonly fulfilmentMethods: readonly FulfilmentMethod[];
  /** Days a winner has to claim, counted from the announcement. */
  readonly claimWindowDays: number;
  /** Units on hand that are not yet awarded. */
  readonly stock: number;
  readonly isActive: boolean;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly deletedAt: Date | null;
}

export interface PrizeFields {
  readonly name: string;
  readonly description?: string | null | undefined;
  readonly imageFileIds?: readonly FileId[] | undefined;
  readonly value: Money;
  readonly costSource: CostSource;
  readonly productId?: string | null | undefined;
  readonly fulfilmentMethods: readonly FulfilmentMethod[];
  readonly claimWindowDays?: number | undefined;
}

export interface NewPrize extends PrizeFields {
  readonly id: PrizeId;
  readonly organizationId: OrganizationId;
  readonly stock: number;
  readonly now: Date;
}

/** Fields to change; `undefined` keeps the current value. */
export type PrizePatch = { readonly [K in keyof PrizeFields]?: PrizeFields[K] | undefined } & {
  readonly isActive?: boolean | undefined;
};

interface ValidFields {
  readonly name: string;
  readonly description: string | null;
  readonly imageFileIds: readonly FileId[];
  readonly value: Money;
  readonly costSource: CostSource;
  readonly productId: string | null;
  readonly fulfilmentMethods: readonly FulfilmentMethod[];
  readonly claimWindowDays: number;
}

function validateFields(f: PrizeFields): Result<ValidFields, DomainError> {
  const name = requiredText('name', f.name, PRIZE_NAME_MAX);
  if (!name.ok) return name;
  const description = optionalText('description', f.description, PRIZE_DESCRIPTION_MAX);
  if (!description.ok) return description;
  const images = f.imageFileIds ?? [];
  if (images.length > PRIZE_MAX_IMAGES)
    return invalid('imageFileIds', `at most ${PRIZE_MAX_IMAGES}`);
  if (f.value.isNegative()) return invalid('value', 'cannot be negative');
  const productId = f.productId ?? null;
  if (f.costSource === 'inventory' && productId === null) {
    return invalid('productId', 'an inventory prize names the product issued from stock');
  }
  const methods = [...new Set(f.fulfilmentMethods)];
  if (methods.length === 0) return invalid('fulfilmentMethods', 'choose pickup, delivery or both');
  const window = integerIn(
    'claimWindowDays',
    f.claimWindowDays ?? DEFAULT_CLAIM_WINDOW_DAYS,
    1,
    365,
  );
  if (!window.ok) return window;
  return ok({
    name: name.value,
    description: description.value,
    imageFileIds: [...new Set(images)],
    value: f.value,
    costSource: f.costSource,
    productId,
    fulfilmentMethods: FULFILMENT_METHODS.filter((m) => methods.includes(m)),
    claimWindowDays: window.value,
  });
}

/** A prize in the catalog: what can be won, what it is worth, how it reaches the winner. */
export class Prize {
  private constructor(private props: PrizeProps) {}

  static create(input: NewPrize): Result<Prize, DomainError> {
    const fields = validateFields(input);
    if (!fields.ok) return fields;
    const stock = integerIn('stock', input.stock, 0, PRIZE_MAX_STOCK);
    if (!stock.ok) return stock;
    return ok(
      new Prize({
        id: input.id,
        organizationId: input.organizationId,
        ...fields.value,
        stock: stock.value,
        isActive: true,
        version: 1,
        createdAt: input.now,
        updatedAt: input.now,
        deletedAt: null,
      }),
    );
  }

  static rehydrate(props: PrizeProps): Prize {
    return new Prize(props);
  }

  get id(): PrizeId {
    return this.props.id;
  }

  get organizationId(): OrganizationId {
    return this.props.organizationId;
  }

  get stock(): number {
    return this.props.stock;
  }

  get version(): number {
    return this.props.version;
  }

  get value(): Money {
    return this.props.value;
  }

  get name(): string {
    return this.props.name;
  }

  isAvailable(): boolean {
    return this.props.isActive && this.props.deletedAt === null;
  }

  offers(method: FulfilmentMethod): boolean {
    return this.props.fulfilmentMethods.includes(method);
  }

  /** When a winner announced at `announcedAt` loses the prize if unclaimed. */
  claimDeadline(announcedAt: Date): Date {
    return addDays(announcedAt, this.props.claimWindowDays);
  }

  update(patch: PrizePatch, now: Date): Result<void, DomainError> {
    if (this.props.deletedAt !== null)
      return err(EngagementErrors.PrizeNotFound({ prizeId: this.id }));
    const p = this.props;
    const fields = validateFields({
      name: patch.name ?? p.name,
      description: patch.description === undefined ? p.description : patch.description,
      imageFileIds: patch.imageFileIds ?? p.imageFileIds,
      value: patch.value ?? p.value,
      costSource: patch.costSource ?? p.costSource,
      productId: patch.productId === undefined ? p.productId : patch.productId,
      fulfilmentMethods: patch.fulfilmentMethods ?? p.fulfilmentMethods,
      claimWindowDays: patch.claimWindowDays ?? p.claimWindowDays,
    });
    if (!fields.ok) return fields;
    if (fields.value.value.currency.code !== p.value.currency.code) {
      return invalid('value', 'the currency of a prize cannot change');
    }
    this.props = { ...p, ...fields.value, isActive: patch.isActive ?? p.isActive, updatedAt: now };
    return ok();
  }

  /** Manual stock correction (`AdjustPrizeStock`); stock never goes below zero. */
  adjustStock(delta: number, now: Date): Result<void, DomainError> {
    if (!Number.isInteger(delta) || delta === 0) return invalid('delta', 'a non-zero integer');
    const next = this.props.stock + delta;
    if (next < 0) {
      return err(
        EngagementErrors.PrizeStockInsufficient({ prizeId: this.id, stock: this.props.stock }),
      );
    }
    if (next > PRIZE_MAX_STOCK) return invalid('delta', `stock tops out at ${PRIZE_MAX_STOCK}`);
    this.props = { ...this.props, stock: next, updatedAt: now };
    return ok();
  }

  /** Takes units out of stock for new winners (draw completion, instant win). */
  award(count: number, now: Date): Result<void, DomainError> {
    if (!this.isAvailable()) return err(EngagementErrors.PrizeInactive({ prizeId: this.id }));
    if (count > this.props.stock) {
      return err(
        EngagementErrors.PrizeStockInsufficient({
          prizeId: this.id,
          stock: this.props.stock,
          needed: count,
        }),
      );
    }
    this.props = { ...this.props, stock: this.props.stock - count, updatedAt: now };
    return ok();
  }

  /** Returns a unit to stock when a forfeited prize has no alternate to go to. */
  release(count: number, now: Date): void {
    this.props = { ...this.props, stock: this.props.stock + count, updatedAt: now };
  }

  snapshot(): PrizeProps {
    return { ...this.props, imageFileIds: [...this.props.imageFileIds] };
  }
}

/** Money of a prize value from minor units (rows, contracts). */
export function prizeValue(minor: bigint | string | number, currency: string): Money {
  return Money.of(minor, currency);
}

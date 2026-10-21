import { Money, asId, type Id, type OrganizationId, type UserId } from '@pravah/kernel';
import { type MediaDraft } from '../media';
import { type Pricing } from '../pricing';
import { Product, type CreateProductInput, type MutationMeta } from '../product';
import { type ProductDetails } from '../product-details';
import { ZERO_TAX } from '../tax';
import { type ProductId } from '../types';
import { type VariantDraft } from '../variant';

/** Fixed ids for deterministic fixtures; tests that need more draw from `fixtureIds`. */
export const FIXTURE_ORG: OrganizationId = asId<'OrganizationId'>(
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
);
export const FIXTURE_ACTOR: UserId = asId<'UserId'>('aaaaaaaa-0000-4000-8000-000000000001');
export const FIXTURE_NOW = new Date('2026-04-01T09:00:00.000Z');

/** A small counter-based id source so fixtures never need the kernel generator. */
export function fixtureIds(prefix = '10000000-0000-4000-8000-'): {
  next<B extends string>(): Id<B>;
} {
  let counter = 0;
  return {
    next<B extends string>(): Id<B> {
      counter += 1;
      return asId<B>(`${prefix}${counter.toString(16).padStart(12, '0')}`);
    },
  };
}

export function aPricing(overrides: Partial<Pricing> = {}): Pricing {
  return {
    currency: 'INR',
    mrp: Money.fromMajor('120', 'INR'),
    selling: Money.fromMajor('100', 'INR'),
    cost: Money.fromMajor('60', 'INR'),
    wholesaleTiers: [],
    ...overrides,
  };
}

export function aDetails(overrides: Partial<ProductDetails> = {}): ProductDetails {
  return {
    type: 'product',
    name: 'Masala Chai',
    slug: 'masala-chai',
    description: 'Strong, spiced tea',
    categoryId: null,
    tags: ['tea'],
    tax: { ...ZERO_TAX, hsnSac: '0902', taxRateBasisPoints: 500 },
    unit: 'pcs',
    attributes: {},
    ...overrides,
  };
}

export function aVariantDraft(overrides: Partial<VariantDraft> = {}): VariantDraft {
  return { sku: 'CHAI-250', barcode: null, pricing: aPricing(), ...overrides };
}

export function anImage(fileId: string, overrides: Partial<MediaDraft> = {}): MediaDraft {
  return { fileId: asId<'FileId'>(fileId), kind: 'image', ...overrides };
}

export interface ProductFixtureOptions {
  readonly id?: ProductId | undefined;
  readonly organizationId?: OrganizationId | undefined;
  readonly details?: Partial<ProductDetails> | undefined;
  readonly status?: 'draft' | 'active' | undefined;
  readonly variants?: readonly VariantDraft[] | undefined;
  readonly hasVariants?: boolean | undefined;
  readonly optionAxes?: CreateProductInput['optionAxes'] | undefined;
  readonly media?: readonly MediaDraft[] | undefined;
  readonly now?: Date | undefined;
}

/** A valid, active, single-variant product with one image unless overridden. */
export function aProduct(options: ProductFixtureOptions = {}): Product {
  const ids = fixtureIds('20000000-0000-4000-8000-');
  const result = Product.create({
    id: options.id ?? asId<'ProductId'>('30000000-0000-4000-8000-000000000001'),
    organizationId: options.organizationId ?? FIXTURE_ORG,
    details: aDetails(options.details),
    status: options.status ?? 'active',
    hasVariants: options.hasVariants ?? false,
    optionAxes: options.optionAxes ?? [],
    variants: options.variants ?? [aVariantDraft()],
    media: options.media ?? [anImage('40000000-0000-4000-8000-000000000001')],
    newVariantId: () => ids.next<'VariantId'>(),
    newMediaId: () => ids.next<'MediaId'>(),
    actorId: FIXTURE_ACTOR,
    now: options.now ?? FIXTURE_NOW,
  });
  if (!result.ok) throw new Error(`fixture product invalid: ${result.error.toString()}`);
  return result.value;
}

/** Mutation metadata with a counter-based event id source. */
export function aMeta(overrides: Partial<MutationMeta> = {}): MutationMeta {
  const ids = fixtureIds('50000000-0000-4000-8000-');
  return {
    now: FIXTURE_NOW,
    actorId: FIXTURE_ACTOR,
    correlationId: 'corr-fixture',
    nextEventId: () => ids.next(),
    ...overrides,
  };
}

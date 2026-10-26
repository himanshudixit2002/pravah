import { CommonErrors, err, isUnitCode, ok, type Result, type UnitCode } from '@pravah/kernel';
import { validateSlug } from './slug';
import { validateTax, type TaxProfile } from './tax';
import { CATALOG_LIMITS, TAG_PATTERN, type CategoryId, type ProductType } from './types';

export const ATTRIBUTE_KEY_MAX_LENGTH = 60;

/** The editable, non-structural facts of a product (everything but variants, media and flags). */
export interface ProductDetails {
  readonly type: ProductType;
  readonly name: string;
  readonly slug: string;
  readonly description: string | null;
  readonly categoryId: CategoryId | null;
  readonly tags: readonly string[];
  readonly tax: TaxProfile;
  readonly unit: UnitCode;
  readonly attributes: Readonly<Record<string, string>>;
}

const invalid = (field: string, details: Readonly<Record<string, unknown>> = {}) =>
  err(CommonErrors.ValidationFailed({ field, ...details }));

export function validateName(name: string): Result<string> {
  const value = name.trim().replace(/\s+/g, ' ');
  if (value.length === 0 || value.length > CATALOG_LIMITS.maxNameLength) {
    return invalid('name', { reason: `1 to ${CATALOG_LIMITS.maxNameLength} characters` });
  }
  return ok(value);
}

export function validateDescription(description: string | null): Result<string | null> {
  if (description === null) return ok(null);
  const value = description.trim();
  if (value.length > CATALOG_LIMITS.maxDescriptionLength) {
    return invalid('description', { reason: 'too long' });
  }
  return ok(value.length === 0 ? null : value);
}

/** The stored form of a tag: trimmed, lower-cased, inner whitespace collapsed ("Gift  Pack" -> "gift pack"). */
export function normalizeTag(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Tags are normalised (`normalizeTag`), de-duplicated and kept in first-seen order. */
export function validateTags(tags: readonly string[]): Result<string[]> {
  const out: string[] = [];
  for (const raw of tags) {
    const tag = normalizeTag(raw);
    if (tag.length === 0) continue;
    if (tag.length > CATALOG_LIMITS.maxTagLength || !TAG_PATTERN.test(tag)) {
      return invalid('tags', { tag: raw });
    }
    if (!out.includes(tag)) out.push(tag);
  }
  if (out.length > CATALOG_LIMITS.maxTags) {
    return invalid('tags', { reason: 'too many', max: CATALOG_LIMITS.maxTags });
  }
  return ok(out);
}

export function validateAttributes(
  attributes: Readonly<Record<string, string>>,
): Result<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const [rawKey, rawValue] of Object.entries(attributes)) {
    const key = rawKey.trim();
    const value = rawValue.trim();
    if (key.length === 0 || key.length > ATTRIBUTE_KEY_MAX_LENGTH) {
      return invalid('attributes', { key: rawKey });
    }
    if (value.length > CATALOG_LIMITS.maxAttributeLength) {
      return invalid('attributes', { key, reason: 'value too long' });
    }
    out[key] = value;
  }
  if (Object.keys(out).length > CATALOG_LIMITS.maxAttributes) {
    return invalid('attributes', { reason: 'too many', max: CATALOG_LIMITS.maxAttributes });
  }
  return ok(out);
}

export function validateUnit(unit: string): Result<UnitCode> {
  return isUnitCode(unit) ? ok(unit) : invalid('unit', { unit });
}

/** Validates every detail field together; `slug` must already be chosen by the caller. */
export function validateDetails(input: ProductDetails): Result<ProductDetails> {
  const name = validateName(input.name);
  if (!name.ok) return name;
  const slug = validateSlug(input.slug);
  if (!slug.ok) return slug;
  const description = validateDescription(input.description);
  if (!description.ok) return description;
  const tags = validateTags(input.tags);
  if (!tags.ok) return tags;
  const tax = validateTax(input.tax, input.type);
  if (!tax.ok) return tax;
  const unit = validateUnit(input.unit);
  if (!unit.ok) return unit;
  const attributes = validateAttributes(input.attributes);
  if (!attributes.ok) return attributes;
  return ok({
    type: input.type,
    name: name.value,
    slug: slug.value,
    description: description.value,
    categoryId: input.categoryId,
    tags: tags.value,
    tax: tax.value,
    unit: unit.value,
    attributes: attributes.value,
  });
}

/** Field names reported in `ProductUpdated.changedFields` when details change. */
export function changedDetailFields(before: ProductDetails, after: ProductDetails): string[] {
  const changed: string[] = [];
  if (before.type !== after.type) changed.push('type');
  if (before.name !== after.name) changed.push('name');
  if (before.slug !== after.slug) changed.push('slug');
  if (before.description !== after.description) changed.push('description');
  if (before.categoryId !== after.categoryId) changed.push('category');
  if (before.tags.join('\u0000') !== after.tags.join('\u0000')) changed.push('tags');
  if (
    before.tax.hsnSac !== after.tax.hsnSac ||
    before.tax.taxRateBasisPoints !== after.tax.taxRateBasisPoints ||
    before.tax.cessBasisPoints !== after.tax.cessBasisPoints ||
    before.tax.isTaxInclusive !== after.tax.isTaxInclusive
  ) {
    changed.push('tax');
  }
  if (before.unit !== after.unit) changed.push('unit');
  if (JSON.stringify(before.attributes) !== JSON.stringify(after.attributes)) {
    changed.push('attributes');
  }
  return changed;
}

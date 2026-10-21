import { type Money } from '@pravah/kernel';
import { type AddressProps } from '../domain/address';
import { type Customer } from '../domain/customer';
import { type CustomerFacts } from '../domain/facts';
import { type LinkVerificationView } from '../domain/link-verification';
import { type LinkedBusiness } from '../domain/ports';
import { type Segment } from '../domain/segment';
import { type CustomerStats } from '../domain/stats';
import {
  type AddressDto,
  type CustomerDto,
  type CustomerFactsDto,
  type CustomerStatsDto,
  type LinkVerificationDto,
  type LinkedBusinessDto,
  type MoneyJson,
  type SegmentDto,
  type SegmentRefDto,
} from '../contracts';

export function moneyJson(money: Money): MoneyJson {
  return { amount: money.amount.toString(), currency: money.currency.code };
}

export function toCustomerDto(customer: Customer): CustomerDto {
  const s = customer.snapshot();
  return {
    id: s.id,
    organizationId: s.organizationId,
    displayName: s.displayName,
    phone: s.phone,
    email: s.email,
    gstin: s.gstin,
    isB2b: s.isB2b,
    birthday: s.birthday,
    tags: [...s.tags],
    notes: s.notes,
    consent: { ...s.consent },
    userId: s.userId,
    linked: s.userId !== null,
    linkedAt: s.linkedAt === null ? null : s.linkedAt.toISOString(),
    mergedIntoId: s.mergedIntoId,
    source: s.source,
    status: s.status,
    version: s.version,
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
    deletedAt: s.deletedAt === null ? null : s.deletedAt.toISOString(),
  };
}

export function toAddressDto(address: AddressProps): AddressDto {
  return {
    id: address.id,
    customerId: address.customerId,
    label: address.label,
    line1: address.line1,
    line2: address.line2,
    city: address.city,
    stateCode: address.stateCode,
    pincode: address.pincode,
    country: address.country,
    latitude: address.latitude,
    longitude: address.longitude,
    isDefault: address.isDefault,
    createdAt: address.createdAt.toISOString(),
  };
}

export function toStatsDto(stats: CustomerStats): CustomerStatsDto {
  return {
    visitCount: stats.visitCount,
    lifetimeSpend: moneyJson(stats.lifetimeSpend),
    outstanding: moneyJson(stats.outstanding),
    firstPurchaseAt: stats.firstPurchaseAt === null ? null : stats.firstPurchaseAt.toISOString(),
    lastPurchaseAt: stats.lastPurchaseAt === null ? null : stats.lastPurchaseAt.toISOString(),
    updatedAt: stats.updatedAt.toISOString(),
  };
}

export function toSegmentDto(segment: Segment): SegmentDto {
  const s = segment.snapshot();
  return {
    id: s.id,
    organizationId: s.organizationId,
    key: s.key,
    name: s.name,
    conditions: s.conditions,
    isSystem: s.isSystem,
    version: s.version,
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
  };
}

export function toSegmentRefDto(segment: Segment): SegmentRefDto {
  const s = segment.snapshot();
  return { id: s.id, key: s.key, name: s.name };
}

export function toLinkVerificationDto(view: LinkVerificationView): LinkVerificationDto {
  return {
    id: view.id,
    contactType: view.contactType,
    contactMasked: view.contactMasked,
    expiresAt: view.expiresAt.toISOString(),
    attempts: view.attempts,
    maxAttempts: view.maxAttempts,
    verifiedAt: view.verifiedAt === null ? null : view.verifiedAt.toISOString(),
    createdAt: view.createdAt.toISOString(),
  };
}

export function toLinkedBusinessDto(business: LinkedBusiness): LinkedBusinessDto {
  return {
    organizationId: business.organizationId,
    organizationSlug: business.organizationSlug,
    organizationName: business.organizationName,
    customerId: business.customerId,
    linkedAt: business.linkedAt.toISOString(),
  };
}

export function toCustomerFactsDto(facts: CustomerFacts): CustomerFactsDto {
  return {
    organizationId: facts.organizationId,
    customerId: facts.customerId,
    visitCount: facts.visitCount,
    lifetimeSpend: moneyJson(facts.lifetimeSpend),
    outstanding: moneyJson(facts.outstanding),
    firstPurchaseAt: facts.firstPurchaseAt === null ? null : facts.firstPurchaseAt.toISOString(),
    lastPurchaseAt: facts.lastPurchaseAt === null ? null : facts.lastPurchaseAt.toISOString(),
    segmentIds: [...facts.segmentIds],
    segmentKeys: [...facts.segmentKeys],
    tags: [...facts.tags],
    isB2b: facts.isB2b,
    birthday: facts.birthday,
    linkedUserId: facts.linkedUserId,
  };
}

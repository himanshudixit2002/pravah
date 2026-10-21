import {
  all,
  err,
  ok,
  type DomainError,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { OrganizationErrors } from './errors';
import { organizationStatusMachine, type OrganizationStatus } from './organization-status';
import { EventCollector, pendingEvent, type PendingEvent } from './pending-event';
import { type Slug } from './slug';
import {
  DISPLAY_NAME_MAX,
  DISPLAY_NAME_MIN,
  GSTIN_PATTERN,
  HEX_COLOR_PATTERN,
  MAX_CATEGORY_KEYS,
  PAN_PATTERN,
  STATE_CODE_PATTERN,
  STORY_MAX,
  invalid,
  optionalPattern,
  requireLength,
} from './validation';

/** Business contact details shown on the storefront. */
export interface OrganizationContact {
  readonly phone: string | null;
  readonly whatsapp: string | null;
  readonly email: string | null;
  readonly website: string | null;
  readonly socialLinks: Readonly<Record<string, string>>;
}

/** Every key optional and explicitly `undefined`-able, matching what Zod `.partial()` produces. */
export type OrganizationContactPatch = {
  readonly [K in keyof OrganizationContact]?: OrganizationContact[K] | undefined;
};

export const EMPTY_CONTACT: OrganizationContact = {
  phone: null,
  whatsapp: null,
  email: null,
  website: null,
  socialLinks: {},
};

export interface OrganizationProps {
  readonly id: OrganizationId;
  readonly slug: string;
  readonly displayName: string;
  readonly legalName: string;
  readonly status: OrganizationStatus;
  readonly planCode: string;
  readonly businessType: string;
  readonly categoryKeys: readonly string[];
  readonly story: string | null;
  readonly gstin: string | null;
  readonly pan: string | null;
  readonly stateCode: string | null;
  readonly timezone: string;
  readonly currency: string;
  readonly locale: string;
  readonly fiscalYearStartMonth: number;
  readonly logoFileId: string | null;
  readonly brandColor: string | null;
  readonly contact: OrganizationContact;
  readonly verifiedAt: Date | null;
  readonly ownerUserId: UserId;
  readonly closureRequestedAt: Date | null;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** Editable profile fields; every key is optional so callers send only what changed. */
export interface OrganizationProfilePatch {
  readonly displayName?: string | undefined;
  readonly legalName?: string | undefined;
  readonly businessType?: string | undefined;
  readonly categoryKeys?: readonly string[] | undefined;
  readonly story?: string | null | undefined;
  readonly logoFileId?: string | null | undefined;
  readonly brandColor?: string | null | undefined;
  readonly contact?: OrganizationContactPatch | undefined;
}

export interface NewOrganization {
  readonly id: OrganizationId;
  readonly slug: Slug;
  readonly displayName: string;
  readonly legalName: string;
  readonly planCode: string;
  readonly businessType: string;
  readonly categoryKeys: readonly string[];
  readonly timezone: string;
  readonly stateCode: string | null;
  readonly ownerUserId: UserId;
  readonly now: Date;
}

/**
 * The tenant. Owns its profile and status; settings, branches, roles and members are separate
 * aggregates keyed by `organizationId` so they can change independently under concurrency.
 */
export class Organization {
  private readonly events = new EventCollector();

  private constructor(private state: OrganizationProps) {}

  /** Builds a brand-new organization (status `onboarding`) and records `OrganizationCreated`. */
  static create(input: NewOrganization): Result<Organization, DomainError> {
    const displayName = requireLength(
      'displayName',
      input.displayName,
      DISPLAY_NAME_MIN,
      DISPLAY_NAME_MAX,
    );
    if (!displayName.ok) return displayName;
    const legalName = requireLength('legalName', input.legalName, 1, 200);
    if (!legalName.ok) return legalName;
    const stateCode = optionalPattern(
      'stateCode',
      input.stateCode,
      STATE_CODE_PATTERN,
      'two digits',
    );
    if (!stateCode.ok) return stateCode;
    const categories = validateCategoryKeys(input.categoryKeys);
    if (!categories.ok) return categories;
    const org = new Organization({
      id: input.id,
      slug: input.slug.value,
      displayName: displayName.value,
      legalName: legalName.value,
      status: 'onboarding',
      planCode: input.planCode,
      businessType: input.businessType,
      categoryKeys: categories.value,
      story: null,
      gstin: null,
      pan: null,
      stateCode: stateCode.value,
      timezone: input.timezone,
      currency: 'INR',
      locale: 'en-IN',
      fiscalYearStartMonth: 4,
      logoFileId: null,
      brandColor: null,
      contact: EMPTY_CONTACT,
      verifiedAt: null,
      ownerUserId: input.ownerUserId,
      closureRequestedAt: null,
      version: 1,
      createdAt: input.now,
      updatedAt: input.now,
    });
    org.events.record(
      pendingEvent('OrganizationCreated', {
        organizationId: org.state.id,
        name: org.state.displayName,
        slug: org.state.slug,
        planCode: org.state.planCode,
        ownerUserId: org.state.ownerUserId,
        categoryKeys: [...org.state.categoryKeys],
      }),
    );
    return ok(org);
  }

  /** Rebuilds an organization from persisted state (no events). */
  static rehydrate(props: OrganizationProps): Organization {
    return new Organization(props);
  }

  get props(): OrganizationProps {
    return this.state;
  }

  get id(): OrganizationId {
    return this.state.id;
  }

  get status(): OrganizationStatus {
    return this.state.status;
  }

  get version(): number {
    return this.state.version;
  }

  get isVerified(): boolean {
    return this.state.verifiedAt !== null;
  }

  get isClosed(): boolean {
    return this.state.status === 'closed';
  }

  pullEvents(): PendingEvent[] {
    return this.events.pull();
  }

  updateProfile(patch: OrganizationProfilePatch): Result<void, DomainError> {
    if (this.isClosed) return err(OrganizationErrors.OrganizationClosed());
    const displayName =
      patch.displayName === undefined
        ? ok(this.state.displayName)
        : requireLength('displayName', patch.displayName, DISPLAY_NAME_MIN, DISPLAY_NAME_MAX);
    if (!displayName.ok) return displayName;
    const legalName =
      patch.legalName === undefined
        ? ok(this.state.legalName)
        : requireLength('legalName', patch.legalName, 1, 200);
    if (!legalName.ok) return legalName;
    const categories =
      patch.categoryKeys === undefined
        ? ok(this.state.categoryKeys)
        : validateCategoryKeys(patch.categoryKeys);
    if (!categories.ok) return categories;
    const story = patch.story === undefined ? this.state.story : patch.story;
    if (story !== null && story.length > STORY_MAX) {
      return err(invalid('story', `must be at most ${STORY_MAX} characters`));
    }
    const brandColor = patch.brandColor === undefined ? this.state.brandColor : patch.brandColor;
    if (brandColor !== null && !HEX_COLOR_PATTERN.test(brandColor)) {
      return err(invalid('brandColor', 'must be a #rrggbb colour'));
    }
    const businessType =
      patch.businessType === undefined
        ? ok(this.state.businessType)
        : requireLength('businessType', patch.businessType, 2, 40);
    if (!businessType.ok) return businessType;
    this.state = {
      ...this.state,
      displayName: displayName.value,
      legalName: legalName.value,
      businessType: businessType.value,
      categoryKeys: categories.value,
      story,
      brandColor,
      logoFileId: patch.logoFileId === undefined ? this.state.logoFileId : patch.logoFileId,
      contact: mergeContact(this.state.contact, patch.contact ?? {}),
    };
    return ok();
  }

  /**
   * Tax identifiers live in settings; this keeps the organization row in sync (write-through).
   * TODO(later-gstin-verification): format checks only; verification against the GST portal is a
   * designed-later adapter (SPEC: "verified later through an adapter").
   */
  applyTaxDetails(input: {
    gstin: string | null;
    pan: string | null;
    stateCode: string | null;
  }): Result<void, DomainError> {
    const gstin = optionalPattern('gstin', input.gstin, GSTIN_PATTERN, 'invalid GSTIN');
    if (!gstin.ok) return gstin;
    const pan = optionalPattern('pan', input.pan, PAN_PATTERN, 'invalid PAN');
    if (!pan.ok) return pan;
    const stateCode = optionalPattern(
      'stateCode',
      input.stateCode,
      STATE_CODE_PATTERN,
      'two digits',
    );
    if (!stateCode.ok) return stateCode;
    this.state = { ...this.state, gstin: gstin.value, pan: pan.value, stateCode: stateCode.value };
    return ok();
  }

  applyLocale(input: { currency: string; locale: string; timezone: string }): void {
    this.state = { ...this.state, ...input };
  }

  applyFiscalYearStart(startMonth: number): void {
    this.state = { ...this.state, fiscalYearStartMonth: startMonth };
  }

  activate(): Result<void, DomainError> {
    return this.move('activate');
  }

  suspend(): Result<void, DomainError> {
    return this.move('suspend');
  }

  reactivate(): Result<void, DomainError> {
    return this.move('reactivate');
  }

  close(at: Date): Result<void, DomainError> {
    const moved = this.move('close');
    if (!moved.ok) return moved;
    this.state = { ...this.state, closureRequestedAt: this.state.closureRequestedAt ?? at };
    return ok();
  }

  markVerified(at: Date): void {
    this.state = { ...this.state, verifiedAt: at };
  }

  changePlan(planCode: string): void {
    this.state = { ...this.state, planCode };
  }

  private move(event: Parameters<typeof organizationStatusMachine.transition>[1]) {
    const next = organizationStatusMachine.transition(this.state.status, event);
    if (!next.ok) return next;
    this.state = { ...this.state, status: next.value };
    return ok();
  }
}

export function validateCategoryKeys(keys: readonly string[]): Result<string[], DomainError> {
  const unique = [...new Set(keys.map((k) => k.trim()).filter((k) => k.length > 0))];
  if (unique.length > MAX_CATEGORY_KEYS) {
    return err(invalid('categoryKeys', `at most ${MAX_CATEGORY_KEYS} categories`));
  }
  return all(unique.map((k) => requireLength('categoryKeys', k, 1, 60)));
}

/** Keys left `undefined` keep their current value; `null` clears them. */
function mergeContact(
  current: OrganizationContact,
  patch: OrganizationContactPatch,
): OrganizationContact {
  return {
    phone: patch.phone === undefined ? current.phone : patch.phone,
    whatsapp: patch.whatsapp === undefined ? current.whatsapp : patch.whatsapp,
    email: patch.email === undefined ? current.email : patch.email,
    website: patch.website === undefined ? current.website : patch.website,
    socialLinks: patch.socialLinks === undefined ? current.socialLinks : { ...patch.socialLinks },
  };
}

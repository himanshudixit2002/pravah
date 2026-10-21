import {
  err,
  ok,
  type BranchId,
  type DomainError,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';
import { OrganizationErrors } from './errors';
import { EventCollector, pendingEvent, type PendingEvent } from './pending-event';
import {
  BRANCH_CODE_PATTERN,
  GSTIN_PATTERN,
  ISO_DATE_PATTERN,
  TIME_PATTERN,
  WEEKDAYS,
  type Weekday,
  invalid,
  optionalPattern,
  requireLength,
} from './validation';

export interface Address {
  readonly line1: string | null;
  readonly line2: string | null;
  readonly city: string | null;
  readonly state: string | null;
  readonly stateCode: string | null;
  readonly postalCode: string | null;
  readonly country: string;
}

export const EMPTY_ADDRESS: Address = {
  line1: null,
  line2: null,
  city: null,
  state: null,
  stateCode: null,
  postalCode: null,
  country: 'IN',
};

export interface TimeRange {
  /** `HH:MM`, 24-hour clock in the organization timezone. */
  readonly open: string;
  readonly close: string;
}

export interface OpeningHours {
  readonly weekly: Readonly<Partial<Record<Weekday, readonly TimeRange[]>>>;
  /** ISO dates on which the branch is closed. */
  readonly holidays: readonly string[];
}

export const EMPTY_OPENING_HOURS: OpeningHours = { weekly: {}, holidays: [] };

export interface BranchProps {
  readonly id: BranchId;
  readonly organizationId: OrganizationId;
  readonly name: string;
  readonly code: string;
  readonly isDefault: boolean;
  readonly isActive: boolean;
  readonly address: Address;
  readonly latitude: number | null;
  readonly longitude: number | null;
  readonly phone: string | null;
  readonly email: string | null;
  readonly openingHours: OpeningHours;
  readonly gstin: string | null;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly deletedAt: Date | null;
}

export interface BranchPatch {
  readonly name?: string | undefined;
  readonly address?: Address | undefined;
  readonly latitude?: number | null | undefined;
  readonly longitude?: number | null | undefined;
  readonly phone?: string | null | undefined;
  readonly email?: string | null | undefined;
  readonly openingHours?: OpeningHours | undefined;
  readonly gstin?: string | null | undefined;
}

export interface NewBranch {
  readonly id: BranchId;
  readonly organizationId: OrganizationId;
  readonly name: string;
  readonly code: string;
  readonly isDefault?: boolean | undefined;
  readonly address?: Address | undefined;
  readonly latitude?: number | null | undefined;
  readonly longitude?: number | null | undefined;
  readonly phone?: string | null | undefined;
  readonly email?: string | null | undefined;
  readonly openingHours?: OpeningHours | undefined;
  readonly gstin?: string | null | undefined;
  readonly now: Date;
}

/** A physical or logical location of an organization. The default branch can never be deactivated. */
export class Branch {
  private readonly events = new EventCollector();

  private constructor(private state: BranchProps) {}

  static create(input: NewBranch): Result<Branch, DomainError> {
    const name = requireLength('name', input.name, 1, 120);
    if (!name.ok) return name;
    const code = input.code.trim().toUpperCase();
    if (!BRANCH_CODE_PATTERN.test(code)) {
      return err(invalid('code', 'use 1-20 letters, digits, hyphens or underscores'));
    }
    const gstin = optionalPattern('gstin', input.gstin, GSTIN_PATTERN, 'invalid GSTIN');
    if (!gstin.ok) return gstin;
    const hours = validateOpeningHours(input.openingHours ?? EMPTY_OPENING_HOURS);
    if (!hours.ok) return hours;
    const coords = validateCoordinates(input.latitude ?? null, input.longitude ?? null);
    if (!coords.ok) return coords;
    const branch = new Branch({
      id: input.id,
      organizationId: input.organizationId,
      name: name.value,
      code,
      isDefault: input.isDefault ?? false,
      isActive: true,
      address: input.address ?? EMPTY_ADDRESS,
      latitude: coords.value.latitude,
      longitude: coords.value.longitude,
      phone: input.phone ?? null,
      email: input.email ?? null,
      openingHours: hours.value,
      gstin: gstin.value,
      version: 1,
      createdAt: input.now,
      updatedAt: input.now,
      deletedAt: null,
    });
    branch.events.record(
      pendingEvent('BranchCreated', {
        organizationId: branch.state.organizationId,
        branchId: branch.state.id,
        name: branch.state.name,
        isDefault: branch.state.isDefault,
      }),
    );
    return ok(branch);
  }

  static rehydrate(props: BranchProps): Branch {
    return new Branch(props);
  }

  get props(): BranchProps {
    return this.state;
  }

  get id(): BranchId {
    return this.state.id;
  }

  get isActive(): boolean {
    return this.state.isActive;
  }

  pullEvents(): PendingEvent[] {
    return this.events.pull();
  }

  update(patch: BranchPatch): Result<void, DomainError> {
    const name =
      patch.name === undefined ? ok(this.state.name) : requireLength('name', patch.name, 1, 120);
    if (!name.ok) return name;
    const gstin =
      patch.gstin === undefined
        ? ok(this.state.gstin)
        : optionalPattern('gstin', patch.gstin, GSTIN_PATTERN, 'invalid GSTIN');
    if (!gstin.ok) return gstin;
    const hours =
      patch.openingHours === undefined
        ? ok(this.state.openingHours)
        : validateOpeningHours(patch.openingHours);
    if (!hours.ok) return hours;
    const coords = validateCoordinates(
      patch.latitude === undefined ? this.state.latitude : patch.latitude,
      patch.longitude === undefined ? this.state.longitude : patch.longitude,
    );
    if (!coords.ok) return coords;
    this.state = {
      ...this.state,
      name: name.value,
      gstin: gstin.value,
      openingHours: hours.value,
      latitude: coords.value.latitude,
      longitude: coords.value.longitude,
      address: patch.address ?? this.state.address,
      phone: patch.phone === undefined ? this.state.phone : patch.phone,
      email: patch.email === undefined ? this.state.email : patch.email,
    };
    return ok();
  }

  deactivate(): Result<void, DomainError> {
    if (this.state.isDefault) return err(OrganizationErrors.DefaultBranchRequired());
    if (!this.state.isActive) return err(invalid('branch', 'already inactive'));
    this.state = { ...this.state, isActive: false };
    return ok();
  }

  reactivate(): Result<void, DomainError> {
    if (this.state.isActive) return err(invalid('branch', 'already active'));
    this.state = { ...this.state, isActive: true };
    return ok();
  }
}

export function validateOpeningHours(hours: OpeningHours): Result<OpeningHours, DomainError> {
  for (const day of Object.keys(hours.weekly)) {
    if (!WEEKDAYS.includes(day as Weekday))
      return err(invalid('openingHours', `unknown day ${day}`));
    for (const range of hours.weekly[day as Weekday] ?? []) {
      if (!TIME_PATTERN.test(range.open) || !TIME_PATTERN.test(range.close)) {
        return err(invalid('openingHours', 'times must be HH:MM'));
      }
      if (range.open >= range.close)
        return err(invalid('openingHours', 'open must be before close'));
    }
  }
  for (const holiday of hours.holidays) {
    if (!ISO_DATE_PATTERN.test(holiday))
      return err(invalid('openingHours', 'holidays must be ISO dates'));
  }
  return ok(hours);
}

function validateCoordinates(
  latitude: number | null,
  longitude: number | null,
): Result<{ latitude: number | null; longitude: number | null }, DomainError> {
  if ((latitude === null) !== (longitude === null)) {
    return err(invalid('location', 'latitude and longitude go together'));
  }
  if (latitude !== null && (latitude < -90 || latitude > 90)) {
    return err(invalid('latitude', 'must be between -90 and 90'));
  }
  if (longitude !== null && (longitude < -180 || longitude > 180)) {
    return err(invalid('longitude', 'must be between -180 and 180'));
  }
  return ok({ latitude, longitude });
}

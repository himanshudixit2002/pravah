import { CustomerCreated, CustomerLinked, type EventEnvelope } from '@pravah/events';
import {
  CommonErrors,
  err,
  ok,
  type CustomerId,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { type Contact } from './contact';
import { CustomerErrors } from './errors';
import {
  mergeConsent,
  normalizeTags,
  validateProfile,
  type CustomerProfileInput,
  type CustomerProfilePatch,
  type NormalizedProfile,
} from './profile';
import { transition } from './state-machine';
import {
  NOTE_MAX_LENGTH,
  NOTES_MAX_LENGTH,
  type ConsentPatch,
  type CustomerSource,
  type CustomerStatus,
  type LinkVia,
} from './types';

export interface CustomerProps extends NormalizedProfile {
  readonly id: CustomerId;
  readonly organizationId: OrganizationId;
  /** Set once a platform user verified this phone or email. */
  readonly userId: UserId | null;
  readonly linkedAt: Date | null;
  readonly mergedIntoId: CustomerId | null;
  readonly source: CustomerSource;
  readonly status: CustomerStatus;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly createdBy: UserId | null;
  readonly deletedAt: Date | null;
}

export interface CreateCustomerInput extends CustomerProfileInput {
  readonly id: CustomerId;
  readonly organizationId: OrganizationId;
  readonly source: CustomerSource;
  readonly actorId: UserId | null;
  readonly now: Date;
  /** Id of the `CustomerCreated` event this creation raises. */
  readonly eventId: string;
  readonly correlationId?: string | undefined;
}

export interface LinkMeta {
  readonly eventId: string;
  readonly correlationId?: string | undefined;
}

/**
 * A business's record of one customer. Identity is the organization plus a normalised phone and/or
 * email; the same person is a different `Customer` in every business they buy from, and `userId` ties
 * those rows to one platform account once the contact is verified.
 */
export class Customer {
  private props: CustomerProps;
  private readonly events: EventEnvelope[] = [];

  private constructor(props: CustomerProps) {
    this.props = props;
  }

  static create(input: CreateCustomerInput): Result<Customer> {
    const profile = validateProfile(input);
    if (!profile.ok) return profile;
    const customer = new Customer({
      ...profile.value,
      id: input.id,
      organizationId: input.organizationId,
      userId: null,
      linkedAt: null,
      mergedIntoId: null,
      source: input.source,
      status: 'active',
      version: 1,
      createdAt: input.now,
      updatedAt: input.now,
      createdBy: input.actorId,
      deletedAt: null,
    });
    customer.events.push(
      CustomerCreated.create(
        { organizationId: input.organizationId, customerId: input.id, source: input.source },
        {
          id: input.eventId,
          occurredAt: input.now,
          organizationId: input.organizationId,
          actorId: input.actorId,
          ...(input.correlationId === undefined ? {} : { correlationId: input.correlationId }),
        },
      ),
    );
    return ok(customer);
  }

  /** Rebuilds a customer from persisted state without validation. */
  static rehydrate(props: CustomerProps): Customer {
    return new Customer({ ...props, tags: [...props.tags] });
  }

  get id(): CustomerId {
    return this.props.id;
  }

  get organizationId(): OrganizationId {
    return this.props.organizationId;
  }

  get version(): number {
    return this.props.version;
  }

  get status(): CustomerStatus {
    return this.props.status;
  }

  get userId(): UserId | null {
    return this.props.userId;
  }

  isActive(): boolean {
    return this.props.status === 'active' && this.props.deletedAt === null;
  }

  snapshot(): CustomerProps {
    return { ...this.props, tags: [...this.props.tags] };
  }

  profile(): NormalizedProfile {
    const p = this.props;
    return {
      displayName: p.displayName,
      phone: p.phone,
      email: p.email,
      gstin: p.gstin,
      isB2b: p.isB2b,
      birthday: p.birthday,
      tags: [...p.tags],
      notes: p.notes,
      consent: p.consent,
    };
  }

  /** The contacts a platform user could verify to link this row. */
  contacts(): readonly Contact[] {
    const out: Contact[] = [];
    if (this.props.phone !== null) out.push({ type: 'phone', value: this.props.phone });
    if (this.props.email !== null) out.push({ type: 'email', value: this.props.email });
    return out;
  }

  /** Replaces editable fields; omitted fields keep their value. */
  update(patch: CustomerProfilePatch, now: Date): Result<void> {
    const active = this.requireActive();
    if (!active.ok) return active;
    const profile = validateProfile(
      { ...patch, displayName: patch.displayName ?? this.props.displayName },
      this.profile(),
    );
    if (!profile.ok) return profile;
    this.props = { ...this.props, ...profile.value, updatedAt: now };
    return ok();
  }

  addTags(tags: readonly string[], now: Date): Result<void> {
    const active = this.requireActive();
    if (!active.ok) return active;
    const merged = normalizeTags([...this.props.tags, ...tags]);
    if (!merged.ok) return merged;
    this.props = { ...this.props, tags: merged.value, updatedAt: now };
    return ok();
  }

  removeTags(tags: readonly string[], now: Date): Result<void> {
    const active = this.requireActive();
    if (!active.ok) return active;
    const removing = normalizeTags(tags);
    if (!removing.ok) return removing;
    const drop = new Set(removing.value);
    this.props = {
      ...this.props,
      tags: this.props.tags.filter((t) => !drop.has(t)),
      updatedAt: now,
    };
    return ok();
  }

  /** Appends a dated line to the free-text notes. */
  appendNote(text: string, now: Date): Result<void> {
    const active = this.requireActive();
    if (!active.ok) return active;
    const note = text.trim().replace(/\s+/g, ' ');
    if (note.length === 0 || note.length > NOTE_MAX_LENGTH) {
      return err(
        CommonErrors.ValidationFailed({
          field: 'note',
          reason: `1 to ${NOTE_MAX_LENGTH} characters`,
        }),
      );
    }
    const line = `[${now.toISOString().slice(0, 10)}] ${note}`;
    const notes = this.props.notes === null ? line : `${this.props.notes}\n${line}`;
    if (notes.length > NOTES_MAX_LENGTH) {
      return err(CommonErrors.ValidationFailed({ field: 'notes', reason: 'notes are full' }));
    }
    this.props = { ...this.props, notes, updatedAt: now };
    return ok();
  }

  setConsent(consent: ConsentPatch, now: Date): Result<void> {
    const active = this.requireActive();
    if (!active.ok) return active;
    this.props = {
      ...this.props,
      consent: mergeConsent(this.props.consent, consent),
      updatedAt: now,
    };
    return ok();
  }

  /**
   * Ties the row to a platform account after the contact was verified. Linking the same user twice is a
   * no-op; a row already linked to someone else stays with them.
   */
  link(userId: UserId, via: LinkVia, now: Date, meta: LinkMeta): Result<void> {
    const active = this.requireActive();
    if (!active.ok) return active;
    if (this.props.userId === userId) return ok();
    if (this.props.userId !== null) {
      return err(CustomerErrors.AlreadyLinked({ customerId: this.props.id }));
    }
    this.props = { ...this.props, userId, linkedAt: now, updatedAt: now };
    this.events.push(
      CustomerLinked.create(
        {
          organizationId: this.props.organizationId,
          customerId: this.props.id,
          userId,
          via,
          linkedAt: now.toISOString(),
        },
        {
          id: meta.eventId,
          occurredAt: now,
          organizationId: this.props.organizationId,
          actorId: userId,
          ...(meta.correlationId === undefined ? {} : { correlationId: meta.correlationId }),
        },
      ),
    );
    return ok();
  }

  /** `active -> merged`: the row is soft-deleted and points at the survivor. */
  markMerged(survivorId: CustomerId, now: Date): Result<void> {
    const next = transition(this.props.status, 'merge');
    if (!next.ok) return next;
    this.props = {
      ...this.props,
      status: next.value,
      mergedIntoId: survivorId,
      deletedAt: now,
      updatedAt: now,
    };
    return ok();
  }

  /** `active -> deleted`: soft delete; the row stays for invoices that reference it. */
  markDeleted(now: Date): Result<void> {
    const next = transition(this.props.status, 'delete');
    if (!next.ok) return next;
    this.props = { ...this.props, status: next.value, deletedAt: now, updatedAt: now };
    return ok();
  }

  /** Applies the field patch a merge computed for the survivor. */
  applyMergePatch(profile: NormalizedProfile, now: Date): Result<void> {
    const active = this.requireActive();
    if (!active.ok) return active;
    this.props = { ...this.props, ...profile, updatedAt: now };
    return ok();
  }

  /** Domain events raised since the last pull; the unit of work publishes them. */
  pullEvents(): EventEnvelope[] {
    return this.events.splice(0, this.events.length);
  }

  private requireActive(): Result<void> {
    return this.isActive() ? ok() : err(CustomerErrors.NotActive({ customerId: this.props.id }));
  }
}

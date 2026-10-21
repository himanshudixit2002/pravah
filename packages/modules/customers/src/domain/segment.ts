import {
  CommonErrors,
  err,
  ok,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { CustomerErrors } from './errors';
import { validateSegmentConditions, type SegmentConditions } from './segment-dsl';
import { type SegmentId } from './types';

export const SEGMENT_NAME_MAX_LENGTH = 80;

export interface SegmentProps {
  readonly id: SegmentId;
  readonly organizationId: OrganizationId;
  /** Stable slug other modules (rewards, notifications) reference: derived from the name at creation. */
  readonly key: string;
  readonly name: string;
  readonly conditions: SegmentConditions;
  readonly isSystem: boolean;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly createdBy: UserId | null;
  readonly deletedAt: Date | null;
}

export interface CreateSegmentInput {
  readonly id: SegmentId;
  readonly organizationId: OrganizationId;
  readonly name: string;
  readonly conditions: unknown;
  readonly isSystem?: boolean | undefined;
  readonly actorId: UserId | null;
  readonly now: Date;
}

/** "Spent over ₹10,000" -> "spent-over-10-000"; non-ASCII names fall back to "segment". */
export function slugifySegmentKey(name: string): string {
  const slug = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
  return slug.length === 0 ? 'segment' : slug;
}

function validateName(raw: string): Result<string> {
  const name = raw.trim().replace(/\s+/g, ' ');
  if (name.length === 0 || name.length > SEGMENT_NAME_MAX_LENGTH) {
    return err(
      CommonErrors.ValidationFailed({
        field: 'name',
        reason: `required, at most ${SEGMENT_NAME_MAX_LENGTH} characters`,
      }),
    );
  }
  return ok(name);
}

/** A named, rule-based group of customers. Membership is computed, never stored. */
export class Segment {
  private props: SegmentProps;

  private constructor(props: SegmentProps) {
    this.props = props;
  }

  static create(input: CreateSegmentInput): Result<Segment> {
    const name = validateName(input.name);
    if (!name.ok) return name;
    const conditions = validateSegmentConditions(input.conditions);
    if (!conditions.ok) return conditions;
    return ok(
      new Segment({
        id: input.id,
        organizationId: input.organizationId,
        key: slugifySegmentKey(name.value),
        name: name.value,
        conditions: conditions.value,
        isSystem: input.isSystem ?? false,
        version: 1,
        createdAt: input.now,
        updatedAt: input.now,
        createdBy: input.actorId,
        deletedAt: null,
      }),
    );
  }

  static rehydrate(props: SegmentProps): Segment {
    return new Segment(props);
  }

  get id(): SegmentId {
    return this.props.id;
  }

  get organizationId(): OrganizationId {
    return this.props.organizationId;
  }

  get version(): number {
    return this.props.version;
  }

  get key(): string {
    return this.props.key;
  }

  get conditions(): SegmentConditions {
    return this.props.conditions;
  }

  snapshot(): SegmentProps {
    return this.props;
  }

  /** System segments ship with the product and are read-only; the key never changes once referenced. */
  update(patch: { name?: string | undefined; conditions?: unknown }, now: Date): Result<void> {
    if (this.props.isSystem)
      return err(CustomerErrors.SegmentReadOnly({ segmentId: this.props.id }));
    if (this.props.deletedAt !== null) {
      return err(CustomerErrors.SegmentNotFound({ segmentId: this.props.id }));
    }
    let name = this.props.name;
    if (patch.name !== undefined) {
      const validated = validateName(patch.name);
      if (!validated.ok) return validated;
      name = validated.value;
    }
    let conditions = this.props.conditions;
    if (patch.conditions !== undefined) {
      const validated = validateSegmentConditions(patch.conditions);
      if (!validated.ok) return validated;
      conditions = validated.value;
    }
    this.props = { ...this.props, name, conditions, updatedAt: now };
    return ok();
  }

  markDeleted(now: Date): Result<void> {
    if (this.props.isSystem)
      return err(CustomerErrors.SegmentReadOnly({ segmentId: this.props.id }));
    this.props = { ...this.props, deletedAt: now, updatedAt: now };
    return ok();
  }
}

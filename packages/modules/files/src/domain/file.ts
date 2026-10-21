import { FileUploaded } from '@pravah/events';
import { type EventEnvelope } from '@pravah/events';
import {
  CommonErrors,
  err,
  ok,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { FileErrors } from './errors';
import { transition } from './state-machine';
import {
  OWNER_ID_MAX_LENGTH,
  OWNER_TYPE_ORGANIZATION,
  OWNER_TYPE_PATTERN,
  OWNER_TYPE_USER,
  type FileId,
  type FilePurpose,
  type FileStatus,
  type FileVisibility,
  type ObjectRef,
  type StorageBucket,
} from './types';
import { kindOf, type UploadSpec } from './upload-policy';

export interface StoredFileProps {
  readonly id: FileId;
  readonly organizationId: OrganizationId | null;
  readonly ownerUserId: UserId | null;
  readonly bucket: StorageBucket;
  readonly path: string;
  readonly contentType: string;
  readonly sizeBytes: number;
  readonly width: number | null;
  readonly height: number | null;
  readonly visibility: FileVisibility;
  readonly purpose: FilePurpose;
  readonly status: FileStatus;
  readonly ownerType: string;
  readonly ownerId: string;
  readonly checksum: string | null;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly createdBy: UserId | null;
  readonly deletedAt: Date | null;
}

export interface CreateFileInput {
  readonly id: FileId;
  readonly spec: UploadSpec;
  readonly path: string;
  readonly organizationId: OrganizationId | null;
  readonly ownerUserId: UserId | null;
  readonly declaredSizeBytes: number;
  readonly owner?: OwnerRef | undefined;
  readonly actorId: UserId | null;
  readonly now: Date;
}

export interface OwnerRef {
  readonly ownerType: string;
  readonly ownerId: string;
}

export interface FinalizeInput {
  readonly sizeBytes: number;
  readonly width?: number | null | undefined;
  readonly height?: number | null | undefined;
  readonly checksum?: string | null | undefined;
}

export interface FinalizeMeta {
  readonly eventId: string;
  readonly occurredAt: Date;
  readonly actorId: UserId | null;
  readonly correlationId: string;
}

export function validateOwnerRef(owner: OwnerRef): Result<OwnerRef> {
  if (!OWNER_TYPE_PATTERN.test(owner.ownerType)) {
    return err(FileErrors.InvalidOwner({ ownerType: owner.ownerType }));
  }
  const ownerId = owner.ownerId.trim();
  if (ownerId.length === 0 || ownerId.length > OWNER_ID_MAX_LENGTH) {
    return err(FileErrors.InvalidOwner({ ownerId: owner.ownerId }));
  }
  return ok({ ownerType: owner.ownerType, ownerId });
}

/**
 * A file row: an upload intent (`pending`) that becomes `ready` once the bytes are confirmed, and is
 * soft-deleted until the purge job removes it. Every file has an owner; by default the organization or
 * the user that uploaded it, and other modules attach it to their own entities later.
 */
export class StoredFile {
  private props: StoredFileProps;
  private readonly events: EventEnvelope[] = [];

  private constructor(props: StoredFileProps) {
    this.props = props;
  }

  /** A pending row for a validated upload intent. */
  static create(input: CreateFileInput): Result<StoredFile> {
    if (input.spec.ownership === 'user' && input.ownerUserId === null) {
      return err(CommonErrors.ValidationFailed({ field: 'ownerUserId' }));
    }
    if (input.spec.ownership === 'organization' && input.organizationId === null) {
      return err(CommonErrors.ValidationFailed({ field: 'organizationId' }));
    }
    const defaultOwner: OwnerRef =
      input.spec.ownership === 'user'
        ? { ownerType: OWNER_TYPE_USER, ownerId: input.ownerUserId ?? '' }
        : { ownerType: OWNER_TYPE_ORGANIZATION, ownerId: input.organizationId ?? '' };
    const owner = validateOwnerRef(input.owner ?? defaultOwner);
    if (!owner.ok) return owner;
    return ok(
      new StoredFile({
        id: input.id,
        organizationId: input.organizationId,
        ownerUserId: input.spec.ownership === 'user' ? input.ownerUserId : null,
        bucket: input.spec.bucket,
        path: input.path,
        contentType: input.spec.contentType,
        sizeBytes: input.declaredSizeBytes,
        width: null,
        height: null,
        visibility: input.spec.visibility,
        purpose: input.spec.purpose,
        status: 'pending',
        ownerType: owner.value.ownerType,
        ownerId: owner.value.ownerId,
        checksum: null,
        version: 1,
        createdAt: input.now,
        updatedAt: input.now,
        createdBy: input.actorId,
        deletedAt: null,
      }),
    );
  }

  /** Rebuilds a file from persisted state without validation. */
  static rehydrate(props: StoredFileProps): StoredFile {
    return new StoredFile({ ...props });
  }

  get id(): FileId {
    return this.props.id;
  }

  get status(): FileStatus {
    return this.props.status;
  }

  get organizationId(): OrganizationId | null {
    return this.props.organizationId;
  }

  get ownerUserId(): UserId | null {
    return this.props.ownerUserId;
  }

  get visibility(): FileVisibility {
    return this.props.visibility;
  }

  get purpose(): FilePurpose {
    return this.props.purpose;
  }

  get version(): number {
    return this.props.version;
  }

  get ref(): ObjectRef {
    return { bucket: this.props.bucket, path: this.props.path };
  }

  get isImage(): boolean {
    return kindOf(this.props.contentType) === 'image';
  }

  get isReady(): boolean {
    return this.props.status === 'ready';
  }

  get isPubliclyReadable(): boolean {
    return this.props.visibility === 'public' && this.props.status === 'ready';
  }

  snapshot(): StoredFileProps {
    return { ...this.props };
  }

  isOwnedBy(userId: UserId | null): boolean {
    return userId !== null && this.props.ownerUserId === userId;
  }

  belongsTo(organizationId: OrganizationId | null): boolean {
    return organizationId !== null && this.props.organizationId === organizationId;
  }

  /** `pending -> ready`; records what storage reported and raises `FileUploaded`. */
  finalize(input: FinalizeInput, meta: FinalizeMeta): Result<void> {
    const next = transition(this.props.status, 'finalize');
    if (!next.ok) return next;
    if (!Number.isInteger(input.sizeBytes) || input.sizeBytes < 0) {
      return err(CommonErrors.ValidationFailed({ field: 'sizeBytes', value: input.sizeBytes }));
    }
    const width = this.isImage ? positiveOrNull(input.width) : null;
    const height = this.isImage ? positiveOrNull(input.height) : null;
    this.props = {
      ...this.props,
      status: next.value,
      sizeBytes: input.sizeBytes,
      width,
      height,
      checksum: input.checksum ?? null,
      updatedAt: meta.occurredAt,
    };
    this.events.push(
      FileUploaded.create(
        {
          organizationId: this.props.organizationId,
          fileId: this.props.id,
          ownerType: this.props.ownerType,
          ownerId: this.props.ownerId,
          contentType: this.props.contentType,
          sizeBytes: this.props.sizeBytes,
          visibility: this.props.visibility,
        },
        {
          id: meta.eventId,
          occurredAt: meta.occurredAt,
          organizationId: this.props.organizationId,
          actorId: meta.actorId,
          correlationId: meta.correlationId,
        },
      ),
    );
    return ok();
  }

  /** Points the file at the entity that uses it (a product, an invoice, ...). */
  attachTo(owner: OwnerRef, now: Date): Result<void> {
    if (this.props.status === 'deleted') {
      return err(CommonErrors.InvalidStateTransition({ from: 'deleted', event: 'attach' }));
    }
    const validated = validateOwnerRef(owner);
    if (!validated.ok) return validated;
    this.props = {
      ...this.props,
      ownerType: validated.value.ownerType,
      ownerId: validated.value.ownerId,
      updatedAt: now,
    };
    return ok();
  }

  /** Soft delete; the bytes go when the purge job runs. */
  markDeleted(now: Date): Result<void> {
    const next = transition(this.props.status, 'delete');
    if (!next.ok) return next;
    this.props = { ...this.props, status: next.value, deletedAt: now, updatedAt: now };
    return ok();
  }

  /** Hands collected events to the unit of work and clears them. */
  pullEvents(): EventEnvelope[] {
    return this.events.splice(0, this.events.length);
  }
}

function positiveOrNull(value: number | null | undefined): number | null {
  return value !== undefined && value !== null && Number.isInteger(value) && value > 0
    ? value
    : null;
}

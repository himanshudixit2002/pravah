import {
  ok,
  type DomainError,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { defineStateMachine } from './state-machine';

export const CLOSURE_STATUSES = ['pending', 'completed', 'cancelled'] as const;
export type ClosureStatus = (typeof CLOSURE_STATUSES)[number];
export type ClosureEvent = 'complete' | 'cancel';
/** Days between the request and the scheduled closure, giving time for the export and a change of mind. */
export const CLOSURE_GRACE_DAYS = 30;

export const closureStatusMachine = defineStateMachine<ClosureStatus, ClosureEvent>({
  pending: { complete: 'completed', cancel: 'cancelled' },
  completed: {},
  cancelled: {},
});

export interface ClosureRequestProps {
  readonly id: string;
  readonly organizationId: OrganizationId;
  readonly requestedBy: UserId;
  readonly status: ClosureStatus;
  /** The data export produced before closing; set when the request completes. */
  readonly exportFileId: string | null;
  readonly scheduledFor: Date;
  readonly completedAt: Date | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface NewClosureRequest {
  readonly id: string;
  readonly organizationId: OrganizationId;
  readonly requestedBy: UserId;
  readonly now: Date;
  readonly graceDays?: number;
}

/** "Export my data and close the account." Completion flips the organization to `closed`. */
export class ClosureRequest {
  private constructor(private state: ClosureRequestProps) {}

  static create(input: NewClosureRequest): ClosureRequest {
    const days = input.graceDays ?? CLOSURE_GRACE_DAYS;
    return new ClosureRequest({
      id: input.id,
      organizationId: input.organizationId,
      requestedBy: input.requestedBy,
      status: 'pending',
      exportFileId: null,
      scheduledFor: new Date(input.now.getTime() + days * 86_400_000),
      completedAt: null,
      createdAt: input.now,
      updatedAt: input.now,
    });
  }

  static rehydrate(props: ClosureRequestProps): ClosureRequest {
    return new ClosureRequest(props);
  }

  get props(): ClosureRequestProps {
    return this.state;
  }

  get id(): string {
    return this.state.id;
  }

  get status(): ClosureStatus {
    return this.state.status;
  }

  complete(exportFileId: string, at: Date): Result<void, DomainError> {
    const next = closureStatusMachine.transition(this.state.status, 'complete');
    if (!next.ok) return next;
    this.state = { ...this.state, status: next.value, exportFileId, completedAt: at };
    return ok();
  }

  cancel(): Result<void, DomainError> {
    const next = closureStatusMachine.transition(this.state.status, 'cancel');
    if (!next.ok) return next;
    this.state = { ...this.state, status: next.value };
    return ok();
  }
}

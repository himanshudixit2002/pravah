import {
  err,
  ok,
  type DomainError,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { OrganizationErrors } from './errors';
import { EventCollector, pendingEvent, type PendingEvent } from './pending-event';
import { defineStateMachine } from './state-machine';
import { MAX_VERIFICATION_DOCUMENTS, invalid } from './validation';

export const VERIFICATION_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];
export type VerificationDecision = 'approved' | 'rejected';

export const verificationStatusMachine = defineStateMachine<
  VerificationStatus,
  VerificationDecision
>({
  pending: { approved: 'approved', rejected: 'rejected' },
  approved: {},
  rejected: {},
});

export interface VerificationRequestProps {
  readonly id: string;
  readonly organizationId: OrganizationId;
  readonly status: VerificationStatus;
  readonly documentFileIds: readonly string[];
  readonly notes: string | null;
  readonly requestedBy: UserId | null;
  readonly decidedBy: UserId | null;
  readonly decidedAt: Date | null;
  readonly reason: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface NewVerificationRequest {
  readonly id: string;
  readonly organizationId: OrganizationId;
  readonly documentFileIds: readonly string[];
  readonly notes?: string | null | undefined;
  readonly requestedBy: UserId;
  readonly now: Date;
}

/**
 * The business asks for the verified badge with uploaded documents. The platform-admin context
 * decides; this context only creates requests and reacts to the decision.
 */
export class VerificationRequest {
  private readonly events = new EventCollector();

  private constructor(private state: VerificationRequestProps) {}

  static create(input: NewVerificationRequest): Result<VerificationRequest, DomainError> {
    const files = [...new Set(input.documentFileIds)];
    if (files.length === 0) return err(OrganizationErrors.VerificationDocumentsRequired());
    if (files.length > MAX_VERIFICATION_DOCUMENTS) {
      return err(invalid('documentFileIds', `at most ${MAX_VERIFICATION_DOCUMENTS} documents`));
    }
    const request = new VerificationRequest({
      id: input.id,
      organizationId: input.organizationId,
      status: 'pending',
      documentFileIds: files,
      notes: input.notes ?? null,
      requestedBy: input.requestedBy,
      decidedBy: null,
      decidedAt: null,
      reason: null,
      createdAt: input.now,
      updatedAt: input.now,
    });
    request.events.record(
      pendingEvent('VerificationRequested', {
        organizationId: input.organizationId,
        requestId: input.id,
        requestedAt: input.now.toISOString(),
      }),
    );
    return ok(request);
  }

  static rehydrate(props: VerificationRequestProps): VerificationRequest {
    return new VerificationRequest(props);
  }

  get props(): VerificationRequestProps {
    return this.state;
  }

  get id(): string {
    return this.state.id;
  }

  get status(): VerificationStatus {
    return this.state.status;
  }

  pullEvents(): PendingEvent[] {
    return this.events.pull();
  }

  decide(
    decision: VerificationDecision,
    by: UserId,
    at: Date,
    reason: string | null,
  ): Result<void, DomainError> {
    const next = verificationStatusMachine.transition(this.state.status, decision);
    if (!next.ok) return next;
    this.state = { ...this.state, status: next.value, decidedBy: by, decidedAt: at, reason };
    return ok();
  }
}

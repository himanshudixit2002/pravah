import {
  CommonErrors,
  err,
  ok,
  type DomainError,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { validateContent, type CommercialContent, type ConversionRef } from './commercial';
import { isIsoDate, type IsoDate } from './dates';
import { SalesErrors } from './errors';
import { type QuotationId } from './ids';
import { defineStateMachine } from './state-machine';

export const QUOTATION_STATUSES = [
  'draft',
  'sent',
  'accepted',
  'rejected',
  'expired',
  'converted',
] as const;
export type QuotationStatus = (typeof QUOTATION_STATUSES)[number];
export type QuotationEvent = 'send' | 'accept' | 'reject' | 'expire' | 'convert';

/** draft → sent → accepted | rejected | expired; accepted → converted (order or invoice). */
export const quotationMachine = defineStateMachine<QuotationStatus, QuotationEvent>({
  draft: { send: 'sent' },
  sent: { accept: 'accepted', reject: 'rejected', expire: 'expired' },
  accepted: { convert: 'converted' },
  rejected: {},
  expired: {},
  converted: {},
});

export interface QuotationProps extends CommercialContent {
  readonly id: QuotationId;
  readonly organizationId: OrganizationId;
  readonly number: string | null;
  readonly fiscalYear: string | null;
  readonly status: QuotationStatus;
  readonly currency: string;
  readonly validUntil: IsoDate | null;
  readonly sentAt: Date | null;
  readonly decidedAt: Date | null;
  readonly rejectionReason: string | null;
  readonly convertedTo: ConversionRef | null;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly createdBy: UserId | null;
}

export interface NewQuotation extends CommercialContent {
  readonly id: QuotationId;
  readonly organizationId: OrganizationId;
  readonly currency: string;
  readonly validUntil: IsoDate | null;
  readonly now: Date;
  readonly actorId: UserId | null;
}

/** A priced offer to a customer; it becomes a sales order or an invoice once accepted. */
export class Quotation {
  private constructor(private props: QuotationProps) {}

  static create(input: NewQuotation): Result<Quotation, DomainError> {
    const valid = validateContent(input);
    if (!valid.ok) return valid;
    if (input.validUntil !== null && !isIsoDate(input.validUntil)) {
      return err(CommonErrors.ValidationFailed({ field: 'validUntil' }));
    }
    const { now, actorId, ...content } = input;
    return ok(
      new Quotation({
        ...content,
        number: null,
        fiscalYear: null,
        status: 'draft',
        sentAt: null,
        decidedAt: null,
        rejectionReason: null,
        convertedTo: null,
        version: 1,
        createdAt: now,
        updatedAt: now,
        createdBy: actorId,
      }),
    );
  }

  static rehydrate(props: QuotationProps): Quotation {
    return new Quotation({ ...props });
  }

  get id(): QuotationId {
    return this.props.id;
  }
  get status(): QuotationStatus {
    return this.props.status;
  }
  get version(): number {
    return this.props.version;
  }

  snapshot(): QuotationProps {
    return { ...this.props };
  }

  replace(content: CommercialContent, validUntil: IsoDate | null, now: Date): Result<void, DomainError> {
    if (this.props.status !== 'draft') return err(CommonErrors.InvalidStateTransition({ from: this.props.status, event: 'edit' }));
    const valid = validateContent(content);
    if (!valid.ok) return valid;
    this.props = { ...this.props, ...content, validUntil, updatedAt: now };
    return ok();
  }

  isExpiredOn(today: IsoDate): boolean {
    return this.props.validUntil !== null && this.props.validUntil < today;
  }

  send(number: string, fiscalYear: string, now: Date): Result<void, DomainError> {
    return this.move('send', now, { number, fiscalYear, sentAt: now });
  }

  accept(today: IsoDate, now: Date): Result<void, DomainError> {
    if (this.props.status === 'sent' && this.isExpiredOn(today)) return err(SalesErrors.QuotationExpired());
    return this.move('accept', now, { decidedAt: now });
  }

  reject(reason: string | null, now: Date): Result<void, DomainError> {
    return this.move('reject', now, { decidedAt: now, rejectionReason: reason });
  }

  /** The expiry job: a sent quotation past its validity. Returns whether it changed. */
  expire(today: IsoDate, now: Date): boolean {
    if (this.props.status !== 'sent' || !this.isExpiredOn(today)) return false;
    return this.move('expire', now, {}).ok;
  }

  markConverted(ref: ConversionRef, now: Date): Result<void, DomainError> {
    if (this.props.status === 'converted') return err(SalesErrors.AlreadyConverted({ convertedTo: this.props.convertedTo }));
    return this.move('convert', now, { convertedTo: ref });
  }

  private move(event: QuotationEvent, now: Date, patch: Partial<QuotationProps>): Result<void, DomainError> {
    const next = quotationMachine.transition(this.props.status, event);
    if (!next.ok) return next;
    this.props = { ...this.props, ...patch, status: next.value, updatedAt: now };
    return ok();
  }
}

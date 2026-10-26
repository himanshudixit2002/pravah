import {
  encodeCursor,
  ok,
  pageFromRows,
  type AsyncResult,
  type OrganizationId,
  type Page,
} from '@pravah/kernel';
import { z } from 'zod';
import { type DebitNoteProps } from '../../domain/debit-note';
import { type VendorPaymentProps } from '../../domain/payment';
import {
  type DebitNoteListQuery,
  type DebitNoteRepository,
  type DueReminder,
  type IssuedDebitNote,
  type PayablesReminderRepository,
  type PaymentListQuery,
  type RecordedPayment,
  type VendorPaymentRepository,
  type WriteMeta,
} from '../../domain/ports';
import { type DebitNoteId } from '../../domain/types';
import { call, many, one, type PurchasingClientLike } from './client';
import { newestFirst } from './document-repositories';
import {
  BillRowSchema,
  NoteRowSchema,
  PaymentRowSchema,
  notePayload,
  paymentPayload,
  toBill,
  toNote,
  toPayment,
} from './rows-bills';

export const SETTLEMENT_FUNCTIONS = {
  recordPayment: 'purchasing_record_payment',
  issueDebitNote: 'purchasing_issue_debit_note',
  remindPayablesDue: 'purchasing_remind_payables_due',
} as const;

const RecordedPaymentJson = z.object({
  payments: z.array(PaymentRowSchema),
  bills: z.array(BillRowSchema),
});
const IssuedNoteJson = z.object({ note: NoteRowSchema, bill: BillRowSchema });
const RemindersJson = z.array(
  z.object({ stage: z.enum(['due_soon', 'overdue']), bill: BillRowSchema }),
);
const NOTE_SELECT = '*, lines:debit_note_lines(*)';

/** Payments through `purchasing_record_payment` (one row and one `VendorBillPaid` per bill). */
export class SupabaseVendorPaymentRepository implements VendorPaymentRepository {
  constructor(private readonly client: PurchasingClientLike) {}

  async record(
    payments: readonly VendorPaymentProps[],
    meta: WriteMeta,
  ): AsyncResult<RecordedPayment> {
    const result = await call(
      this.client,
      SETTLEMENT_FUNCTIONS.recordPayment,
      {
        p_org: payments[0]?.organizationId ?? null,
        p_payment: paymentPayload(payments),
        p_idempotency_key: meta.idempotencyKey,
        p_correlation_id: meta.correlationId,
      },
      RecordedPaymentJson,
    );
    if (!result.ok) return result;
    return ok({
      payments: result.value.payments.map(toPayment),
      bills: result.value.bills.map(toBill),
    });
  }

  async list(query: PaymentListQuery): AsyncResult<Page<VendorPaymentProps>> {
    let builder = this.client
      .from('vendor_payments')
      .select('*')
      .eq('organization_id', query.organizationId);
    if (query.vendorId !== null) builder = builder.eq('vendor_id', query.vendorId);
    if (query.billId !== null) builder = builder.eq('bill_id', query.billId);
    const rows = await many(
      newestFirst(builder, 'paid_at', query.cursor, query.limit),
      PaymentRowSchema,
    );
    if (!rows.ok) return rows;
    const page = pageFromRows(rows.value, query.limit, (r) => encodeCursor([r.paid_at, r.id]));
    return ok({ items: page.items.map(toPayment), nextCursor: page.nextCursor });
  }
}

/** Debit notes through `purchasing_issue_debit_note` (returns leave stock via `inventory_adjust`). */
export class SupabaseDebitNoteRepository implements DebitNoteRepository {
  constructor(private readonly client: PurchasingClientLike) {}

  async issue(note: DebitNoteProps, meta: WriteMeta): AsyncResult<IssuedDebitNote> {
    const result = await call(
      this.client,
      SETTLEMENT_FUNCTIONS.issueDebitNote,
      {
        p_org: note.organizationId,
        p_note: notePayload(note),
        p_idempotency_key: meta.idempotencyKey,
        p_correlation_id: meta.correlationId,
      },
      IssuedNoteJson,
    );
    if (!result.ok) return result;
    return ok({ note: toNote(result.value.note), bill: toBill(result.value.bill) });
  }

  async findById(
    organizationId: OrganizationId,
    id: DebitNoteId,
  ): AsyncResult<DebitNoteProps | null> {
    const row = await one(
      this.client
        .from('debit_notes')
        .select(NOTE_SELECT)
        .eq('organization_id', organizationId)
        .eq('id', id)
        .maybeSingle(),
      NoteRowSchema,
    );
    return row.ok ? ok(row.value === null ? null : toNote(row.value)) : row;
  }

  async list(query: DebitNoteListQuery): AsyncResult<Page<DebitNoteProps>> {
    let builder = this.client
      .from('debit_notes')
      .select(NOTE_SELECT)
      .eq('organization_id', query.organizationId);
    if (query.billId !== null) builder = builder.eq('bill_id', query.billId);
    if (query.vendorId !== null) builder = builder.eq('vendor_id', query.vendorId);
    const rows = await many(
      newestFirst(builder, 'issued_at', query.cursor, query.limit),
      NoteRowSchema,
    );
    if (!rows.ok) return rows;
    const page = pageFromRows(rows.value, query.limit, (r) => encodeCursor([r.issued_at, r.id]));
    return ok({ items: page.items.map(toNote), nextCursor: page.nextCursor });
  }
}

/** The reminders job (service role): `purchasing_remind_payables_due`. */
export class SupabasePayablesReminderRepository implements PayablesReminderRepository {
  constructor(private readonly client: PurchasingClientLike) {}

  async remindDue(
    asOf: Date,
    dueSoonDays: number,
    limit: number,
    meta: WriteMeta,
  ): AsyncResult<readonly DueReminder[]> {
    const result = await call(
      this.client,
      SETTLEMENT_FUNCTIONS.remindPayablesDue,
      {
        p_as_of: asOf.toISOString(),
        p_due_soon_days: dueSoonDays,
        p_limit: limit,
        p_correlation_id: meta.correlationId,
      },
      RemindersJson,
    );
    return result.ok
      ? ok(result.value.map((r) => ({ stage: r.stage, bill: toBill(r.bill) })))
      : result;
  }
}

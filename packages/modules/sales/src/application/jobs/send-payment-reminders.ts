import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { localDate } from '../../domain/dates';
import { type ReminderCandidate } from '../../domain/read-models';
import { DEFAULT_REMINDER_CADENCE, reminderFor, type ReminderKind } from '../../domain/reminders';
import { type ShareChannel } from '../../domain/ports';
import { type JobReportDto } from '../../contracts/dtos';
import { JobInputSchema, type JobInput } from '../../contracts/document-inputs';
import { requireSystem } from '../access';
import { type SalesDeps } from '../deps';
import { buildQr } from '../invoice-support';
import { parseInput, workerMeta } from '../support';

const SUBJECTS: Readonly<Record<ReminderKind, string>> = {
  due_soon: 'Payment due soon',
  overdue: 'Payment overdue',
  final: 'Final payment reminder',
};

/**
 * The reminders job: flips invoices past due to overdue (`sales_mark_overdue`), then for every
 * unpaid invoice decides today's reminder from the cadence (due soon, overdue checkpoints, final;
 * at most one a day), records it once (`InvoiceOverdue` for overdue and final, which the
 * notifications module pushes) and messages the customer's recorded contact with the pay link.
 */
export class SendPaymentRemindersJob {
  constructor(
    private readonly deps: Pick<SalesDeps, 'invoices' | 'share' | 'qrSigner' | 'publicBaseUrl' | 'clock' | 'logger'>,
  ) {}

  async execute(input: JobInput, ctx: ActorContext): AsyncResult<JobReportDto & { overdueMarked: number }> {
    const allowed = requireSystem(ctx);
    if (!allowed.ok) return allowed;
    const parsed = parseInput(JobInputSchema, input);
    if (!parsed.ok) return parsed;
    const asOf = parsed.value.asOf ? new Date(parsed.value.asOf) : this.deps.clock.now();
    const meta = workerMeta(this.deps.clock, ctx.correlationId);
    const marked = await this.deps.invoices.markOverdue(asOf, meta);
    if (!marked.ok) return marked;
    const candidates = await this.deps.invoices.reminderCandidates(
      asOf,
      DEFAULT_REMINDER_CADENCE.dueSoonDaysBefore,
      parsed.value.limit,
    );
    if (!candidates.ok) return candidates;
    const failed: JobReportDto['failed'] = [];
    let sent = 0;
    for (const c of candidates.value) {
      const today = localDate(asOf, c.timezone);
      const kind = reminderFor({ dueOn: localDate(c.dueAt, c.timezone), today, sent: c.sent });
      if (kind === null) continue;
      const contact = this.contactOf(c);
      const recorded = await this.deps.invoices.recordReminder(
        { organizationId: c.organizationId, invoiceId: asId(c.invoiceId), kind, sentOn: today, channel: contact?.channel ?? null },
        meta,
      );
      if (!recorded.ok) {
        failed.push({ id: c.invoiceId, code: recorded.error.code });
        continue;
      }
      if (!recorded.value) continue;
      sent += 1;
      if (contact !== null) {
        const message = await this.message(c, kind, contact);
        if (!message.ok) failed.push({ id: c.invoiceId, code: message.error.code });
      }
    }
    return ok({ processed: candidates.value.length, succeeded: sent, failed, overdueMarked: marked.value });
  }

  private contactOf(c: ReminderCandidate): { channel: ShareChannel; to: string } | null {
    if (c.customer?.phone) return { channel: 'sms', to: c.customer.phone };
    if (c.customer?.email) return { channel: 'email', to: c.customer.email };
    return null;
  }

  private async message(
    c: ReminderCandidate,
    kind: ReminderKind,
    contact: { channel: ShareChannel; to: string },
  ): AsyncResult<void> {
    const invoice = await this.deps.invoices.findById(c.organizationId, asId(c.invoiceId));
    if (!invoice.ok) return invoice;
    if (invoice.value === null) return ok();
    const qr = await buildQr(this.deps, invoice.value);
    if (!qr.ok) return qr;
    const amount = c.outstanding.format();
    const sent = await this.deps.share.send({
      organizationId: c.organizationId,
      channel: contact.channel,
      to: contact.to,
      subject: `${SUBJECTS[kind]}: ${c.number}`,
      body: `${SUBJECTS[kind]}: ${amount} is due on invoice ${c.number}. Pay here: ${qr.value.link}`,
      link: qr.value.link,
      documentType: 'reminder',
      documentId: c.invoiceId,
    });
    if (!sent.ok) this.deps.logger.warn('sales.reminder.send_failed', { invoiceId: c.invoiceId, code: sent.error.code });
    return sent.ok ? ok() : sent;
  }
}

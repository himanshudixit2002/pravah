'use server';

import { type AsyncResult } from '@pravah/kernel';
import { refresh } from 'next/cache';
import { z } from 'zod';
import { defineAction } from '@/server/action';
import {
  ConvertToInvoiceInputSchema,
  CreateChallanInputSchema,
  DraftInvoiceInputSchema,
  IssueCreditNoteInputSchema,
  IssueInvoiceInputSchema,
  RecordPaymentInputSchema,
  ShareInvoiceInputSchema,
  UpdateDraftInvoiceInputSchema,
  VoidInvoiceInputSchema,
} from '../model/inputs';
import {
  type ChallanView,
  type CreditNoteView,
  type InvoiceView,
  type PaymentView,
} from '../model/types';
import { getSalesGateway } from './gateway';

/**
 * Server Actions of the invoice screens. Each resolves the member from the slug and calls the
 * sales module through its gateway (which checks `invoice.*` permissions; RLS checks again).
 * Until the module is wired they answer `MODULE_NOT_CONNECTED`, which the UI explains.
 */
const OrgSlug = z.string().trim().min(1).max(60);

function scoped<S extends z.ZodType>(input: S) {
  return z.object({ orgSlug: OrgSlug, input });
}

/** Writes refresh the current route so the author sees the change at once. */
async function thenRefresh<T>(result: AsyncResult<T>): AsyncResult<T> {
  const settled = await result;
  if (settled.ok) refresh();
  return settled;
}

export const createDraftInvoiceAction = defineAction(
  scoped(DraftInvoiceInputSchema),
  async ({ orgSlug, input }, { orgActor }): AsyncResult<InvoiceView> => {
    const [actor, sales] = await Promise.all([orgActor(orgSlug), getSalesGateway()]);
    return sales.createDraftInvoice(input, actor.ctx);
  },
  { name: 'sales.createDraftInvoice' },
);

export const updateDraftInvoiceAction = defineAction(
  scoped(UpdateDraftInvoiceInputSchema),
  async ({ orgSlug, input }, { orgActor }): AsyncResult<InvoiceView> => {
    const [actor, sales] = await Promise.all([orgActor(orgSlug), getSalesGateway()]);
    return thenRefresh(sales.updateDraftInvoice(input, actor.ctx));
  },
  { name: 'sales.updateDraftInvoice' },
);

export const createProformaAction = defineAction(
  scoped(DraftInvoiceInputSchema),
  async ({ orgSlug, input }, { orgActor }): AsyncResult<InvoiceView> => {
    const [actor, sales] = await Promise.all([orgActor(orgSlug), getSalesGateway()]);
    return sales.createProforma(input, actor.ctx);
  },
  { name: 'sales.createProforma' },
);

/** Issues a draft once per idempotency key: a retried request returns the first result. */
export const issueInvoiceAction = defineAction(
  scoped(IssueInvoiceInputSchema),
  async ({ orgSlug, input }, { orgActor }): AsyncResult<InvoiceView> => {
    const [actor, sales] = await Promise.all([orgActor(orgSlug), getSalesGateway()]);
    return thenRefresh(sales.issueInvoice(input, actor.ctx));
  },
  { name: 'sales.issueInvoice' },
);

export const voidInvoiceAction = defineAction(
  scoped(VoidInvoiceInputSchema),
  async ({ orgSlug, input }, { orgActor }): AsyncResult<InvoiceView> => {
    const [actor, sales] = await Promise.all([orgActor(orgSlug), getSalesGateway()]);
    return thenRefresh(sales.voidInvoice(input, actor.ctx));
  },
  { name: 'sales.voidInvoice' },
);

export const recordPaymentAction = defineAction(
  scoped(RecordPaymentInputSchema),
  async (
    { orgSlug, input },
    { orgActor },
  ): AsyncResult<{ readonly payment: PaymentView; readonly invoice: InvoiceView }> => {
    const [actor, sales] = await Promise.all([orgActor(orgSlug), getSalesGateway()]);
    return thenRefresh(sales.recordPayment(input, actor.ctx));
  },
  { name: 'sales.recordPayment' },
);

export const issueCreditNoteAction = defineAction(
  scoped(IssueCreditNoteInputSchema),
  async ({ orgSlug, input }, { orgActor }): AsyncResult<CreditNoteView> => {
    const [actor, sales] = await Promise.all([orgActor(orgSlug), getSalesGateway()]);
    return thenRefresh(sales.issueCreditNote(input, actor.ctx));
  },
  { name: 'sales.issueCreditNote' },
);

export const shareInvoiceAction = defineAction(
  scoped(ShareInvoiceInputSchema),
  async ({ orgSlug, input }, { orgActor }): AsyncResult<{ readonly messageId: string }> => {
    const [actor, sales] = await Promise.all([orgActor(orgSlug), getSalesGateway()]);
    return sales.shareInvoice(input, actor.ctx);
  },
  { name: 'sales.shareInvoice' },
);

export const convertToInvoiceAction = defineAction(
  scoped(ConvertToInvoiceInputSchema),
  async ({ orgSlug, input }, { orgActor }): AsyncResult<InvoiceView> => {
    const [actor, sales] = await Promise.all([orgActor(orgSlug), getSalesGateway()]);
    return thenRefresh(sales.convertToInvoice(input, actor.ctx));
  },
  { name: 'sales.convertToInvoice' },
);

export const createChallanAction = defineAction(
  scoped(CreateChallanInputSchema),
  async ({ orgSlug, input }, { orgActor }): AsyncResult<ChallanView> => {
    const [actor, sales] = await Promise.all([orgActor(orgSlug), getSalesGateway()]);
    return thenRefresh(sales.createChallan(input, actor.ctx));
  },
  { name: 'sales.createChallan' },
);

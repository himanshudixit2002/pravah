'use server';

import { type AsyncResult } from '@pravah/kernel';
import { refresh } from 'next/cache';
import { z } from 'zod';
import { defineAction } from '@/server/action';
import {
  CancelSalesOrderInputSchema,
  DocumentContentSchema,
  QuotationActionSchema,
  QuotationInputSchema,
  RecurringInvoiceInputSchema,
  RejectQuotationInputSchema,
  SalesOrderActionSchema,
  SetRecurringStatusInputSchema,
  UpdateQuotationInputSchema,
} from '../model/inputs';
import {
  type QuotationView,
  type RecurringInvoiceView,
  type SalesOrderView,
} from '../model/types';
import { getSalesGateway } from './gateway';

/** Server Actions of quotations, sales orders and recurring invoices (through the sales gateway). */
const OrgSlug = z.string().trim().min(1).max(60);

function scoped<S extends z.ZodType>(input: S) {
  return z.object({ orgSlug: OrgSlug, input });
}

async function thenRefresh<T>(result: AsyncResult<T>): AsyncResult<T> {
  const settled = await result;
  if (settled.ok) refresh();
  return settled;
}

export const createQuotationAction = defineAction(
  scoped(QuotationInputSchema),
  async ({ orgSlug, input }, { orgActor }): AsyncResult<QuotationView> => {
    const [actor, sales] = await Promise.all([orgActor(orgSlug), getSalesGateway()]);
    return sales.createQuotation(input, actor.ctx);
  },
  { name: 'sales.createQuotation' },
);

export const updateQuotationAction = defineAction(
  scoped(UpdateQuotationInputSchema),
  async ({ orgSlug, input }, { orgActor }): AsyncResult<QuotationView> => {
    const [actor, sales] = await Promise.all([orgActor(orgSlug), getSalesGateway()]);
    return thenRefresh(sales.updateQuotation(input, actor.ctx));
  },
  { name: 'sales.updateQuotation' },
);

const QuotationStep = z.enum(['send', 'accept']);

export const quotationStepAction = defineAction(
  z.object({ orgSlug: OrgSlug, step: QuotationStep, input: QuotationActionSchema }),
  async ({ orgSlug, step, input }, { orgActor }): AsyncResult<QuotationView> => {
    const [actor, sales] = await Promise.all([orgActor(orgSlug), getSalesGateway()]);
    const run = step === 'send' ? sales.sendQuotation : sales.acceptQuotation;
    return thenRefresh(run(input, actor.ctx));
  },
  { name: 'sales.quotationStep' },
);

export const rejectQuotationAction = defineAction(
  scoped(RejectQuotationInputSchema),
  async ({ orgSlug, input }, { orgActor }): AsyncResult<QuotationView> => {
    const [actor, sales] = await Promise.all([orgActor(orgSlug), getSalesGateway()]);
    return thenRefresh(sales.rejectQuotation(input, actor.ctx));
  },
  { name: 'sales.rejectQuotation' },
);

export const convertQuotationToOrderAction = defineAction(
  scoped(QuotationActionSchema),
  async ({ orgSlug, input }, { orgActor }): AsyncResult<SalesOrderView> => {
    const [actor, sales] = await Promise.all([orgActor(orgSlug), getSalesGateway()]);
    return thenRefresh(sales.convertQuotationToOrder(input, actor.ctx));
  },
  { name: 'sales.convertQuotationToOrder' },
);

export const createSalesOrderAction = defineAction(
  scoped(DocumentContentSchema),
  async ({ orgSlug, input }, { orgActor }): AsyncResult<SalesOrderView> => {
    const [actor, sales] = await Promise.all([orgActor(orgSlug), getSalesGateway()]);
    return sales.createSalesOrder(input, actor.ctx);
  },
  { name: 'sales.createSalesOrder' },
);

export const confirmSalesOrderAction = defineAction(
  scoped(SalesOrderActionSchema),
  async ({ orgSlug, input }, { orgActor }): AsyncResult<SalesOrderView> => {
    const [actor, sales] = await Promise.all([orgActor(orgSlug), getSalesGateway()]);
    return thenRefresh(sales.confirmSalesOrder(input, actor.ctx));
  },
  { name: 'sales.confirmSalesOrder' },
);

export const cancelSalesOrderAction = defineAction(
  scoped(CancelSalesOrderInputSchema),
  async ({ orgSlug, input }, { orgActor }): AsyncResult<SalesOrderView> => {
    const [actor, sales] = await Promise.all([orgActor(orgSlug), getSalesGateway()]);
    return thenRefresh(sales.cancelSalesOrder(input, actor.ctx));
  },
  { name: 'sales.cancelSalesOrder' },
);

export const createRecurringInvoiceAction = defineAction(
  scoped(RecurringInvoiceInputSchema),
  async ({ orgSlug, input }, { orgActor }): AsyncResult<RecurringInvoiceView> => {
    const [actor, sales] = await Promise.all([orgActor(orgSlug), getSalesGateway()]);
    return thenRefresh(sales.createRecurringInvoice(input, actor.ctx));
  },
  { name: 'sales.createRecurringInvoice' },
);

export const setRecurringStatusAction = defineAction(
  scoped(SetRecurringStatusInputSchema),
  async ({ orgSlug, input }, { orgActor }): AsyncResult<RecurringInvoiceView> => {
    const [actor, sales] = await Promise.all([orgActor(orgSlug), getSalesGateway()]);
    return thenRefresh(sales.setRecurringStatus(input, actor.ctx));
  },
  { name: 'sales.setRecurringStatus' },
);

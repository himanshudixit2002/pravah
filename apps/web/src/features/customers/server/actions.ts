'use server';

import {
  AddAddressInputSchema,
  AddNoteInputSchema,
  CreateCustomerInputSchema,
  CustomerFiltersSchema,
  MergeCustomersInputSchema,
  SEGMENT_NAME_MAX_LENGTH,
  SegmentConditionsSchema,
  TagCustomerInputSchema,
  UpdateCustomerInputSchema,
  type AddressDto,
  type CreateCustomerOutput,
  type CustomerDto,
  type CustomerListItemDto,
  type ExportDto,
  type ImportCommitDto,
  type ImportPreviewDto,
  type SegmentDto,
  type SegmentPreviewDto,
} from '@pravah/customers';
import { CommonErrors, err, ok, type AsyncResult } from '@pravah/kernel';
import { refresh } from 'next/cache';
import { z } from 'zod';
import { defineAction } from '@/server/action';

/**
 * Server Actions of the customers surface: thin wrappers that resolve the member from the slug and
 * call the customers module (which checks `customer.view` / `customer.manage` / `customer.export`;
 * RLS checks again). Pages are rendered per request, so `refresh()` shows the change at once.
 */
const OrgSlug = z.string().trim().min(1).max(60);

export const createCustomerAction = defineAction(
  z.object({ orgSlug: OrgSlug, input: CreateCustomerInputSchema }),
  async ({ orgSlug, input }, { orgActor, container }): AsyncResult<CreateCustomerOutput> => {
    const [actor, { customers }] = await Promise.all([orgActor(orgSlug), container()]);
    const created = await customers.useCases.createCustomer.execute(input, actor.ctx);
    if (created.ok) refresh();
    return created;
  },
  { name: 'customers.create' },
);

export const updateCustomerAction = defineAction(
  z.object({ orgSlug: OrgSlug, input: UpdateCustomerInputSchema }),
  async ({ orgSlug, input }, { orgActor, container }): AsyncResult<CustomerDto> => {
    const [actor, { customers }] = await Promise.all([orgActor(orgSlug), container()]);
    const updated = await customers.useCases.updateCustomer.execute(input, actor.ctx);
    if (updated.ok) refresh();
    return updated;
  },
  { name: 'customers.update' },
);

export const deleteCustomerAction = defineAction(
  z.object({ orgSlug: OrgSlug, customerId: z.uuid(), version: z.number().int().positive() }),
  async ({ orgSlug, customerId, version }, { orgActor, container }): AsyncResult<CustomerDto> => {
    const [actor, { customers }] = await Promise.all([orgActor(orgSlug), container()]);
    return customers.useCases.deleteCustomer.execute({ customerId, version }, actor.ctx);
  },
  { name: 'customers.delete' },
);

export const addAddressAction = defineAction(
  z.object({ orgSlug: OrgSlug, input: AddAddressInputSchema }),
  async ({ orgSlug, input }, { orgActor, container }): AsyncResult<AddressDto> => {
    const [actor, { customers }] = await Promise.all([orgActor(orgSlug), container()]);
    const added = await customers.useCases.addAddress.execute(input, actor.ctx);
    if (added.ok) refresh();
    return added;
  },
  { name: 'customers.addAddress' },
);

export const tagCustomerAction = defineAction(
  z.object({ orgSlug: OrgSlug, input: TagCustomerInputSchema }),
  async ({ orgSlug, input }, { orgActor, container }): AsyncResult<CustomerDto> => {
    const [actor, { customers }] = await Promise.all([orgActor(orgSlug), container()]);
    const tagged = await customers.useCases.tagCustomer.execute(input, actor.ctx);
    if (tagged.ok) refresh();
    return tagged;
  },
  { name: 'customers.tag' },
);

export const addNoteAction = defineAction(
  z.object({ orgSlug: OrgSlug, input: AddNoteInputSchema }),
  async ({ orgSlug, input }, { orgActor, container }): AsyncResult<CustomerDto> => {
    const [actor, { customers }] = await Promise.all([orgActor(orgSlug), container()]);
    const noted = await customers.useCases.addNote.execute(input, actor.ctx);
    if (noted.ok) refresh();
    return noted;
  },
  { name: 'customers.addNote' },
);

/** CSV files are read in the browser and sent as text (the module's import is text in, rows out). */
const CsvText = z.string().min(1).max(20_000_000);

export const previewImportAction = defineAction(
  z.object({ orgSlug: OrgSlug, csv: CsvText }),
  async ({ orgSlug, csv }, { orgActor, container }): AsyncResult<ImportPreviewDto> => {
    const [actor, { customers }] = await Promise.all([orgActor(orgSlug), container()]);
    const result = await customers.useCases.importCustomers.execute(
      { csv, mode: 'preview' },
      actor.ctx,
    );
    if (!result.ok) return result;
    return result.value.mode === 'preview'
      ? ok(result.value)
      : err(CommonErrors.ValidationFailed({ reason: 'expected a preview' }));
  },
  { name: 'customers.previewImport' },
);

export const commitImportAction = defineAction(
  z.object({ orgSlug: OrgSlug, csv: CsvText }),
  async ({ orgSlug, csv }, { orgActor, container }): AsyncResult<ImportCommitDto> => {
    const [actor, { customers }] = await Promise.all([orgActor(orgSlug), container()]);
    const result = await customers.useCases.importCustomers.execute(
      { csv, mode: 'commit' },
      actor.ctx,
    );
    if (!result.ok) return result;
    if (result.value.mode !== 'commit') {
      return err(CommonErrors.ValidationFailed({ reason: 'expected a commit result' }));
    }
    refresh();
    return ok(result.value);
  },
  { name: 'customers.commitImport' },
);

export const exportCustomersAction = defineAction(
  z.object({ orgSlug: OrgSlug, filters: CustomerFiltersSchema }),
  async ({ orgSlug, filters }, { orgActor, container }): AsyncResult<ExportDto> => {
    const [actor, { customers }] = await Promise.all([orgActor(orgSlug), container()]);
    return customers.useCases.exportCustomers.execute(filters, actor.ctx);
  },
  { name: 'customers.export' },
);

export const mergeCustomersAction = defineAction(
  z.object({ orgSlug: OrgSlug, input: MergeCustomersInputSchema }),
  async ({ orgSlug, input }, { orgActor, container }): AsyncResult<CustomerDto> => {
    const [actor, { customers }] = await Promise.all([orgActor(orgSlug), container()]);
    const merged = await customers.useCases.mergeCustomers.execute(input, actor.ctx);
    if (merged.ok) refresh();
    return merged;
  },
  { name: 'customers.merge' },
);

const SEGMENT_PREVIEW_SAMPLE = 8;

export const previewSegmentAction = defineAction(
  z.object({ orgSlug: OrgSlug, conditions: SegmentConditionsSchema }),
  async ({ orgSlug, conditions }, { orgActor, container }): AsyncResult<SegmentPreviewDto> => {
    const [actor, { customers }] = await Promise.all([orgActor(orgSlug), container()]);
    return customers.useCases.previewSegment.execute(
      { conditions, sampleSize: SEGMENT_PREVIEW_SAMPLE },
      actor.ctx,
    );
  },
  { name: 'customers.previewSegment' },
);

export const saveSegmentAction = defineAction(
  z.object({
    orgSlug: OrgSlug,
    segmentId: z.uuid().nullable(),
    version: z.number().int().positive().nullable(),
    name: z.string().trim().min(1).max(SEGMENT_NAME_MAX_LENGTH),
    conditions: SegmentConditionsSchema,
  }),
  async (
    { orgSlug, segmentId, version, name, conditions },
    { orgActor, container },
  ): AsyncResult<SegmentDto> => {
    const [actor, { customers }] = await Promise.all([orgActor(orgSlug), container()]);
    const saved =
      segmentId === null || version === null
        ? await customers.useCases.createSegment.execute({ name, conditions }, actor.ctx)
        : await customers.useCases.updateSegment.execute(
            { segmentId, version, name, conditions },
            actor.ctx,
          );
    if (saved.ok) refresh();
    return saved;
  },
  { name: 'customers.saveSegment' },
);

const PICKER_LIMIT = 8;

/** Type-ahead for the customer pickers (invoice editor, POS): name, phone or email. */
export const searchCustomersAction = defineAction(
  z.object({ orgSlug: OrgSlug, query: z.string().trim().min(1).max(100) }),
  async ({ orgSlug, query }, { orgActor, container }): AsyncResult<CustomerListItemDto[]> => {
    const [actor, { customers }] = await Promise.all([orgActor(orgSlug), container()]);
    const page = await customers.queries.listCustomers.execute(
      { search: query, limit: PICKER_LIMIT },
      actor.ctx,
    );
    return page.ok ? ok(page.value.items) : page;
  },
  { name: 'customers.search' },
);

/** One customer for a picker that starts with a selection (an existing draft invoice). */
export const getCustomerAction = defineAction(
  z.object({ orgSlug: OrgSlug, customerId: z.uuid() }),
  async ({ orgSlug, customerId }, { orgActor, container }): AsyncResult<CustomerDto> => {
    const [actor, { customers }] = await Promise.all([orgActor(orgSlug), container()]);
    const found = await customers.queries.getCustomer360.execute({ customerId }, actor.ctx);
    return found.ok ? ok(found.value.customer) : found;
  },
  { name: 'customers.get' },
);

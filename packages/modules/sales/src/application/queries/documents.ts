import {
  normalizePageRequest,
  ok,
  type ActorContext,
  type AsyncResult,
  type Page,
} from '@pravah/kernel';
import {
  type ChallanDto,
  type QuotationDto,
  type RecurringInvoiceDto,
  type SalesOrderDto,
} from '../../contracts/dtos';
import {
  DocumentIdInputSchema,
  ListDocumentsInputSchema,
  type DocumentIdInput,
  type ListDocumentsInput,
} from '../../contracts/document-inputs';
import { PERMISSIONS, requireAnyMember, requireMember } from '../access';
import { type SalesDeps } from '../deps';
import { loadChallan, loadQuotation, loadRecurring, loadSalesOrder } from '../document-support';
import { toChallanDto, toQuotationDto, toRecurringDto, toSalesOrderDto } from '../dto';
import { parseInput } from '../support';

const DOCUMENT_VIEW = [PERMISSIONS.quotation, PERMISSIONS.view];
const scope = (ctx: ActorContext) => (ctx.permissions === '*' ? null : ctx.branchIds);
const page = (input: ListDocumentsInput) => normalizePageRequest({ limit: input.limit, cursor: input.cursor });

export class GetQuotationQuery {
  constructor(private readonly deps: Pick<SalesDeps, 'quotations'>) {}

  async execute(input: DocumentIdInput, ctx: ActorContext): AsyncResult<QuotationDto> {
    const orgId = requireAnyMember(ctx, DOCUMENT_VIEW);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(DocumentIdInputSchema, input);
    if (!parsed.ok) return parsed;
    const found = await loadQuotation(this.deps, ctx, orgId.value, parsed.value.id);
    return found.ok ? ok(toQuotationDto(found.value)) : found;
  }
}

export class ListQuotationsQuery {
  constructor(private readonly deps: Pick<SalesDeps, 'quotations'>) {}

  async execute(input: ListDocumentsInput, ctx: ActorContext): AsyncResult<Page<QuotationDto>> {
    const orgId = requireAnyMember(ctx, DOCUMENT_VIEW);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ListDocumentsInputSchema, input);
    if (!parsed.ok) return parsed;
    const found = await this.deps.quotations.list(orgId.value, scope(ctx), page(parsed.value));
    return found.ok ? ok({ items: found.value.items.map(toQuotationDto), nextCursor: found.value.nextCursor }) : found;
  }
}

export class GetSalesOrderQuery {
  constructor(private readonly deps: Pick<SalesDeps, 'salesOrders'>) {}

  async execute(input: DocumentIdInput, ctx: ActorContext): AsyncResult<SalesOrderDto> {
    const orgId = requireAnyMember(ctx, DOCUMENT_VIEW);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(DocumentIdInputSchema, input);
    if (!parsed.ok) return parsed;
    const found = await loadSalesOrder(this.deps, ctx, orgId.value, parsed.value.id);
    return found.ok ? ok(toSalesOrderDto(found.value)) : found;
  }
}

export class ListSalesOrdersQuery {
  constructor(private readonly deps: Pick<SalesDeps, 'salesOrders'>) {}

  async execute(input: ListDocumentsInput, ctx: ActorContext): AsyncResult<Page<SalesOrderDto>> {
    const orgId = requireAnyMember(ctx, DOCUMENT_VIEW);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ListDocumentsInputSchema, input);
    if (!parsed.ok) return parsed;
    const found = await this.deps.salesOrders.list(orgId.value, scope(ctx), page(parsed.value));
    return found.ok ? ok({ items: found.value.items.map(toSalesOrderDto), nextCursor: found.value.nextCursor }) : found;
  }
}

export class GetChallanQuery {
  constructor(private readonly deps: Pick<SalesDeps, 'challans'>) {}

  async execute(input: DocumentIdInput, ctx: ActorContext): AsyncResult<ChallanDto> {
    const orgId = requireMember(ctx, PERMISSIONS.view);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(DocumentIdInputSchema, input);
    if (!parsed.ok) return parsed;
    const found = await loadChallan(this.deps, ctx, orgId.value, parsed.value.id);
    return found.ok ? ok(toChallanDto(found.value)) : found;
  }
}

export class ListChallansQuery {
  constructor(private readonly deps: Pick<SalesDeps, 'challans'>) {}

  async execute(input: ListDocumentsInput, ctx: ActorContext): AsyncResult<Page<ChallanDto>> {
    const orgId = requireMember(ctx, PERMISSIONS.view);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ListDocumentsInputSchema, input);
    if (!parsed.ok) return parsed;
    const found = await this.deps.challans.list(orgId.value, scope(ctx), page(parsed.value));
    return found.ok ? ok({ items: found.value.items.map(toChallanDto), nextCursor: found.value.nextCursor }) : found;
  }
}

export class GetRecurringInvoiceQuery {
  constructor(private readonly deps: Pick<SalesDeps, 'recurring'>) {}

  async execute(input: DocumentIdInput, ctx: ActorContext): AsyncResult<RecurringInvoiceDto> {
    const orgId = requireMember(ctx, PERMISSIONS.view);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(DocumentIdInputSchema, input);
    if (!parsed.ok) return parsed;
    const found = await loadRecurring(this.deps, orgId.value, parsed.value.id);
    return found.ok ? ok(toRecurringDto(found.value)) : found;
  }
}

export class ListRecurringInvoicesQuery {
  constructor(private readonly deps: Pick<SalesDeps, 'recurring'>) {}

  async execute(input: ListDocumentsInput, ctx: ActorContext): AsyncResult<Page<RecurringInvoiceDto>> {
    const orgId = requireMember(ctx, PERMISSIONS.view);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ListDocumentsInputSchema, input);
    if (!parsed.ok) return parsed;
    const found = await this.deps.recurring.list(orgId.value, page(parsed.value));
    return found.ok ? ok({ items: found.value.items.map(toRecurringDto), nextCursor: found.value.nextCursor }) : found;
  }
}

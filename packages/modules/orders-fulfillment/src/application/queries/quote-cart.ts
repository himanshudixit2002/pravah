import {
  Quantity,
  ok,
  requireActor,
  type ActorContext,
  type AsyncResult,
  type DomainError,
} from '@pravah/kernel';
import {
  QuoteCartInputSchema,
  type CartQuoteDto,
  type QuoteCartInput,
} from '../../contracts/place-order';
import { buildOrderDraft, type DraftContext } from '../../domain/order-draft';
import {
  computeTotals,
  deliveryFeeFor,
  itemsTotal,
  priceLine,
  type OrderTotals,
  type PricedLine,
} from '../../domain/pricing';
import { loadCheckoutContext, toCheckoutRequest } from '../checkout';
import { type OrdersFulfillmentDeps } from '../deps';
import { moneyDto } from '../dto';
import { parseInput } from '../validate';

function quote(
  lines: readonly PricedLine[],
  totals: OrderTotals,
  issue: DomainError | null,
): CartQuoteDto {
  return {
    orderable: issue === null,
    lines: lines.map((l) => ({
      variantId: l.snapshot.variantId,
      productId: l.snapshot.productId,
      name: l.snapshot.name,
      variantName: l.snapshot.variantName,
      unit: l.snapshot.unit,
      quantity: l.quantity.toDecimalString(),
      unitPrice: moneyDto(l.unitPrice),
      discount: moneyDto(l.discount),
      taxAmount: moneyDto(l.taxAmount),
      total: moneyDto(l.total),
    })),
    subtotal: moneyDto(totals.subtotal),
    discount: moneyDto(totals.discount),
    tax: moneyDto(totals.tax),
    deliveryFee: moneyDto(totals.deliveryFee),
    total: moneyDto(totals.total),
    issue:
      issue === null
        ? null
        : { code: issue.code, message: issue.message, details: { ...issue.details } },
  };
}

/** Prices whatever the storefront still sells at today's prices, for a cart that cannot be ordered. */
function currentPrices(
  context: DraftContext,
  lines: readonly { readonly variantId: string; readonly quantityScaled: bigint }[],
  isDelivery: boolean,
): { lines: PricedLine[]; totals: OrderTotals } {
  const currency = context.storefront.currency;
  const priced = lines.flatMap((l) => {
    const item = context.items.get(l.variantId);
    if (
      item === undefined ||
      !item.available ||
      item.snapshot.sellingPrice.currency.code !== currency
    ) {
      return [];
    }
    return [priceLine(item.snapshot, Quantity.fromScaled(l.quantityScaled, item.snapshot.unit))];
  });
  const fee = deliveryFeeFor(isDelivery, itemsTotal(priced, currency), context.storefront.charges);
  return { lines: priced, totals: computeTotals(priced, fee, currency) };
}

/**
 * Cart validation against current prices: the same checks as `PlaceOrder` without placing
 * anything. A cart that cannot be ordered still comes back priced at today's prices, with the
 * first blocking issue (changed price, unavailable item, out of stock, minimum, area, slot).
 */
export class QuoteCartQuery {
  constructor(
    private readonly deps: Pick<
      OrdersFulfillmentDeps,
      'storefronts' | 'settings' | 'catalog' | 'stock' | 'serviceAreas'
    >,
  ) {}

  async execute(input: QuoteCartInput, ctx: ActorContext): AsyncResult<CartQuoteDto> {
    const user = requireActor(ctx);
    if (!user.ok) return user;
    const parsed = parseInput(QuoteCartInputSchema, input);
    if (!parsed.ok) return parsed;
    const context = await loadCheckoutContext(this.deps, parsed.value, ctx.clock.now());
    if (!context.ok) return context;
    const request = toCheckoutRequest(parsed.value, user.value, {
      notes: null,
      customerName: 'quote',
      idempotencyKey: 'quote-only',
    });
    const draft = buildOrderDraft(request, context.value);
    if (draft.ok) return ok(quote(draft.value.lines, draft.value.totals, null));
    const fallback = currentPrices(context.value, request.lines, request.choice === 'delivery');
    return ok(quote(fallback.lines, fallback.totals, draft.error));
  }
}

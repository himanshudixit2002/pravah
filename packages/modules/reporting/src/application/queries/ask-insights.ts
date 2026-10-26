import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  AskInsightsInputSchema,
  type AskInsightsInput,
  type InsightAnswerDto,
} from '../../contracts/insights';
import { todayIn } from '../../domain/calendar';
import { estimatedOnHand } from '../../domain/stock';
import { type InsightAnswer } from '../../domain/ports';
import { requireReportAccess, resolveScope } from '../access';
import { type ReportingDeps } from '../deps';
import { moneyDto, quantityDto } from '../dto';
import { parseInput } from '../validate';

function toAnswerDto(answer: InsightAnswer): InsightAnswerDto {
  const question = {
    intent: answer.question.intent,
    rangeLabel: answer.question.rangeLabel,
    range: answer.question.range,
  };
  switch (answer.kind) {
    case 'money':
      return {
        kind: 'money',
        question,
        metric: answer.metric,
        amount: moneyDto(answer.amount.amount, answer.amount.currency.code),
      };
    case 'products':
      return {
        kind: 'products',
        question,
        products: answer.products.map((p) => ({
          productId: p.productId,
          variantId: p.variantId,
          label: p.label,
          quantity: quantityDto(p.quantityScaled, p.unit),
          revenue: moneyDto(p.revenue, p.currency),
        })),
      };
    case 'customers':
      return {
        kind: 'customers',
        question,
        customers: answer.customers.map((c) => ({
          customerId: c.customerId,
          invoiceCount: c.invoiceCount,
          revenue: moneyDto(c.revenue, c.currency),
        })),
      };
    case 'stock':
      return {
        kind: 'stock',
        question,
        items: answer.items.map((item) => ({
          locationId: item.item.locationId,
          productId: item.item.productId,
          variantId: item.item.variantId,
          estimatedOnHand: quantityDto(estimatedOnHand(item), item.unit),
          reorderLevel: quantityDto(item.reorderScaled, item.unit),
        })),
      };
    case 'unsupported':
      return { kind: 'unsupported', question };
  }
}

/** "What sold best last month?": a natural-language question answered from the read models. */
export class AskInsightsQuery {
  constructor(private readonly deps: Pick<ReportingDeps, 'insights' | 'calendar'>) {}

  async execute(input: AskInsightsInput, ctx: ActorContext): AsyncResult<InsightAnswerDto> {
    const org = requireReportAccess(ctx);
    if (!org.ok) return org;
    const parsed = parseInput(AskInsightsInputSchema, input);
    if (!parsed.ok) return parsed;
    const scope = resolveScope(ctx, parsed.value.branchId);
    if (!scope.ok) return scope;
    const answer = await this.deps.insights.ask({
      organizationId: org.value,
      scope: scope.value,
      today: todayIn(this.deps.calendar, ctx.clock),
      question: parsed.value.question,
    });
    return answer.ok ? ok(toAnswerDto(answer.value)) : answer;
  }
}

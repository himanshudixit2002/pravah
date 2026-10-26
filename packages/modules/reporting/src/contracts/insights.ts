import { z } from 'zod';
import { INSIGHT_KINDS, INSIGHT_SEVERITIES } from '../domain/insights';
import { MAX_QUESTION_LENGTH, QUESTION_INTENTS, RANGE_LABELS } from '../domain/questions';
import {
  BranchFilterSchema,
  DayRangeDtoSchema,
  LocalDateSchema,
  MoneyDtoSchema,
  QuantityDtoSchema,
} from './common';
import { TASK_KINDS } from './dashboard';

export const InsightDtoSchema = z.object({
  kind: z.enum(INSIGHT_KINDS),
  severity: z.enum(INSIGHT_SEVERITIES),
  day: LocalDateSchema,
  metrics: z.record(z.string(), z.string()),
});
export type InsightDto = z.infer<typeof InsightDtoSchema>;

export const GetInsightsInputSchema = z.object({
  branchId: BranchFilterSchema,
  /** The day the rules look at; defaults to yesterday, the last complete day. */
  day: LocalDateSchema.optional(),
});
export type GetInsightsInput = z.input<typeof GetInsightsInputSchema>;

export const InsightsDtoSchema = z.object({
  day: LocalDateSchema,
  alerts: z.array(InsightDtoSchema),
});
export type InsightsDto = z.infer<typeof InsightsDtoSchema>;

export const TasksAndAlertsDtoSchema = z.object({
  tasks: z.array(z.object({ kind: z.enum(TASK_KINDS), count: z.number().int().nonnegative() })),
  alerts: z.array(InsightDtoSchema),
});
export type TasksAndAlertsDto = z.infer<typeof TasksAndAlertsDtoSchema>;

export const AskInsightsInputSchema = z.object({
  question: z.string().trim().min(1).max(MAX_QUESTION_LENGTH),
  branchId: BranchFilterSchema,
});
export type AskInsightsInput = z.input<typeof AskInsightsInputSchema>;

const QuestionDtoSchema = z.object({
  intent: z.enum(QUESTION_INTENTS),
  rangeLabel: z.enum(RANGE_LABELS),
  range: DayRangeDtoSchema,
});

/** A structured answer; `unsupported` when the question is outside what the rules know. */
export const InsightAnswerDtoSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('money'),
    question: QuestionDtoSchema,
    metric: z.enum(['sales', 'collections', 'receivables']),
    amount: MoneyDtoSchema,
  }),
  z.object({
    kind: z.literal('products'),
    question: QuestionDtoSchema,
    products: z.array(
      z.object({
        productId: z.uuid(),
        variantId: z.uuid().nullable(),
        label: z.string(),
        quantity: QuantityDtoSchema,
        revenue: MoneyDtoSchema,
      }),
    ),
  }),
  z.object({
    kind: z.literal('customers'),
    question: QuestionDtoSchema,
    customers: z.array(
      z.object({ customerId: z.uuid(), invoiceCount: z.number().int(), revenue: MoneyDtoSchema }),
    ),
  }),
  z.object({
    kind: z.literal('stock'),
    question: QuestionDtoSchema,
    items: z.array(
      z.object({
        locationId: z.uuid(),
        productId: z.uuid(),
        variantId: z.uuid().nullable(),
        estimatedOnHand: QuantityDtoSchema,
        reorderLevel: QuantityDtoSchema,
      }),
    ),
  }),
  z.object({ kind: z.literal('unsupported'), question: QuestionDtoSchema }),
]);
export type InsightAnswerDto = z.infer<typeof InsightAnswerDtoSchema>;

import { z } from 'zod';
import { ORDER_LIMITS } from '../domain/types';
import { ExpectedVersionSchema, NoteSchema, QuantityInputSchema, ReasonSchema } from './common';

const orderRef = {
  orderId: z.uuid(),
  /** The version the screen showed; a newer one is a CONFLICT instead of a silent overwrite. */
  expectedVersion: ExpectedVersionSchema.optional(),
};

const optionalNote = NoteSchema.nullable().default(null);

export const ConfirmOrderInputSchema = z.object({ ...orderRef, note: optionalNote });
export type ConfirmOrderInput = z.input<typeof ConfirmOrderInputSchema>;

export const PackOrderInputSchema = z.object({ ...orderRef, note: optionalNote });
export type PackOrderInput = z.input<typeof PackOrderInputSchema>;

/** Hand a delivery order to a courier (`CourierPort`): name and tracking number, link optional. */
export const ShipOrderInputSchema = z.object({
  ...orderRef,
  courierName: z.string().trim().min(1).max(ORDER_LIMITS.maxCourierNameLength),
  trackingNumber: z.string().trim().min(1).max(ORDER_LIMITS.maxTrackingNumberLength),
  trackingUrl: z.string().trim().max(ORDER_LIMITS.maxUrlLength).nullable().default(null),
  note: optionalNote,
});
export type ShipOrderInput = z.input<typeof ShipOrderInputSchema>;

/**
 * Own staff head out with a packed order (`assigneeUserId` required), or a shipped courier order
 * goes out for delivery (no assignee).
 */
export const StartDeliveryInputSchema = z.object({
  ...orderRef,
  assigneeUserId: z.uuid().nullable().default(null),
  note: optionalNote,
});
export type StartDeliveryInput = z.input<typeof StartDeliveryInputSchema>;

export const ResendDeliveryOtpInputSchema = z.object({ orderId: z.uuid() });
export type ResendDeliveryOtpInput = z.input<typeof ResendDeliveryOtpInputSchema>;

export const CaptureProofInputSchema = z.discriminatedUnion('method', [
  z.object({ ...orderRef, method: z.literal('photo'), fileId: z.uuid() }),
  z.object({ ...orderRef, method: z.literal('otp'), otp: z.string().regex(/^[0-9]{6}$/) }),
]);
export type CaptureProofInput = z.input<typeof CaptureProofInputSchema>;

export const MarkDeliveredInputSchema = z.object({
  ...orderRef,
  /** Cash (or UPI at the door / counter) was collected for a pay-on-delivery or at-store order. */
  paymentCollected: z.boolean().default(false),
  note: optionalNote,
});
export type MarkDeliveredInput = z.input<typeof MarkDeliveredInputSchema>;

export const CancelOrderInputSchema = z.object({ ...orderRef, reason: ReasonSchema });
export type CancelOrderInput = z.input<typeof CancelOrderInputSchema>;

export const AddOrderNoteInputSchema = z.object({
  orderId: z.uuid(),
  note: NoteSchema,
  /** Internal by default; customer-visible notes appear on their timeline. */
  visibleToCustomer: z.boolean().default(false),
});
export type AddOrderNoteInput = z.input<typeof AddOrderNoteInputSchema>;

export const RequestReturnInputSchema = z.object({
  orderId: z.uuid(),
  reason: ReasonSchema,
  lines: z
    .array(z.object({ orderLineId: z.uuid(), quantity: QuantityInputSchema }))
    .min(1)
    .max(ORDER_LIMITS.maxLines),
});
export type RequestReturnInput = z.input<typeof RequestReturnInputSchema>;

export const DecideReturnInputSchema = z.object({
  returnId: z.uuid(),
  note: optionalNote,
});
export type DecideReturnInput = z.input<typeof DecideReturnInputSchema>;

export const CompleteReturnInputSchema = z.object({
  returnId: z.uuid(),
  note: optionalNote,
});
export type CompleteReturnInput = z.input<typeof CompleteReturnInputSchema>;

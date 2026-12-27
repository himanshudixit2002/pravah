import { type Id } from '@pravah/kernel';

/** Sales aggregates. Every id is a UUID string branded with its aggregate. */
export type InvoiceId = Id<'InvoiceId'>;
export type InvoiceLineId = Id<'InvoiceLineId'>;
export type QuotationId = Id<'QuotationId'>;
export type SalesOrderId = Id<'SalesOrderId'>;
export type CreditNoteId = Id<'CreditNoteId'>;
export type ChallanId = Id<'ChallanId'>;
export type RecurringInvoiceId = Id<'RecurringInvoiceId'>;
export type PaymentRecordId = Id<'PaymentRecordId'>;
export type CashSessionId = Id<'CashSessionId'>;

/** Catalog ids carry the catalog's brands, so snapshot values flow between the modules without casts. */
export type ProductId = Id<'ProductId'>;
export type VariantId = Id<'VariantId'>;
export type CategoryId = Id<'CategoryId'>;

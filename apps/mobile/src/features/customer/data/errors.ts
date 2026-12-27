import { defineError } from '@pravah/kernel';

/**
 * Failures the customer screens raise themselves (module errors keep their own codes). Codes are
 * stable; the UI translates them under `customer.errors.*`.
 */
export const CustomerErrors = {
  SourceUnavailable: defineError(
    'CUSTOMER_SOURCE_UNAVAILABLE',
    'This part of the app is not connected to its service yet',
  ),
  InvoiceCodeInvalid: defineError(
    'CUSTOMER_INVOICE_CODE_INVALID',
    'This is not a Pravah invoice code',
  ),
  DownloadFailed: defineError('CUSTOMER_DOWNLOAD_FAILED', 'The file could not be downloaded'),
} as const;

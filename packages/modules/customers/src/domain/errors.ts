import { defineError } from '@pravah/kernel';

/** Expected failures of the customers module. Codes are stable; the UI translates them. */
export const CustomerErrors = {
  NotFound: defineError('CUSTOMER_NOT_FOUND', 'Customer not found'),
  Duplicate: defineError(
    'CUSTOMER_DUPLICATE',
    'A customer with this phone or email already exists',
  ),
  NotActive: defineError('CUSTOMER_NOT_ACTIVE', 'This customer was merged or deleted'),
  AlreadyLinked: defineError(
    'CUSTOMER_ALREADY_LINKED',
    'This customer is linked to another account',
  ),
  InvalidGstin: defineError('CUSTOMER_GSTIN_INVALID', 'Invalid GSTIN'),
  MergeInvalid: defineError('CUSTOMER_MERGE_INVALID', 'These customers cannot be merged'),
  AddressInvalid: defineError('CUSTOMER_ADDRESS_INVALID', 'Invalid address'),
  ImportInvalid: defineError('CUSTOMER_IMPORT_INVALID', 'The import file is invalid'),
  ImportTooLarge: defineError('CUSTOMER_IMPORT_TOO_LARGE', 'The import has too many rows'),
  ExportTooLarge: defineError('CUSTOMER_EXPORT_TOO_LARGE', 'Narrow the export; too many rows'),
  CsvInvalid: defineError('CSV_INVALID', 'The CSV could not be parsed'),
  SegmentNotFound: defineError('SEGMENT_NOT_FOUND', 'Segment not found'),
  SegmentInvalid: defineError('SEGMENT_INVALID_CONDITIONS', 'The segment conditions are invalid'),
  SegmentReadOnly: defineError('SEGMENT_SYSTEM_READONLY', 'System segments cannot be edited'),
  SegmentDuplicate: defineError('SEGMENT_DUPLICATE', 'A segment with this name already exists'),
  LinkRateLimited: defineError(
    'LINK_RATE_LIMITED',
    'Too many verification attempts; try again in an hour',
  ),
  LinkNoMatch: defineError('LINK_NO_MATCH', 'No business has recorded this contact yet'),
  LinkVerificationNotFound: defineError('LINK_VERIFICATION_NOT_FOUND', 'Verification not found'),
  LinkOtpInvalid: defineError('LINK_OTP_INVALID', 'The code is incorrect'),
  LinkOtpExpired: defineError('LINK_OTP_EXPIRED', 'The code has expired; request a new one'),
  LinkOtpMaxAttempts: defineError(
    'LINK_OTP_MAX_ATTEMPTS',
    'Too many wrong codes; request a new one',
  ),
  LinkAlreadyVerified: defineError('LINK_ALREADY_VERIFIED', 'This contact is already verified'),
  LinkContactMissing: defineError(
    'LINK_CONTACT_MISSING',
    'This customer record has no phone or email to verify',
  ),
} as const;

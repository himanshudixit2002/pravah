import { type IdGenerator, type RandomnessSource } from '@pravah/kernel';
import { type CsvCodec } from '../domain/csv';
import { IMPORT_MAX_ROWS } from '../domain/import';
import { MAX_OTP_ATTEMPTS, OTP_TTL_SECONDS } from '../domain/link-verification';
import {
  type AddressRepository,
  type ContactVerificationSender,
  type CustomerFactsReader,
  type CustomerRepository,
  type CustomerStatsRepository,
  type LinkVerificationRepository,
  type OtpHasher,
  type SegmentRepository,
} from '../domain/ports';

export const PERMISSION_CUSTOMER_VIEW = 'customer.view';
export const PERMISSION_CUSTOMER_MANAGE = 'customer.manage';
export const PERMISSION_CUSTOMER_EXPORT = 'customer.export';

export interface CustomersConfig {
  readonly otpTtlSeconds: number;
  readonly maxOtpAttempts: number;
  readonly importMaxRows: number;
  readonly exportMaxRows: number;
  readonly previewSampleSize: number;
  readonly duplicateGroupLimit: number;
}

export const DEFAULT_CUSTOMERS_CONFIG: CustomersConfig = {
  otpTtlSeconds: OTP_TTL_SECONDS,
  maxOtpAttempts: MAX_OTP_ATTEMPTS,
  importMaxRows: IMPORT_MAX_ROWS,
  exportMaxRows: 50_000,
  previewSampleSize: 10,
  duplicateGroupLimit: 50,
};

/** Everything the use cases need; built once by `createCustomersModule`. */
export interface CustomersDeps {
  readonly customers: CustomerRepository;
  readonly addresses: AddressRepository;
  readonly segments: SegmentRepository;
  readonly stats: CustomerStatsRepository;
  readonly facts: CustomerFactsReader;
  readonly links: LinkVerificationRepository;
  readonly sender: ContactVerificationSender;
  readonly hasher: OtpHasher;
  readonly csv: CsvCodec;
  readonly ids: IdGenerator;
  readonly random: RandomnessSource;
  readonly config: CustomersConfig;
}

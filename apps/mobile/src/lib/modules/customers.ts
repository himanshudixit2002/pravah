import {
  MockContactVerificationSender,
  SupabaseAddressRepository,
  SupabaseCustomerFactsReader,
  SupabaseCustomerRepository,
  SupabaseCustomerStatsRepository,
  SupabaseLinkVerificationRepository,
  SupabaseSegmentRepository,
  WebCryptoOtpHasher,
  asSupabaseLike,
  createCustomersModule,
  type AddAddressUseCase,
  type AddNoteUseCase,
  type ConfirmLinkVerificationUseCase,
  type CreateCustomerUseCase,
  type GetCustomer360Query,
  type ListCustomersQuery,
  type ListMyLinkedBusinessesUseCase,
  type ListSegmentsQuery,
  type TagCustomerUseCase,
  type UpdateCustomerUseCase,
} from '@pravah/customers';
import { type IdGenerator, type RandomnessSource } from '@pravah/kernel';
import { type SupabaseClient } from '@supabase/supabase-js';

/**
 * customers on the device: what a signed-in person may do under RLS. Business mode searches the
 * CRM, opens a customer's 360 view, records walk-in customers at the counter and picks segments
 * for announcements; customer mode
 * confirms a link code and lists the businesses it is linked to.
 *
 * Starting a link verification and linking from an invoice QR store values a user must not choose
 * (ADR-0074), so they run server-side with the service role, which a device never holds. Those
 * two use cases are not part of this wiring; the repository's "server" side is the member's own
 * client, which the SQL functions refuse for exactly those two writes.
 */
export interface CustomersWiring {
  readonly queries: {
    readonly listCustomers: ListCustomersQuery;
    readonly getCustomer360: GetCustomer360Query;
    /** Segments for audience pickers (announcements to a CRM segment). */
    readonly listSegments: ListSegmentsQuery;
  };
  readonly useCases: {
    readonly createCustomer: CreateCustomerUseCase;
    readonly updateCustomer: UpdateCustomerUseCase;
    readonly addNote: AddNoteUseCase;
    readonly tagCustomer: TagCustomerUseCase;
    readonly addAddress: AddAddressUseCase;
    readonly confirmLinkVerification: ConfirmLinkVerificationUseCase;
    readonly listMyLinkedBusinesses: ListMyLinkedBusinessesUseCase;
  };
}

export function wireSupabaseCustomers(options: {
  readonly client: SupabaseClient;
  readonly ids: IdGenerator;
  readonly random: RandomnessSource;
}): CustomersWiring {
  const db = asSupabaseLike(options.client);
  const module = createCustomersModule({
    customers: new SupabaseCustomerRepository(db),
    addresses: new SupabaseAddressRepository(db),
    segments: new SupabaseSegmentRepository(db),
    stats: new SupabaseCustomerStatsRepository(db),
    facts: new SupabaseCustomerFactsReader(db),
    links: new SupabaseLinkVerificationRepository(db, db),
    // Codes are sent by the server-side start flow; nothing on the device sends one.
    sender: new MockContactVerificationSender(),
    // Hashes the code a customer types when confirming a link (the stored hash is server-made).
    hasher: new WebCryptoOtpHasher(),
    ids: options.ids,
    random: options.random,
  });
  return {
    queries: {
      listCustomers: module.queries.listCustomers,
      getCustomer360: module.queries.getCustomer360,
      listSegments: module.queries.listSegments,
    },
    useCases: {
      createCustomer: module.useCases.createCustomer,
      updateCustomer: module.useCases.updateCustomer,
      addNote: module.useCases.addNote,
      tagCustomer: module.useCases.tagCustomer,
      addAddress: module.useCases.addAddress,
      confirmLinkVerification: module.useCases.confirmLinkVerification,
      listMyLinkedBusinesses: module.useCases.listMyLinkedBusinesses,
    },
  };
}

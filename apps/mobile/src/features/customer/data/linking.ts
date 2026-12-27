import {
  type ConfirmLinkInput,
  type LinkConfirmDto,
  type LinkedBusinessDto,
  type LinkVerificationDto,
  type LinkVerificationInput,
} from '@pravah/customers';
import { type ActorContext, type AsyncResult } from '@pravah/kernel';

/**
 * Customer linking (customers module, ADR-0074): a person sees a business's invoices and orders
 * only after proving the phone or email that business recorded. Listing and confirming run under
 * the person's own session; starting a verification mints the code server-side (web API or Edge
 * Function), never on the device.
 */
export interface LinkingSource {
  listLinkedBusinesses(
    input: Record<string, never>,
    ctx: ActorContext,
  ): AsyncResult<readonly LinkedBusinessDto[]>;
  startVerification(input: LinkVerificationInput, ctx: ActorContext): AsyncResult<LinkVerificationDto>;
  confirmVerification(input: ConfirmLinkInput, ctx: ActorContext): AsyncResult<LinkConfirmDto>;
}

export type { LinkConfirmDto, LinkedBusinessDto, LinkVerificationDto };

import { type Id } from '@pravah/kernel';

/** Branded identifiers of this context. Rows from the database are trusted and branded with `asId`. */
export type PrizeId = Id<'PrizeId'>;
export type DrawId = Id<'DrawId'>;
export type DrawTierId = Id<'DrawTierId'>;
export type DrawEntryId = Id<'DrawEntryId'>;
export type WinnerId = Id<'WinnerId'>;
export type InstantWinPlayId = Id<'InstantWinPlayId'>;
export type LedgerEntryId = Id<'LedgerEntryId'>;
export type ReferralCodeId = Id<'ReferralCodeId'>;
export type ReferralId = Id<'ReferralId'>;
/** A rewards campaign; engagement stores the id, rewards owns the campaign. */
export type CampaignId = Id<'CampaignId'>;
/** A sales invoice; sales owns it, engagement keeps the id for eligibility and reversals. */
export type InvoiceId = Id<'InvoiceId'>;
/** A file in the files module (photos, prize images, proof documents). */
export type FileId = Id<'FileId'>;

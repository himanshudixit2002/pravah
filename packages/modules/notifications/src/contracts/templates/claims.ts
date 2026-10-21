import { z } from 'zod';
import { deepLinks } from '../../domain/deep-links';
import { defineTemplate } from '../../domain/templates';
import { IdParam, NonEmptyString, params, t } from './shared';

export const ClaimSubmittedParams = z.object({
  claimId: IdParam,
  organizationId: IdParam,
  requiresReview: z.boolean(),
  riskScore: z.number().int().min(0).max(100),
  method: z.enum(['invoice_qr', 'invoice_number', 'external_upload']),
});

/** To business members who can review claims. */
export const claimSubmitted = defineTemplate('claim.submitted', 1, {
  category: 'claims',
  channels: ['push', 'in_app'],
  params: params(ClaimSubmittedParams),
  render: (p, locale) => ({
    title: p.requiresReview
      ? t(locale, { 'en-IN': 'New claim needs your review', 'hi-IN': 'नया क्लेम, समीक्षा ज़रूरी' })
      : t(locale, { 'en-IN': 'New claim received', 'hi-IN': 'नया क्लेम मिला' }),
    body: p.requiresReview
      ? t(locale, {
          'en-IN': `A customer claim was flagged for review (risk score ${p.riskScore}).`,
          'hi-IN': `एक ग्राहक क्लेम समीक्षा के लिए रोका गया है (रिस्क स्कोर ${p.riskScore})।`,
        })
      : t(locale, {
          'en-IN': 'A customer claimed a reward on an invoice.',
          'hi-IN': 'एक ग्राहक ने इनवॉइस पर इनाम क्लेम किया है।',
        }),
    deepLink: deepLinks.businessClaim(p.organizationId, p.claimId),
    data: { claimId: p.claimId, organizationId: p.organizationId, method: p.method },
  }),
});

export const ClaimApprovedParams = z.object({
  claimId: IdParam,
  organizationName: NonEmptyString,
  rewardSummary: z.string().trim().max(200).nullable(),
});

export const claimApproved = defineTemplate('claim.approved', 1, {
  category: 'claims',
  channels: ['push', 'in_app'],
  params: params(ClaimApprovedParams),
  render: (p, locale) => ({
    title: t(locale, { 'en-IN': 'Claim approved', 'hi-IN': 'क्लेम मंज़ूर' }),
    body: p.rewardSummary
      ? t(locale, {
          'en-IN': `${p.organizationName} approved your claim: ${p.rewardSummary}.`,
          'hi-IN': `${p.organizationName} ने आपका क्लेम मंज़ूर किया: ${p.rewardSummary}।`,
        })
      : t(locale, {
          'en-IN': `${p.organizationName} approved your claim.`,
          'hi-IN': `${p.organizationName} ने आपका क्लेम मंज़ूर कर दिया है।`,
        }),
    deepLink: deepLinks.claim(p.claimId),
    data: { claimId: p.claimId },
  }),
});

export const ClaimRejectedParams = z.object({
  claimId: IdParam,
  organizationName: NonEmptyString,
  reason: NonEmptyString,
});

export const claimRejected = defineTemplate('claim.rejected', 1, {
  category: 'claims',
  channels: ['push', 'in_app'],
  params: params(ClaimRejectedParams),
  render: (p, locale) => ({
    title: t(locale, { 'en-IN': 'Claim not approved', 'hi-IN': 'क्लेम मंज़ूर नहीं हुआ' }),
    body: t(locale, {
      'en-IN': `${p.organizationName} could not approve your claim: ${p.reason}`,
      'hi-IN': `${p.organizationName} आपका क्लेम मंज़ूर नहीं कर सका: ${p.reason}`,
    }),
    deepLink: deepLinks.claim(p.claimId),
    data: { claimId: p.claimId, reason: p.reason },
  }),
});
